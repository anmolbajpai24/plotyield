/**
 * Multi-floor podium parking (GEOMETRY-DECISIONS.md, G-11).
 *
 * Ramp system (straight, two-way, stacked):
 *  - R0 runs from the street entrance straight inward in lane L1 up to the first parking floor.
 *  - Every later ramp R_k (floor k to k+1) sits in lane L2, beside L1, in ONE footprint
 *    [a, b] along the inward axis. They stack with a vertical gap of one floor-to-floor, so the
 *    headroom between stacked ramps is floor-to-floor minus slab.
 *  - On each floor, cars arrive at s = b (top of the ramp below), drive back along a return
 *    aisle beside L2, and leave at s = a (foot of the ramp above). Landing aisles sit across
 *    both ramp ends.
 *  - The floor's bays and spine are packed from the outer edge of the return aisle.
 *
 * Every floor is packed and validated in context, then the merged layout of all floors is
 * validated with nothing assumed. Only that final validation counts.
 */
import type { LayoutValidation, ParkingAisle, ParkingLayout, ParkingObstacle, ParkingRamp, Vec2 } from '../../../contracts/engine';
import { isInside } from '../massing';
import type { XY } from '../projection';
import { packParking, type PackGrid } from './pack';
import { validateParkingLayout, type ParkingLevel, type ParkingLimits } from './validate';

export interface StackFloor {
  /** Level id (e.g. the FloorPlate id). */
  ref: string;
  /** Usable parking floor, local metres. */
  polygon: { outer: XY[] };
  /** Finished floor above siteGrade. Floors must be listed bottom to top. */
  floorZ_m: number;
  clearHeight_m: number | null;
  /** Core, shafts etc. on this floor. */
  obstacles?: readonly ParkingObstacle[];
}

export interface PackStackInput {
  floors: readonly StackFloor[];
  /** Vehicle entrance on the plot boundary at grade: centre and unit inward direction. */
  street: { point: XY; inward: XY };
  limits: ParkingLimits;
  /** Ramp width; default limits.drivewayTwoWay (each ramp carries both directions). */
  rampWidth_m?: number;
  /** Design slope; default limits.maxRampSlope. */
  rampSlope_pct?: number;
  /** Slab plus structure between floors, for the ramp headroom check. Default 0.6 m. */
  slab_m?: number;
  grid?: PackGrid;
  columnSize_m?: number;
  stallsPerBay?: number;
  validatedAt: string;
}

export interface PackStackResult {
  /** All floors merged and validated together (nothing assumed). */
  layout: ParkingLayout & { validation: LayoutValidation };
  stalls: number;
  perFloor: { ref: string; stalls: number; gridConflicts: XY[]; notes: string[] }[];
  /** R0's footprint at grade (the ground floor must leave it clear). */
  streetRamp: XY[] | null;
  /** Which side of L1 the stacked lane went: +1 = left of inward, -1 = right. */
  side: 1 | -1;
  notes: string[];
}

const ceilCm = (x: number) => Math.ceil(x * 100 - 1e-9) / 100;

