import { describe, expect, it } from 'vitest';
import type { ParkingLayout, ParkingStall, Vec2 } from '../../../contracts/engine';
import { countableStalls } from '../../designs/parking';
import { netArea, outsetUniform } from '../clip';
import type { XY } from '../projection';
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

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const quad = (r: Vec2[]) => r as unknown as ParkingStall['corners'];

/** 40 × 16 m at-grade deck: 6 m two-way aisle (y 5–11) with 2.4 × 5 m stalls both sides, entrance at x = 0. */
function deck(n = 10, opts: { rotate?: number } = {}) {
  const rot = (p: XY): Vec2 => {
    const t = opts.rotate ?? 0, c = Math.cos(t), s = Math.sin(t);
    return [p[0] * c - p[1] * s + 1000, p[0] * s + p[1] * c + 2000];
  };
  const R = (r: Vec2[]) => r.map(rot);
  const stalls: ParkingStall[] = [];
  for (let i = 0; i < n; i++) {
    stalls.push({ id: `s${i}a`, levelRef: 'G', corners: quad(R(rect(i * 2.4, 0, (i + 1) * 2.4, 5))), kind: 'standard', angle_deg: 90 });
    stalls.push({ id: `s${i}b`, levelRef: 'G', corners: quad(R(rect(i * 2.4, 11, (i + 1) * 2.4, 16))), kind: 'standard', angle_deg: 90 });
  }
  const layout: ParkingLayout = {
    stalls,
    aisles: [{ id: 'a1', levelRef: 'G', polygon: { outer: R(rect(0, 5, 40, 11)) }, width_m: 6, oneWay: false }],
    ramps: [],
    obstacles: [{ id: 'c1', levelRef: 'G', polygon: { outer: R(rect(n * 2.4, 0, n * 2.4 + 0.6, 0.6)) }, kind: 'column' }],
    validation: null,
  };
  const levels: ParkingLevel[] = [{ ref: 'G', polygon: { outer: R(rect(0, 0, 40, 16)) }, clearHeight_m: 2.4, floorZ_m: 0, atGrade: true }];
  return { layout, levels, entrances: [{ id: 'e1', centre: rot([0, 8]), width_m: 6 }], rot };
}

const run = (d: ReturnType<typeof deck>) => validateParkingLayout({ ...d, limits: LIMITS, validatedAt: '2026-12-06T00:00:00Z' });
const failed = (v: ReturnType<typeof run>) => Object.entries(v.checks).filter(([, ok]) => !ok).map(([k]) => k);

describe('parking validator: a valid double-loaded deck', () => {
  it.each([[0], [0.37], [-2.1]] as [number][])('passes every check (rotation %f rad)', (rotate) => {
    const v = run(deck(10, { rotate }));
    expect(failed(v)).toEqual([]);
    expect(v.issues).toEqual([]);
    expect(v.limitsRef).toBe(LIMITS.limitsRef);
    expect(countableStalls({ ...deck(10, { rotate }).layout, validation: v })).toBe(20);
  });
});

describe('parking validator: each physical fault fails its own check', () => {
  const cases: [string, (d: ReturnType<typeof deck>) => void, string][] = [
    ['stall 2.30 m wide', (d) => { d.layout.stalls[0]!.corners = quad(rect(0, 0, 2.3, 5).map(d.rot)); }, 'stallDimensionsOk'],
    ['stall 4.90 m deep', (d) => { d.layout.stalls[0]!.corners = quad(rect(0, 0.1, 2.4, 5).map(d.rot)); }, 'stallDimensionsOk'],
    ['non-rectangular stall', (d) => { d.layout.stalls[0]!.corners = quad(([[0, 0], [2.4, 0], [2.6, 5], [0, 5]] as XY[]).map(d.rot)); }, 'stallDimensionsOk'],
    ['mechanical stall', (d) => { d.layout.stalls[0]!.kind = 'mechanical'; }, 'stallDimensionsOk'],
    ['two stalls overlap', (d) => { d.layout.stalls[2]!.corners = quad(rect(1.2, 0, 3.6, 5).map(d.rot)); }, 'stallsNonOverlapping'],
    ['column inside a stall', (d) => { d.layout.obstacles[0]!.polygon.outer = rect(1, 0, 1.6, 0.6).map(d.rot); }, 'stallsClearOfColumnsCoresObstacles'],
    ['stall poking into the aisle', (d) => { d.layout.stalls[0]!.corners = quad(rect(0, 0.5, 2.4, 5.5).map(d.rot)); }, 'stallsClearOfColumnsCoresObstacles'],
    ['stall outside the level', (d) => { d.layout.stalls[1]!.corners = quad(rect(0, 11.5, 2.4, 16.5).map(d.rot)); }, 'stallsInsideLevels'],
    ['stall not touching an aisle', (d) => { d.layout.stalls[1]!.corners = quad(rect(0, 11.2, 2.4, 16.2).map(d.rot)); d.levels[0]!.polygon.outer = rect(0, 0, 40, 17).map(d.rot); }, 'everyStallReachesAisle'],
    ['aisle declared 5.5 m', (d) => { d.layout.aisles[0]!.width_m = 5.5; }, 'aisleWidthsOk'],
    ['aisle drawn 5 m, declared 6 m', (d) => { d.layout.aisles[0]!.polygon.outer = rect(0, 5, 40, 10).map(d.rot); }, 'aisleWidthsOk'],
    ['90° stalls on a one-way aisle', (d) => { d.layout.aisles[0]!.oneWay = true; }, 'aisleWidthsOk'],
    ['column in a manoeuvre space', (d) => { d.layout.obstacles[0]!.polygon.outer = rect(3, 7.7, 3.6, 8.3).map(d.rot); }, 'aisleWidthsOk'],
    ['no vehicle entrance', (d) => { d.entrances = []; }, 'circulationConnectedToStreet'],
    ['entrance on a level that is not at grade', (d) => { d.levels[0]!.atGrade = false; }, 'circulationConnectedToStreet'],
    ['clear height unknown', (d) => { d.levels[0]!.clearHeight_m = null; }, 'clearHeightOk'],
    ['clear height 2.0 m', (d) => { d.levels[0]!.clearHeight_m = 2.0; }, 'clearHeightOk'],
  ];
  it.each(cases)('%s', (_name, mutate, check) => {
    const d = deck();
    mutate(d);
    const v = run(d);
    expect(failed(v)).toContain(check);
    expect(v.issues.length).toBeGreaterThan(0);
    expect(countableStalls({ ...d.layout, validation: v })).toBeNull();
  });
});

