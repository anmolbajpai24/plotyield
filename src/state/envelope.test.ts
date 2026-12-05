import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalFrame, Measured, RoadFrontage } from '../contracts/engine';
import { toUtm } from '../engine/geom';
import { useFeasibility } from './store';

const m = (value: number, tol: number): Measured => ({
  value,
  unit: 'm',
  tolerance: { kind: 'absolute', value: tol, unit: 'm', basis: 'user-declared' },
  provenance: { source: 'user-entered' },
});
const origin = { lat: 13.7563, lon: 100.5018 };
const frame: LocalFrame = { crs: 'EPSG:32647-local', origin, originUtm: [...toUtm([origin.lon, origin.lat])] as [number, number] };
const road: RoadFrontage = {
  id: 'r1',
  name: 'Soi Test',
  plotEdgeIndices: [0],
  width: m(12, 0.5),
  widthDefinition: 'right-of-way',
  publicStatus: 'public',
  continuity: { ...m(12, 0.5), reachesRoadName: 'Main Rd' },
  edgeProvenance: { source: 'user-entered' },
};

const s = () => useFeasibility.getState();

function completeSite() {
  s().setPlot({
    plot: { outer: [[0, 0], [40, 0], [44, 50], [2, 47]] },
    frame,
    tolerance: { kind: 'absolute', value: 0.5, unit: 'm', basis: 'user-declared' },
    provenance: { source: 'user-entered' },
  });
  s().setRoads([road]);
  s().setZone({ code: 'Y.10', wholePlotInZone: true, provenance: { source: 'bma-gis' } });
  s().setSiteGradeAboveMSL(m(1.5, 0.1));
  s().setRoadCrownAboveSiteGrade('r1', m(0, 0.05));
}

describe('envelope panel state', () => {
  beforeEach(() => s().resetSite());

  it('is null until the site is complete, then lists constraints with stable ids', () => {
    expect(s().result.envelope).toBeNull();
    completeSite();
    const env = s().result.envelope;
    expect(env).not.toBeNull();
    expect(env!.constraints.map((c) => c.id)).toEqual(expect.arrayContaining(['setback:R10', 'heightPlane:R11', 'fireRing:R14']));
    for (const c of env!.constraints) expect(c.id).toBe(`${c.kind}:${c.ruleId}`);
  });

  it('hiding a constraint changes only its visibility, never any rule status', () => {
    completeSite();
    const env = s().result.envelope!;
    const target = env.constraints.find((c) => c.hasGeometry);
    expect(target).toBeDefined();
    if (!target) return;
    const statusesBefore = s().result.checklist.map((r) => [r.ruleId, r.status]);
    const revision = s().result.revision;
    s().setEnvelopeLayerVisible(target.id, false);
    expect(s().result.revision).toBe(revision + 1);
    expect(s().result.envelope!.constraints.find((c) => c.id === target.id)!.visible).toBe(false);
    expect(s().result.envelope!.constraints.find((c) => c.id === target.id)!.status).toBe(target.status);
    expect(s().result.checklist.map((r) => [r.ruleId, r.status])).toEqual(statusesBefore);
    s().showAllEnvelopeLayers();
    expect(s().result.envelope!.constraints.every((c) => c.visible)).toBe(true);
  });
});

describe('envelope geometry wiring', () => {
  beforeEach(() => s().resetSite());

  const groundArea = () => {
    const slices = s().result.envelope!.slices!;
    const base = Math.min(...slices.map((b) => b.bottom_m));
    return slices.filter((b) => b.bottom_m === base).length;
  };

  it('fills each constraint with what it removes and gives the map stacked slices', () => {
    completeSite();
    const env = s().result.envelope!;
    expect(env.slices).not.toBeNull();
    expect(env.slices!.length).toBeGreaterThan(0);
    const setback = env.constraints.find((c) => c.id === 'setback:R10')!;
    expect(setback.removedFootprint_m2).toBeGreaterThan(0);
    expect(setback.removed?.length).toBeGreaterThan(0);
    for (const slice of env.slices!) for (const ring of slice.pieces) expect(ring.length).toBeGreaterThanOrEqual(3);
    expect(groundArea()).toBeGreaterThan(0);
  });

  it('hiding a rule changes the envelope shown but not the numbers or any status', () => {
    completeSite();
    const before = s().result.envelope!;
    const statuses = s().result.checklist.map((r) => r.status);
    // Overlapping rules can remove the same space (the 6 m fire ring covers the 6 m setback),
    // so hide one that removes space no other rule does; otherwise hide them all.
    const unique = before.constraints.filter((c) => (c.removedUnique_m3 ?? 0) > 0);
    for (const c of unique.length > 0 ? unique.slice(0, 1) : before.constraints.filter((x) => x.hasGeometry)) {
      s().setEnvelopeLayerVisible(c.id, false);
    }
    const after = s().result.envelope!;
    expect(JSON.stringify(after.slices)).not.toEqual(JSON.stringify(before.slices));
    const pick = (e: typeof before) => e.constraints.map((c) => [c.id, c.removedFootprint_m2, c.removedAlone_m3, c.removedUnique_m3, c.status]);
    expect(pick(after)).toEqual(pick(before));
    expect(s().result.checklist.map((r) => r.status)).toEqual(statuses);
  });
});

describe('envelope labels', () => {
  it('labels a height plane that applies only if the road is public', async () => {
    const { envelopeConstraints } = await import('./envelopeView');
    const items = envelopeConstraints(
      {
        edgeSetbacks: [],
        openingDistance_m: null,
        roadHeightPlanes: [{ roadId: 'r1', ratio: 2, datum: 'roadCrown', ruleId: 'R11', conditionalOnPublic: true } as never],
        heightCaps: [],
        fireRing: null,
        status: 'Conditional',
        notes: [],
      },
      [road],
      [],
      {},
    );
    expect(items[0]!.detail).toMatch(/applies only if Soi Test is a public road/);
  });
});
