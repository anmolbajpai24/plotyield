import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { computeEnvelope } from '../engine/geom';
import { useFeasibility } from './store';

const site = siteJson as unknown as SiteInput;
const design = designJson as unknown as DesignInput;
const s = () => useFeasibility.getState();
const plotUpdate = (dx = 0) => ({
  plot: { outer: site.plot.outer.map((p, i) => (i === 0 ? ([p[0] + dx, p[1]] as [number, number]) : p)) },
  frame: site.frame,
  tolerance: site.plotTolerance,
  provenance: site.plotProvenance,
});

function loadSite() {
  s().setBuildingType(site.buildingType);
  s().setPlot(plotUpdate());
  s().setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
  s().setRoads(site.roads);
  s().setDatums(site.datums);
}

describe('async evaluation (workers installed)', () => {
  beforeEach(() => {
    s().setAsyncEvaluation(false);
    s().resetSite();
    s().setAutoGenerate(true);
    s().setGeneration({ status: 'idle', notes: [], runs: 0 });
    loadSite();
    s().setDesigns([design]);
    s().setAsyncEvaluation(true);
  });
  afterEach(() => s().setAsyncEvaluation(false));

  it('keeps the evaluated designs as a stale snapshot when the site changes, without re-evaluating them', () => {
    const before = s().result.designs;
    expect(before).toHaveLength(1);
    s().setRoads(site.roads.map((r) => ({ ...r })));
    expect(s().result.designs).toBe(before);
    expect(s().result.designErrors).toEqual([]);
  });

  it('defers the envelope: pending with a job, previous geometry kept, then done when the worker answers', () => {
    s().setRoads(site.roads.map((r) => ({ ...r }))); // new inputs -> a job
    const env = s().result.envelope!;
    expect(env.pending).toBe(true);
    expect(env.job).not.toBeNull();
    const answer = computeEnvelope(env.job!);
    s().applyEnvelopeGeometry(env.jobId, answer);
    const done = s().result.envelope!;
    expect(done.pending).toBe(false);
    expect(done.job).toBeNull();
    expect(done.computed).not.toBeNull();
    expect(done.envelopeVolume_m3).toBeGreaterThan(0);

    // A change that does not touch the geometry (selecting a design) needs no new job.
    s().selectDesign(design.id);
    expect(s().result.envelope!.pending).toBe(false);
    expect(s().result.envelope!.job).toBeNull();
  });

  it('applies an answer for older inputs as pending, ignores out-of-order ones, and the newest ends pending=false', () => {
    s().setRoads(site.roads.map((r) => ({ ...r })));
    const first = s().result.envelope!;
    s().setRoads(site.roads.map((r) => ({ ...r })));
    const second = s().result.envelope!;
    expect(second.jobId).toBeGreaterThan(first.jobId);
    s().applyEnvelopeGeometry(first.jobId, computeEnvelope(first.job!));
    expect(s().result.envelope!.pending).toBe(true); // it trails the newest inputs
    expect(s().result.envelope!.computed).not.toBeNull();
    s().applyEnvelopeGeometry(second.jobId, computeEnvelope(second.job!));
    expect(s().result.envelope!.pending).toBe(false);
    s().applyEnvelopeGeometry(first.jobId, computeEnvelope(first.job!)); // late, older: ignored
    expect(s().result.envelope!.pending).toBe(false);
  });

  it('unchanged plot-context evidence ends the provisional window without replacing the envelope job', () => {
    const current = s().site;
    const context = { zone: current.zone, roads: current.roads, trafficFeatures: current.trafficFeatures, overlays: current.overlays };
    s().beginPlotContext(plotUpdate(0.1), context);
    const pending = s().result.envelope!;
    expect(pending.pending).toBe(true);
    expect(pending.job).not.toBeNull();
    expect(pending.jobId).toBeGreaterThan(0);

    s().completePlotContext(context);
    expect(s().plotContextPending).toBe(false);
    expect(s().result.envelope!.jobId).toBe(pending.jobId);
    expect(s().result.envelope!.job).toBe(pending.job);
  });

  it('applies generated designs from the worker without evaluating them here', () => {
    const views = s().result.designs;
    s().applyGeneratedDesigns([design], views, []);
    expect(s().result.designs).toBe(views);
    expect(s().result.selectedDesignId).toBe(design.id);
  });
});

describe('plot edits per frame', () => {
  let frames: (() => void)[] = [];
  let now = 1_000_000; // the store's frame throttle reads performance.now(); the test owns the clock
  beforeEach(() => {
    frames = [];
    now += 1_000; // far past the last edit of any earlier test
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    s().setAsyncEvaluation(false);
    s().resetSite();
    loadSite();
    s().setAsyncEvaluation(true);
  });
  afterEach(() => {
    s().setAsyncEvaluation(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('coalesces a burst of plot edits to one recalculation, the latest, on the next frame', () => {
    s().setPlot(plotUpdate(0.1)); // first edit of a burst applies at once
    const rev = s().result.revision;
    now += 5; // under one frame (16 ms) later, however slow the machine running the test is
    s().setPlot(plotUpdate(0.2));
    now += 5;
    s().setPlot(plotUpdate(0.3));
    now += 5;
    s().setPlot(plotUpdate(0.4));
    expect(s().result.revision).toBe(rev);
    expect(frames).toHaveLength(1);
    frames[0]!();
    expect(s().result.revision).toBe(rev + 1);
    expect(s().site.plot!.outer[0]![0]).toBeCloseTo(site.plot.outer[0]![0] + 0.4, 9);
  });

  it('applies a pending plot edit before any other action, so inputs never apply out of order', () => {
    s().setPlot(plotUpdate(0.1));
    now += 5;
    s().setPlot(plotUpdate(0.5)); // pending
    s().setRoads(site.roads.map((r) => ({ ...r })));
    expect(s().site.plot!.outer[0]![0]).toBeCloseTo(site.plot.outer[0]![0] + 0.5, 9);
  });
});