describe('parking validator: ramps and basement circulation', () => {
  /** Basement B1 (floor −3 m) reached by a straight 20 m ramp from the street. */
  function basement(ramp: Partial<{ length: number; rise: number; width: number; drawnLen: number; to: string }> = {}) {
    const d = deck();
    for (const s of d.layout.stalls) s.levelRef = 'B1';
    d.layout.aisles[0]!.levelRef = 'B1';
    d.layout.obstacles[0]!.levelRef = 'B1';
    d.levels[0] = { ...d.levels[0]!, ref: 'B1', floorZ_m: -3, atGrade: false };
    d.entrances = [];
    const L = ramp.length ?? 20, W = ramp.width ?? 6;
    d.layout.ramps = [{
      id: 'r1', fromLevelRef: 'street', toLevelRef: ramp.to ?? 'B1',
      polygon: { outer: rect(-(ramp.drawnLen ?? L), 5, 0, 5 + W).map(d.rot) },
      length_m: L, rise_m: ramp.rise ?? -3, width_m: W,
    }];
    return d;
  }
  it('a 15 % straight ramp from the street serves the basement', () => {
    const v = run(basement());
    expect(failed(v)).toEqual([]);
    expect(v.issues).toEqual([]);
  });
  const rampCases: [string, Parameters<typeof basement>[0], string][] = [
    ['ramp steeper than 15 %', { length: 18 }, 'rampsOk'],
    ['ramp rise over 5 m without a landing', { length: 40, rise: -6 }, 'rampsOk'],
    ['rise does not match the level difference', { rise: -2.5 }, 'rampsOk'],
    ['ramp narrower than a one-way driveway', { width: 3 }, 'rampsOk'],
    ['ramp drawn shorter than declared', { drawnLen: 15 }, 'rampsOk'],
    ['ramp to an unknown level', { to: 'B9' }, 'rampsOk'],
  ];
  it.each(rampCases)('%s fails rampsOk', (_n, r, check) => {
    expect(failed(run(basement(r)))).toContain(check);
  });
  it('a basement with no ramp is not connected to the street', () => {
    const d = basement();
    d.layout.ramps = [];
    expect(failed(run(d))).toContain('circulationConnectedToStreet');
  });
  it('a ramp touching the aisle only at a corner does not connect it', () => {
    const d = basement();
    d.layout.ramps[0]!.polygon.outer = rect(-20, -1, 0, 5).map(d.rot); // meets the aisle (x ≥ 0, y 5–11) only at (0, 5)
    expect(failed(run(d))).toContain('circulationConnectedToStreet');
  });
  it('validates an actual entrance-to-ramp approach instead of trusting a street label', () => {
    const d = basement();
    const entrance = { id: 'road-entrance', centre: d.rot([-30, 8]), width_m: 6 };
    const route = { rampId: 'r1', entranceId: entrance.id,
      frontage: [d.rot([-30, -2]), d.rot([-30, 18])] as [Vec2, Vec2],
      corridor: { outer: rect(-30, 5, -20, 11).map(d.rot) }, plot: { outer: rect(-30, -5, 45, 20).map(d.rot) } };
    const check = (routes = [route], e = entrance) => validateParkingLayout({ ...d, entrances: [e], streetConnections: routes, limits: LIMITS, validatedAt: '2026-12-06T00:00:00Z' });
    expect(failed(check())).toEqual([]);
    expect(failed(check([]))).toContain('circulationConnectedToStreet');
    expect(failed(check([route], { ...entrance, centre: d.rot([-29, 8]) }))).toContain('circulationConnectedToStreet');
    expect(failed(check([{ ...route, corridor: { outer: rect(-30, -1, -20, 5).map(d.rot) } }]))).toContain('circulationConnectedToStreet');
    expect(failed(check([{ ...route, frontage: [d.rot([-30, 7]), d.rot([-30, 9])] }]))).toContain('circulationConnectedToStreet');
  });
});

describe('clip.outsetUniform', () => {
  it.each([[false], [true]] as [boolean][])('grows a ring of either winding (reversed %s)', (rev) => {
    const r = rect(0, 0, 10, 4);
    const ring = rev ? [...r].reverse() : r;
    const out = outsetUniform(ring, 0.5);
    expect(out.length).toBe(1);
    expect(Math.abs(netArea(out))).toBeCloseTo(11 * 5, 6);
  });
});
