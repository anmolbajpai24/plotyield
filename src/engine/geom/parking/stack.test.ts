import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../../contracts/engine';
import { countableStalls } from '../../designs/parking';
import type { XY } from '../projection';
import { packParking } from './pack';
import { packStack, searchGridOrigin, type StackFloor } from './stack';
import { validateParkingLayout, type ParkingLimits } from './validate';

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
const passes = (v: { checks: Record<string, boolean>; issues: string[] }) => v.issues.length === 0 && Object.values(v.checks).every(Boolean);

/** Rules' concept C podium: ~50 × 40 m, 6 parking floors from 4.5 m at 3.2 m, 12 × 10 m core. */
const floors: StackFloor[] = Array.from({ length: 6 }, (_, k) => ({
  ref: `P${k + 1}`,
  polygon: { outer: rect(0, 0, 50, 40) },
  floorZ_m: 4.5 + 3.2 * k,
  clearHeight_m: 2.6,
  obstacles: [{ id: `P${k + 1}-core`, levelRef: `P${k + 1}`, polygon: { outer: rect(30, 15, 42, 25) }, kind: 'core' as const }],
}));
const street = { point: [8, 0] as XY, inward: [0, 1] as XY };

describe('packStack: podium floors over a stacked ramp', () => {
  const r = packStack({ floors, street, limits: LIMITS, validatedAt: AT });

  it('validates the merged six-floor layout with nothing assumed', () => {
    console.log(`[geom] packStack 50x40 x6: ${r.stalls} stalls (${r.perFloor.map((f) => f.stalls).join('/')}), side ${r.side}; ${r.notes.join(' | ')}`);
    expect(r.layout.validation.issues).toEqual([]);
    expect(passes(r.layout.validation)).toBe(true);
    expect(countableStalls(r.layout)).toBe(r.stalls);
    for (const f of r.perFloor) expect(f.stalls).toBeGreaterThan(20);
  });

  it('ramps: one from the street, one between each pair of floors, within slope and rise', () => {
    const rs = r.layout.ramps;
    expect(rs.map((x) => `${x.fromLevelRef}>${x.toLevelRef}`)).toEqual(['street>P1', 'P1>P2', 'P2>P3', 'P3>P4', 'P4>P5', 'P5>P6']);
    for (const x of rs) {
      expect((Math.abs(x.rise_m) / x.length_m) * 100).toBeLessThanOrEqual(15 + 1e-9);
      expect(Math.abs(x.rise_m)).toBeLessThanOrEqual(5);
      expect(x.width_m).toBeGreaterThanOrEqual(6);
    }
    expect(rs[0]!.length_m).toBeCloseTo(30, 9);
    expect(r.streetRamp).not.toBeNull();
  });

  it('a stack with a ramp rise over 5 m does not validate', () => {
    const tall = floors.map((f, k) => ({ ...f, floorZ_m: 5.5 + 3.2 * k }));
    expect(passes(packStack({ floors: tall, street, limits: LIMITS, validatedAt: AT }).layout.validation)).toBe(false);
  });

  it('the merged layout fails if a floor between is missing (no assumption survives merging)', () => {
    const lay = r.layout;
    const without = { ...lay, aisles: lay.aisles.filter((a) => a.levelRef !== 'P3'), stalls: lay.stalls.filter((s) => s.levelRef !== 'P3') };
    const levels = floors.map((f) => ({ ref: f.ref, polygon: f.polygon, clearHeight_m: f.clearHeight_m, floorZ_m: f.floorZ_m, atGrade: false }));
    const v = validateParkingLayout({ layout: without, levels, limits: LIMITS, validatedAt: AT });
    expect(v.checks.circulationConnectedToStreet).toBe(false);
  });
});

describe('packStack and packParking on a tower column grid', () => {
  const grid = { origin: [14.45, 3] as XY, angleDeg: 0 };
  const r = packStack({ floors, street, limits: LIMITS, grid, columnSize_m: 0.9, validatedAt: AT });
  it('validates, and every column sits on a grid node (8.1 m × 16 m)', () => {
    console.log(`[geom] packStack on 8.1 m grid: ${r.stalls} stalls (${r.perFloor.map((f) => f.stalls).join('/')}), conflicts ${r.perFloor.map((f) => f.gridConflicts.length).join('/')}`);
    expect(passes(r.layout.validation)).toBe(true);
    const cols = r.layout.obstacles.filter((o) => o.kind === 'column');
    expect(cols.length).toBeGreaterThan(0);
    for (const c of cols) {
      const cx = c.polygon.outer.reduce((s, p) => s + p[0], 0) / 4, cy = c.polygon.outer.reduce((s, p) => s + p[1], 0) / 4;
      const dx = (((cx - grid.origin[0]) % 8.1) + 8.1) % 8.1, dy = (((cy - grid.origin[1]) % 16) + 16) % 16;
      expect(Math.min(dx, 8.1 - dx)).toBeLessThan(1e-6);
      expect(Math.min(dy, 16 - dy)).toBeLessThan(1e-6);
    }
  });
  it('reports grid nodes that land in aisles instead of hiding them', () => {
    const one = packParking({
      level: { ref: 'G', polygon: { outer: rect(0, 0, 40, 50) }, clearHeight_m: 2.6, floorZ_m: 0, atGrade: true },
      limits: LIMITS, access: { point: [20, 0], inward: [0, 1], width_m: 6 }, entrances: [{ id: 'e', centre: [20, 0], width_m: 6 }],
      grid: { origin: [20, 8], angleDeg: 0 }, columnSize_m: 0.9, validatedAt: AT,
    });
    // the spine at x = 17–23 crosses the column row x = 20 + 8.1 j: nodes there are conflicts
    expect(one.gridConflicts.length).toBeGreaterThan(0);
    expect(one.notes.join(' ')).toMatch(/transfer/);
  });
});