/** packStack with the stacked lane forced to one side (+1 = left of inward). */
export function packStackSide(input: PackStackInput, side: 1 | -1): PackStackResult {
  const L = input.limits;
  const floors = input.floors;
  const notes: string[] = [];
  const w = input.rampWidth_m ?? L.drivewayTwoWay;
  const slope = input.rampSlope_pct ?? L.maxRampSlope;
  const A = L.aisleOver60;
  const slab = input.slab_m ?? 0.6;
  const P = input.street.point;
  const nrm = Math.hypot(input.street.inward[0], input.street.inward[1]);
  const u: XY = [input.street.inward[0] / nrm, input.street.inward[1] / nrm];
  const v: XY = [-u[1] * side, u[0] * side]; // towards L2
  const at = (s: number, t: number): Vec2 => [P[0] + u[0] * s + v[0] * t, P[1] + u[1] * s + v[1] * t];
  const box = (s0: number, s1: number, t0: number, t1: number): Vec2[] => {
    const r = [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)];
    return side === 1 ? r : r.reverse();
  };

  const levels: ParkingLevel[] = floors.map((f) => ({ ref: f.ref, polygon: f.polygon, clearHeight_m: f.clearHeight_m, floorZ_m: f.floorZ_m, atGrade: false }));
  const empty = (why: string): PackStackResult => {
    notes.push(why);
    const layout: ParkingLayout = { stalls: [], aisles: [], ramps: [], obstacles: [], validation: null };
    const validation = validateParkingLayout({ layout, levels, limits: L, validatedAt: input.validatedAt });
    return { layout: { ...layout, validation }, stalls: 0, perFloor: [], streetRamp: null, side, notes };
  };
  if (!floors.length) return empty('No parking floors given.');
  for (let k = 1; k < floors.length; k++) if (!(floors[k]!.floorZ_m > floors[k - 1]!.floorZ_m)) return empty('Floors must be listed bottom to top with rising floorZ_m.');
  if (!(floors[0]!.floorZ_m > 0)) return empty('The first parking floor must be above grade for a street ramp.');

  // Ramp lengths: R0 rises to floor 1; the stacked ramps all use the longest inter-floor run.
  const rise0 = floors[0]!.floorZ_m;
  const Ls = ceilCm(rise0 / (slope / 100));
  const rises = floors.slice(1).map((f, k) => f.floorZ_m - floors[k]!.floorZ_m);
  const Li = rises.length ? ceilCm(Math.max(...rises) / (slope / 100)) : 0;
  for (const [i, r] of [rise0, ...rises].entries()) if (r > L.maxRunRise + 1e-9) notes.push(`Ramp ${i} rises ${r} m in one run (> ${L.maxRunRise} m): it will fail validation.`);
  // Headroom between stacked ramps (and above R0) is floor-to-floor minus slab.
  for (const [i, r] of rises.entries()) if (r - slab < L.minClearHeight) notes.push(`Headroom over ramp ${i + 1} is ${(r - slab).toFixed(2)} m (< ${L.minClearHeight} m).`);
  const b = Ls, a = b - Li;
  const tL1: [number, number] = [-w / 2, w / 2], tL2: [number, number] = [w / 2, 1.5 * w], tRet: [number, number] = [1.5 * w, 1.5 * w + A];

  const ramps: ParkingRamp[] = [{ id: 'R0', fromLevelRef: 'street', toLevelRef: floors[0]!.ref, polygon: { outer: box(0, Ls, tL1[0], tL1[1]) }, length_m: Ls, rise_m: rise0, width_m: w }];
  for (let k = 0; k + 1 < floors.length; k++)
    ramps.push({ id: `R${k + 1}`, fromLevelRef: floors[k]!.ref, toLevelRef: floors[k + 1]!.ref, polygon: { outer: box(a, b, tL2[0], tL2[1]) }, length_m: Li, rise_m: rises[k]!, width_m: w });

  const merged: ParkingLayout = { stalls: [], aisles: [], ramps, obstacles: [], validation: null };
  const perFloor: PackStackResult['perFloor'] = [];
  for (let k = 0; k < floors.length; k++) {
    const fl = floors[k]!;
    const level = levels[k]!;
    const here = ramps.filter((r) => r.fromLevelRef === fl.ref || r.toLevelRef === fl.ref);
    const arriving = here.find((r) => r.toLevelRef === fl.ref)!;
    const departing = here.find((r) => r.fromLevelRef === fl.ref);
    const aisle = (id: string, outer: Vec2[]): ParkingAisle => ({ id: `${fl.ref}-${id}`, levelRef: fl.ref, polygon: { outer }, width_m: A, oneWay: false });
    const pre: ParkingAisle[] = [];
    // Above P1, lane L1 (over the street ramp) is plain floor: use it as an aisle with stalls beside it.
    let l1: Vec2[] | null = null;
    if (k > 0) for (let s0 = 0; b - s0 >= A; s0 += 0.5) { const r = box(s0, b, tL1[0], tL1[1]); if (isInside([r as XY[]], [fl.polygon.outer])) { l1 = r; break; } }
    if (k === 0 || l1) pre.push(aisle('land-top', box(b, b + A, tL1[0], tRet[1]))); // spans L1: R0 arrives there on P1
    else pre.push(aisle('land-top', box(b, b + A, tL2[0], tRet[1])));
    if (l1) pre.push(aisle('lane1', l1));
    if (Li > 0) {
      pre.push(aisle('return', box(a, b, tRet[0], tRet[1])));
      if (departing || k > 0) pre.push(aisle('land-foot', box(a - A, a, tL2[0], tRet[1])));
    }
    const r = packParking({
      level, limits: L,
      access: Li > 0 ? { point: at((a + b) / 2, tRet[1]), inward: v, width_m: Li } : { point: at(b + A, (tL1[0] + tRet[1]) / 2), inward: u, width_m: tRet[1] - tL1[0] },
      obstacles: fl.obstacles ?? [], ramps: here, preAisles: pre, contextLevels: levels,
      assumeConnected: [arriving.id],
      ...(input.grid ? { grid: input.grid } : {}),
      ...(input.columnSize_m !== undefined ? { columnSize_m: input.columnSize_m } : {}),
      ...(input.stallsPerBay !== undefined ? { stallsPerBay: input.stallsPerBay } : {}),
      validatedAt: input.validatedAt,
    });
    const ok = r.layout.validation.issues.length === 0 && Object.values(r.layout.validation.checks).every(Boolean);
    if (!ok) notes.push(`Floor ${fl.ref} did not validate: ${r.layout.validation.issues.slice(0, 3).join('; ')}`);
    perFloor.push({ ref: fl.ref, stalls: ok ? r.stalls : 0, gridConflicts: r.gridConflicts, notes: r.notes });
    merged.stalls.push(...r.layout.stalls);
    merged.aisles.push(...r.layout.aisles);
    merged.obstacles.push(...r.layout.obstacles.filter((o) => !merged.obstacles.some((x) => x.id === o.id)));
  }
  const validation = validateParkingLayout({ layout: merged, levels, limits: L, validatedAt: input.validatedAt });
  return { layout: { ...merged, validation }, stalls: merged.stalls.length, perFloor, streetRamp: ramps[0]!.polygon.outer as XY[], side, notes };
}

/** Pack every floor of a podium with one stacked ramp system; tries the stacked lane on both sides. */
export function packStack(input: PackStackInput): PackStackResult {
  const passes = (r: PackStackResult) => r.layout.validation.issues.length === 0 && Object.values(r.layout.validation.checks).every(Boolean);
  const results = ([1, -1] as const).map((side) => packStackSide(input, side));
  results.sort((x, y) => Number(passes(y)) - Number(passes(x)) || y.stalls - x.stalls);
  return results[0]!;
}
