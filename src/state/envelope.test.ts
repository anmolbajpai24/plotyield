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
