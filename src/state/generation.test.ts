import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { createGenerationController, type GenerationResult, type GenerationRunner } from './generation';
import { useFeasibility } from './store';

const site = siteJson as unknown as SiteInput;
const design = designJson as unknown as DesignInput;
const s = () => useFeasibility.getState();

function loadSite() {
  s().setBuildingType(site.buildingType);
  s().setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
  s().setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
  s().setRoads(site.roads);
  s().setDatums(site.datums);
}

/** A runner the test finishes by hand; records every run and cancellation. */
function fakeRunner() {
  const runs: { site: SiteInput; finish: (r: GenerationResult) => void; cancelled: boolean }[] = [];
  const runner: GenerationRunner = {
    run(req, done) {
      const r = { site: req.site, finish: done, cancelled: false };
      runs.push(r);
      return () => { r.cancelled = true; };
    },
  };
  return { runner, runs };
}
const ok = (designs: DesignInput[]): GenerationResult => ({ ok: true, designs, notes: ['n'], complete: true, unplaced: [] });

describe('generation controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    s().resetSite();
    s().setGeneration({ status: 'idle', notes: [], runs: 0 });
    s().setAutoGenerate(true);
  });
  afterEach(() => vi.useRealTimers());

  it('debounces edits, marks designs updating at once, and applies the result of the last run only', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    s().setDesigns([design]);
    expect(s().generation.status).toBe('updating');
    vi.advanceTimersByTime(399);
    expect(runs).toHaveLength(0);
    s().setRoads(site.roads); // another edit restarts the wait
    vi.advanceTimersByTime(399);
    expect(runs).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(runs).toHaveLength(1);

    // An edit while a run is in flight cancels it; its late result is ignored.
    s().setRoads(site.roads);
    expect(runs[0]!.cancelled).toBe(true);
    runs[0]!.finish(ok([]));
    expect(s().designs).toHaveLength(1);
    expect(s().generation.status).toBe('updating');
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(2);
    runs[1]!.finish(ok([design, { ...design, id: 'x' }]));
    expect(s().designs.map((d) => d.id)).toEqual(['golden-lowrise', 'x']);
    expect(s().generation).toMatchObject({ status: 'idle', runs: 1, notes: ['n'] });
    c.dispose();
  });

  it('reacts to interpretation changes, ignores a disabled building-type no-op, and does not re-trigger on its own result', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(1);
    runs[0]!.finish(ok([design]));
    vi.advanceTimersByTime(2000);
    expect(runs).toHaveLength(1);
    s().setInterpretation('I-basement-under-fire-route', ['allowed']);
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(2);
    s().setBuildingType('hotel');
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(2);
    c.dispose();
  });

  it('clears designs when the site becomes incomplete, never keeping designs for a site that cannot be checked', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    s().setDesigns([design]);
    s().clearPlot();
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(0);
    expect(s().designs).toEqual([]);
    expect(s().generation.status).toBe('idle');
    c.dispose();
  });

  it('keeps the previous designs and reports an error when a run fails', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    s().setDesigns([design]);
    vi.advanceTimersByTime(400);
    runs[0]!.finish({ ok: false, message: 'boom' });
    expect(s().designs).toHaveLength(1);
    expect(s().generation.status).toBe('error');
    expect(s().generation.notes[0]).toMatch(/boom/);
    c.dispose();
  });

  it('does nothing when automatic generation is off, and runNow still works', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    s().setAutoGenerate(false);
    loadSite();
    vi.advanceTimersByTime(2000);
    expect(runs).toHaveLength(0);
    c.runNow();
    expect(runs).toHaveLength(1);
    c.dispose();
  });

  it('holds a provisional plot-edit result until unchanged map evidence finishes refreshing', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    vi.advanceTimersByTime(400);
    runs[0]!.finish(ok([design]));
    expect(s().generation.status).toBe('idle');

    const current = s().site;
    const context = { zone: current.zone, roads: current.roads, trafficFeatures: current.trafficFeatures, overlays: current.overlays };
    s().beginPlotContext({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance }, context);
    vi.advanceTimersByTime(400);
    expect(runs).toHaveLength(2);
    const updated = { ...design, id: 'provisional' };
    runs[1]!.finish(ok([updated]));
    expect(s().plotContextPending).toBe(true);
    expect(s().generation.status).toBe('updating');
    expect(s().designs.map((d) => d.id)).toEqual(['golden-lowrise']);

    s().completePlotContext(context);
    expect(s().generation.status).toBe('idle');
    expect(s().designs.map((d) => d.id)).toEqual(['provisional']);
    expect(runs).toHaveLength(2);
    c.dispose();
  });

  it('records that the search stopped early, and clears it on the next complete run', () => {
    const { runner, runs } = fakeRunner();
    const c = createGenerationController(runner, 400);
    loadSite();
    vi.advanceTimersByTime(400);
    runs[0]!.finish({ ...(ok([design]) as Extract<GenerationResult, { ok: true }>), stoppedEarly: true });
    expect(s().generation.stoppedEarly).toBe(true);
    s().setRoads(site.roads);
    vi.advanceTimersByTime(400);
    runs[1]!.finish(ok([design]));
    expect(s().generation.stoppedEarly).toBe(false);
    c.dispose();
  });
});
