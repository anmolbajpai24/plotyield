import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { createGenerationController, type GenerationRequest, type GenerationResult, type GenerationRunner } from './generation';
import { useFeasibility } from './store';

const site = siteJson as unknown as SiteInput;
const lowrise = designJson as unknown as DesignInput;
const s = () => useFeasibility.getState();
const withUnits = (id: string, units: number): DesignInput => ({ ...lowrise, id, label: id, units: { ...lowrise.units, count: units } });

function loadSite() {
  s().setBuildingType(site.buildingType);
  s().setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
  s().setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
  s().setRoads(site.roads);
  s().setDatums(site.datums);
}
function fakeRunner() {
  const runs: { req: GenerationRequest; finish: (r: GenerationResult) => void; cancelled: boolean }[] = [];
  const runner: GenerationRunner = {
    run(req, done) {
      const r = { req, finish: done, cancelled: false };
      runs.push(r);
      return () => { r.cancelled = true; };
    },
  };
  return { runner, runs };
}
const ok = (designs: DesignInput[], notes: string[] = []): GenerationResult => ({ ok: true, designs, notes, complete: true, unplaced: [] });
const ids = () => s().designs.map((d) => d.id);

describe('maximum-yield option in its own worker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    s().resetSite();
    s().setGeneration({ status: 'idle', notes: [], runs: 0, tower: 'idle' });
    s().setAutoGenerate(true);
  });
  afterEach(() => vi.useRealTimers());

  it('publishes the other designs first, shows the tower as calculating, then adds it when it has more homes', () => {
    const base = fakeRunner(), tower = fakeRunner();
    createGenerationController(base.runner, 400, tower.runner);
    loadSite();
    vi.advanceTimersByTime(400);
    expect(base.runs[0]!.req.part).toBe('base');
    expect(tower.runs[0]!.req.part).toBe('tower');
    expect(s().generation.tower).toBe('calculating');

    base.runs[0]!.finish(ok([withUnits('concept-B', 49)]));
    expect(ids()).toEqual(['concept-B']); // no waiting for the tower
    expect(s().generation.status).toBe('idle');
    expect(s().generation.tower).toBe('calculating');

    tower.runs[0]!.finish(ok([withUnits('concept-tower', 197)], ['tower note']));
    expect(ids()).toEqual(['concept-B', 'concept-tower']);
    expect(s().generation.tower).toBe('idle');
  });

  it('drops the tower (with a note) when it gives no more homes, even if it finishes first', () => {
    const base = fakeRunner(), tower = fakeRunner();
    createGenerationController(base.runner, 400, tower.runner);
    loadSite();
    vi.advanceTimersByTime(400);
    tower.runs[0]!.finish(ok([withUnits('concept-tower', 7)]));
    expect(ids()).toEqual([]); // held until the other designs are known
    base.runs[0]!.finish(ok([withUnits('concept-B', 24)]));
    expect(ids()).toEqual(['concept-B']);
    expect(s().generation.tower).toBe('idle');
    expect(s().generation.notes.join(' ')).toMatch(/not shown: it gives 7 homes, no more than concept-B \(24\)/);
    expect(s().generation.notes.join(' ')).not.toMatch(/stopped early|time budget/i);
  });

  it('cancels both runs on a newer edit', () => {
    const base = fakeRunner(), tower = fakeRunner();
    createGenerationController(base.runner, 400, tower.runner);
    loadSite();
    vi.advanceTimersByTime(400);
    s().setRoads(site.roads);
    expect(base.runs[0]!.cancelled).toBe(true);
    expect(tower.runs[0]!.cancelled).toBe(true);
  });
});
