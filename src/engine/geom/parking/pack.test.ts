import { describe, expect, it } from 'vitest';
import type { ParkingObstacle, ParkingRamp, Vec2 } from '../../../contracts/engine';
import plot01 from '../../../../tests/fixtures/plots/valid/irregular-01.json';
import plot03 from '../../../../tests/fixtures/plots/valid/neck-01.json';
import { countableStalls } from '../../designs/parking';
import { difference, frameFor, netArea } from '../clip';
import type { XY } from '../projection';
import { assertValidPlot } from '../validate';
import { packParking, type PackInput } from './pack';
import { validateParkingLayout, type ParkingLevel, type ParkingLimits } from './validate';

/** R21/R22 values as rules.json states them today. TEST VALUES: the engine passes rules' own. */
const LIMITS: ParkingLimits = {
  limitsRef: 'test: rules.json R21,R22 values',
  stallW: 2.4, stallL90: 5, stallL30plus: 5.5, stallLparallel: 6,
  aisleOver60: 6, aisle30to60: 5.5, aisleUnder30: 3.5,
  drivewayTwoWay: 6, drivewayOneWay: 3.5,
  maxRampSlope: 15, maxRunRise: 5, landingLength: 6, curvedMinRadius: 6, curvedMaxSlope: 12,
  minClearHeight: 2.1,
};
const AT = '2026-12-06T00:00:00Z';
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const ok = (v: { checks: Record<string, boolean>; issues: string[] }) => v.issues.length === 0 && Object.values(v.checks).every(Boolean);

function atGrade(ring: Vec2[], edge: number): PackInput {
  const n = ring.length, a = ring[edge]!, b = ring[(edge + 1) % n]!;
  // interior is to the left of a CCW ring's edges
  const area2 = ring.reduce((s, p, i) => s + p[0] * ring[(i + 1) % n]![1] - ring[(i + 1) % n]![0] * p[1], 0);
  const t: XY = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(t[0], t[1]);
  const left: XY = [-t[1] / l, t[0] / l];
  const inward: XY = area2 > 0 ? left : [-left[0], -left[1]];
  const point: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const level: ParkingLevel = { ref: 'G', polygon: { outer: ring }, clearHeight_m: 2.4, floorZ_m: 0, atGrade: true };
  return { level, limits: LIMITS, access: { point, inward, width_m: 6 }, entrances: [{ id: 'e1', centre: point, width_m: 6 }], validatedAt: AT };
}

function checkPacked(input: PackInput) {
  const r = packParking(input);
  // An independent re-validation of exactly what was returned, plus raw geometric invariants.
  const again = validateParkingLayout({ layout: r.layout, levels: [input.level], limits: LIMITS, entrances: input.entrances, validatedAt: AT });
  expect(again).toEqual(r.layout.validation);
  const f = frameFor(input.level.polygon.outer);
  for (const s of r.layout.stalls) expect(netArea(difference([s.corners as unknown as XY[]], [input.level.polygon.outer], f))).toBeLessThan(1e-4);
  return r;
}

describe('packParking', () => {
  it('fills a 40 × 50 m deck from a mid-edge entrance and validates', () => {
    const r = checkPacked(atGrade(rect(0, 0, 40, 50), 0));
    console.log(`[geom] pack 40x50: ${r.stalls} stalls, ${r.layout.obstacles.length} columns, ${r.candidates} candidates, ${r.orientationDeg}°`);
    expect(ok(r.layout.validation)).toBe(true);
    expect(countableStalls(r.layout)).toBe(r.stalls);
    // 2000 m² at ~25-35 m² per stall incl. circulation.
    expect(r.stalls).toBeGreaterThanOrEqual(45);
    expect(r.stalls).toBeLessThanOrEqual(80);
    expect(r.layout.obstacles.some((o) => o.kind === 'column')).toBe(true);
  });

  it('packs the irregular synthetic plot irregular-01 and validates', () => {
    const ring = assertValidPlot(plot01 as never).ringUtm;
    const o = ring[0]!;
    const local = ring.map((p) => [p[0] - o[0], p[1] - o[1]] as Vec2);
    let best = 0;
    for (let e = 0; e < local.length; e++) {
      const r = checkPacked(atGrade(local, e));
      if (r.stalls > 0) expect(ok(r.layout.validation)).toBe(true);
      best = Math.max(best, r.stalls);
      console.log(`[geom] pack irregular-01 entrance on edge ${e}: ${r.stalls} stalls (${ok(r.layout.validation) ? 'valid' : 'NOT valid'})`);
    }
    expect(best).toBeGreaterThan(20);
  });

  it('packs the neck plot neck-01 without crossing the neck illegally', () => {
    const ring = assertValidPlot(plot03 as never).ringUtm;
    const o = ring[0]!;
    const local = ring.map((p) => [p[0] - o[0], p[1] - o[1]] as Vec2);
    for (let e = 0; e < local.length; e++) {
      const r = checkPacked(atGrade(local, e));
      if (r.stalls > 0) expect(ok(r.layout.validation)).toBe(true);
    }
  });

  it('avoids a core and keeps it in the layout', () => {
    const input = atGrade(rect(0, 0, 40, 50), 0);
    const core: ParkingObstacle = { id: 'core', levelRef: 'G', polygon: { outer: rect(25, 20, 33, 28) }, kind: 'core' };
    const r = checkPacked({ ...input, obstacles: [core] });
    expect(ok(r.layout.validation)).toBe(true);
    expect(r.layout.obstacles.find((x) => x.id === 'core')).toBeTruthy();
  });

  it('packs a basement reached by a straight 15 % ramp from the street', () => {
    // Ramp 6 × 20 m descends 3 m from the street at x = 20 into B1; its foot is at y = 20.
    const ramp: ParkingRamp = { id: 'r1', fromLevelRef: 'street', toLevelRef: 'B1', polygon: { outer: rect(17, 0, 23, 20) }, length_m: 20, rise_m: -3, width_m: 6 };
    const level: ParkingLevel = { ref: 'B1', polygon: { outer: rect(0, 0, 40, 50) }, clearHeight_m: 2.6, floorZ_m: -3, atGrade: false };
    const r = checkPacked({ level, limits: LIMITS, access: { point: [20, 20], inward: [0, 1], width_m: 6 }, ramp, validatedAt: AT });
    console.log(`[geom] pack basement 40x50 with ramp: ${r.stalls} stalls`);
    expect(ok(r.layout.validation)).toBe(true);
    expect(r.layout.ramps).toHaveLength(1);
    expect(r.stalls).toBeGreaterThan(30);
  });

  it('returns a failing validation, never a pass, when nothing fits', () => {
    const r = packParking(atGrade(rect(0, 0, 8, 8), 0));
    expect(countableStalls(r.layout)).toBeNull();
  });

  it('is deterministic', () => {
    const a = packParking(atGrade(rect(0, 0, 40, 50), 0)), b = packParking(atGrade(rect(0, 0, 40, 50), 0));
    expect(a.layout).toEqual(b.layout);
  });
});