describe('validator: ramps connect only at their ends', () => {
  it('an aisle running along a ramp side does not connect it', () => {
    const levels = [{ ref: 'B1', polygon: { outer: rect(-30, -10, 40, 30) }, clearHeight_m: 2.6, floorZ_m: -3, atGrade: false }];
    const layout = {
      stalls: [{ id: 's', levelRef: 'B1', corners: rect(0, 6, 2.4, 11) as [Vec2, Vec2, Vec2, Vec2], kind: 'standard' as const, angle_deg: 90 as const }],
      aisles: [{ id: 'a', levelRef: 'B1', polygon: { outer: rect(-20, 0, 20, 6) }, width_m: 6, oneWay: false }],
      ramps: [{ id: 'r', fromLevelRef: 'street', toLevelRef: 'B1', polygon: { outer: rect(-20, -6, 0, 0) }, length_m: 20, rise_m: -3, width_m: 6 }],
      obstacles: [], validation: null,
    };
    const v = validateParkingLayout({ layout, levels, limits: LIMITS, validatedAt: AT });
    expect(v.checks.circulationConnectedToStreet).toBe(false);
    // the same ramp turned to end on the aisle connects
    const end = { ...layout, ramps: [{ ...layout.ramps[0]!, polygon: { outer: rect(-3, -20, 3, 0) } }] };
    expect(validateParkingLayout({ layout: end, levels, limits: LIMITS, validatedAt: AT }).checks.circulationConnectedToStreet).toBe(true);
  });
});

describe('repeated floors, grid-origin search, outside ramp zone', () => {
  const r = packStack({ floors, street, limits: LIMITS, validatedAt: AT });
  it('middle floors identical to P2 reuse its layout, and the merged validation still checks them', () => {
    expect(r.perFloor.slice(2, 5).every((f) => f.notes.some((n) => /Same layout as P2/.test(n)))).toBe(true);
    expect(passes(r.layout.validation)).toBe(true);
    const ids = r.layout.stalls.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  const podium: StackFloor[] = floors.slice(0, 3).map((f, k) => ({ ...f, polygon: { outer: rect(0, 0, 54, 36) }, obstacles: [{ id: `P${k + 1}-core`, levelRef: `P${k + 1}`, polygon: { outer: rect(42, 26, 54, 36) }, kind: 'core' as const }] }));
  const base = { floors: podium, street: { point: [3, 0] as XY, inward: [0, 1] as XY }, limits: LIMITS, columnSize_m: 0.9, validatedAt: AT };
  it('searchGridOrigin reports only validated options, and they reproduce in packStack', () => {
    const s = searchGridOrigin({ ...base, grid: { origin: [0, 0], angleDeg: 0 } }, { coarseAlong_m: 2.7, coarseAcross_m: 4 });
    console.log(`[geom] grid search 54x36: ${s.evaluated} evaluations, best ${JSON.stringify(s.bestStalls)}`);
    expect(s.bestStalls).not.toBeNull();
    const b = s.bestStalls!;
    const again = packStack({ ...base, grid: { origin: b.origin, angleDeg: 0 } });
    expect(passes(again.layout.validation)).toBe(true);
    expect(again.perFloor[0]!.stalls).toBe(b.perFloorEstimate[0]);
    expect(again.perFloor[1]!.stalls).toBe(b.perFloorEstimate[1]);
    expect(again.perFloor[1]!.gridConflicts.length).toBe(b.conflicts);
    if (s.bestNoConflict) expect(s.bestNoConflict.conflicts).toBe(0);
  });

  it('rampZone "outside": the zone beside the plate, entered across the plate edge', () => {
    const plate = (k: number): StackFloor => ({ ...floors[k]!, polygon: { outer: rect(18, 0, 68, 40) }, obstacles: [] });
    const out = packStack({ floors: [0, 1, 2].map(plate), street: { point: [3, 0], inward: [0, 1] }, limits: LIMITS, rampZone: 'outside', validatedAt: AT });
    console.log(`[geom] outside ramp zone, 50x40 plate: ${out.perFloor.map((f) => f.stalls).join('/')}`);
    expect(passes(out.layout.validation)).toBe(true);
    expect(out.perFloor[1]!.stalls).toBeGreaterThan(45);
    const bad = packStack({ floors: [0, 1].map((k) => ({ ...floors[k]!, obstacles: [] })), street, limits: LIMITS, rampZone: 'outside', validatedAt: AT });
    expect(bad.stalls).toBe(0);
    expect(bad.notes.join(' ')).toMatch(/overlaps the floor plate/);
  });
});
