/**
 * Physical parking-layout validator (GEOMETRY-DECISIONS.md, G-9).
 *
 * Measures the drawn layout. Declared numbers (aisle width_m, ramp length_m) are trusted only as
 * far as the geometry confirms them. Every legal limit arrives in `ParkingLimits`, read by the
 * caller from rules.json R21/R22. Nothing legal is hard-coded here. The output is the contract's
 * LayoutValidation; rules decides what it means (countableStalls needs every check true and no
 * issues).
 *
 * Tolerances are numerical, not regulatory: AREA_EPS_M2 absorbs Clipper's 1 µm grid on shared
 * edges, and LEN_EPS_M absorbs floating rounding of rotated coordinates.
 */
import type { LayoutValidation, ParkingAisle, ParkingLayout, ParkingObstacle, ParkingRamp, ParkingStall } from '../../../contracts/engine';
import { difference, frameFor, insetUniform, intersection, netArea, outsetUniform, union, type Frame } from '../clip';
import type { XY } from '../projection';
import { ringProblems } from '../validate';

export const VALIDATOR_ID = 'gm-geometry/parking-validator';
export const VALIDATOR_VERSION = '1.0.0';

/** Overlap below this is grid noise on a shared edge (1 cm²). */
export const AREA_EPS_M2 = 1e-4;
/** Length rounding allowance (1 µm). Never a dimensional allowance. */
export const LEN_EPS_M = 1e-6;
/** A stall's entry side must lie within this of an aisle, metres. */
export const ENTRY_GAP_M = 0.01;
/** Contact band used to decide that two circulation pieces meet. */
export const CONTACT_M = 0.01;

/** R21/R22 parameters by their rules.json names. Lengths in metres, slopes in percent. */
export interface ParkingLimits {
  /** Where these came from, e.g. "rules.json R21,R22 @<sha>". Copied to LayoutValidation.limitsRef. */
  limitsRef: string;
  stallW: number;
  stallL90: number;
  stallL30plus: number;
  stallLparallel: number;
  aisleOver60: number;
  aisle30to60: number;
  aisleUnder30: number;
  drivewayTwoWay: number;
  drivewayOneWay: number;
  maxRampSlope: number;
  maxRunRise: number;
  landingLength: number;
  curvedMinRadius: number;
  curvedMaxSlope: number;
  minClearHeight: number;
}

/** One parking level as the caller resolved it (a basement or a plate). */
export interface ParkingLevel {
  /** Matches ParkingStall.levelRef etc. (plate or basement id). */
  ref: string;
  /** Usable parking floor, EPSG:32647-local metres. */
  polygon: { outer: XY[] };
  /** Clear height over parking and aisles; null = unknown (fails clearHeightOk). */
  clearHeight_m: number | null;
  /** Finished floor above siteGrade (negative below); null = unknown (ramp rise not cross-checked). */
  floorZ_m: number | null;
  /** True if vehicles can enter this level directly from the street through a vehicle entrance. */
  atGrade: boolean;
}

/** Vehicle entrance on the plot boundary (DesignInput.vehicleEntrances, v2). */
export interface ParkingEntrance {
  id: string;
  centre: XY;
  width_m: number;
}

export interface ValidateParkingInput {
  layout: ParkingLayout;
  levels: readonly ParkingLevel[];
  limits: ParkingLimits;
  entrances?: readonly ParkingEntrance[];
  /** When supplied, a street label alone is not a root: its physical route must validate.
   * Empty means no street route has been designed (including on an empty diagnostic layout). */
  streetConnections?: readonly {
    rampId: string;
    entranceId: string;
    frontage: readonly [XY, XY];
    corridor: { outer: XY[] };
    plot: { outer: XY[] };
  }[];
  /** Empty layouts are valid only when the caller has established that zero stalls are required. */
  allowEmpty?: boolean;
  /** ISO time stamp, supplied by the caller so results are reproducible. */
  validatedAt: string;
  /**
   * Ids of ramps or aisles to treat as already reached from the street. ONLY for packing one floor
   * of a stack, where the way down is on other floors. A layout validated with this set is not a
   * final validation: validate the merged layout of all floors without it.
   */
  assumeConnected?: readonly string[];
}

type Checks = LayoutValidation['checks'];
const MAX_ISSUES = 60;

// ---- small plane helpers ----------------------------------------------------------------------
const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const len = (v: XY) => Math.hypot(v[0], v[1]);
const lerp = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function pointInRing(p: XY, r: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function segDist(p: XY, a: XY, b: XY): number {
  const ab = sub(b, a), L2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2));
  return Math.hypot(p[0] - a[0] - t * ab[0], p[1] - a[1] - t * ab[1]);
}

function distToRing(p: XY, r: readonly XY[]): number {
  if (pointInRing(p, r)) return 0;
  let d = Infinity;
  for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(p, r[i]!, r[(i + 1) % r.length]!));
  return d;
}

interface Box { x0: number; y0: number; x1: number; y1: number }
const bbox = (r: readonly XY[]): Box => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
};
const boxesMeet = (a: Box, b: Box, pad = 0) => a.x0 <= b.x1 + pad && b.x0 <= a.x1 + pad && a.y0 <= b.y1 + pad && b.y0 <= a.y1 + pad;

const overlap = (a: readonly XY[][], b: readonly XY[][], f: Frame) => (a.length && b.length ? netArea(intersection(a, b, f)) : 0);
const outside = (a: readonly XY[][], container: readonly XY[][], f: Frame) => (container.length ? netArea(difference(a, container, f)) : netArea(a as XY[][]));

/** Stall rectangle analysis: null if not a rectangle. */
function rectOf(c: readonly XY[]): { w: number; l: number; sides: [XY, XY][] } | null {
  if (c.length !== 4) return null;
  const s = [0, 1, 2, 3].map((i) => len(sub(c[(i + 1) % 4]!, c[i]!)));
  const d1 = len(sub(c[2]!, c[0]!)), d2 = len(sub(c[3]!, c[1]!));
  const tol = 1e-6 * Math.max(1, ...s);
  if (Math.abs(s[0]! - s[2]!) > tol || Math.abs(s[1]! - s[3]!) > tol || Math.abs(d1 - d2) > tol) return null;
  if (Math.min(...s) <= 0) return null;
  return { w: Math.min(s[0]!, s[1]!), l: Math.max(s[0]!, s[1]!), sides: [0, 1, 2, 3].map((i) => [c[i]!, c[(i + 1) % 4]!] as [XY, XY]) };
}

/** Minimum stall length and aisle width for a stall angle (R21). */
export function stallRequirement(angle: ParkingStall['angle_deg'], L: ParkingLimits) {
  if (angle === 90) return { length: L.stallL90, aisle: L.aisleOver60 };
  if (angle === 0) return { length: L.stallLparallel, aisle: L.aisleUnder30 };
  return { length: L.stallL30plus, aisle: L.aisle30to60 };
}

/** Outward unit normal of side a→b relative to the stall centre. */
function outward(a: XY, b: XY, centre: XY): XY {
  const t = sub(b, a), l = len(t);
  let n: XY = [-t[1] / l, t[0] / l];
  const m = lerp(a, b, 0.5);
  if ((centre[0] - m[0]) * n[0] + (centre[1] - m[1]) * n[1] > 0) n = [-n[0], -n[1]];
  return n;
}

/** The box `depth` deep in front of side a→b. */
const frontBox = (a: XY, b: XY, n: XY, depth: number): XY[] => [a, b, [b[0] + n[0] * depth, b[1] + n[1] * depth], [a[0] + n[0] * depth, a[1] + n[1] * depth]];

export function validateParkingLayout(input: ValidateParkingInput): LayoutValidation {
  const { layout, limits: L } = input;
  const issues: string[] = [];
  const issue = (s: string) => { if (issues.length < MAX_ISSUES) issues.push(s); else if (issues.length === MAX_ISSUES) issues.push('… further issues omitted'); };
  const checks: Checks = {
    stallsInsideLevels: true,
    stallsNonOverlapping: true,
    stallsClearOfColumnsCoresObstacles: true,
    stallDimensionsOk: true,
    aisleWidthsOk: true,
    everyStallReachesAisle: true,
    circulationConnectedToStreet: true,
    rampsOk: true,
    clearHeightOk: true,
  };
  const fail = (k: keyof Checks, why: string) => { checks[k] = false; issue(why); };

  // ---- ids and levels -------------------------------------------------------------------------
  const levels = new Map<string, ParkingLevel>();
  for (const lv of input.levels) {
    if (levels.has(lv.ref)) fail('stallsInsideLevels', `level ${lv.ref} listed twice`);
    const probs = ringProblems(lv.polygon.outer);
    if (probs.length) fail('stallsInsideLevels', `level ${lv.ref} polygon is not simple (${probs[0]!.code})`);
    levels.set(lv.ref, lv);
  }
  const seen = new Set<string>();
  for (const x of [...layout.stalls, ...layout.aisles, ...layout.ramps, ...layout.obstacles]) {
    if (seen.has(x.id)) fail('stallsNonOverlapping', `id ${x.id} is used twice in the layout`);
    seen.add(x.id);
  }
  if (!input.allowEmpty && !layout.stalls.length) issue('layout has no stalls');

  const byLevel = <T extends { levelRef: string }>(xs: readonly T[]) => {
    const m = new Map<string, T[]>();
    for (const x of xs) { if (!m.has(x.levelRef)) m.set(x.levelRef, []); m.get(x.levelRef)!.push(x); }
    return m;
  };
  const stallsBy = byLevel(layout.stalls), aislesBy = byLevel(layout.aisles), obstaclesBy = byLevel(layout.obstacles);
  const rampsAt = (ref: string) => layout.ramps.filter((r) => r.fromLevelRef === ref || r.toLevelRef === ref);

  // ---- aisles: inside level, declared widths, physical width --------------------------------
  for (const a of layout.aisles) {
    const lv = levels.get(a.levelRef);
    if (!lv) { fail('aisleWidthsOk', `aisle ${a.id} is on unknown level ${a.levelRef}`); continue; }
    const f = frameFor(lv.polygon.outer);
    if (ringProblems(a.polygon.outer).length) { fail('aisleWidthsOk', `aisle ${a.id} polygon is not simple`); continue; }
    if (outside([a.polygon.outer], [lv.polygon.outer], f) > AREA_EPS_M2) fail('aisleWidthsOk', `aisle ${a.id} extends outside level ${a.levelRef}`);
    const need = a.oneWay ? L.drivewayOneWay : L.drivewayTwoWay;
    if (a.width_m + LEN_EPS_M < need) fail('aisleWidthsOk', `aisle ${a.id} declared ${a.width_m} m < ${need} m (${a.oneWay ? 'one-way' : 'two-way'} driveway)`);
    // The drawn polygon must really be that wide somewhere along its whole length: insetting by
    // just under half the declared width must leave a single piece.
    const core = insetUniform(a.polygon.outer, Math.max(0, a.width_m / 2 - 1e-3));
    if (core.length !== 1) fail('aisleWidthsOk', `aisle ${a.id} drawn narrower than its declared ${a.width_m} m (or pinched)`);
    for (const o of obstaclesBy.get(a.levelRef) ?? [])
      if (overlap([a.polygon.outer], [o.polygon.outer], f) > AREA_EPS_M2) fail('aisleWidthsOk', `aisle ${a.id} is blocked by ${o.kind} ${o.id}`);
  }

  // ---- stalls --------------------------------------------------------------------------------
  const servedBy = new Map<string, Set<string>>(); // stall id -> aisle ids
  for (const [ref, stalls] of stallsBy) {
    const lv = levels.get(ref);
    if (!lv) { for (const s of stalls) fail('stallsInsideLevels', `stall ${s.id} is on unknown level ${ref}`); continue; }
    const f = frameFor(lv.polygon.outer);
    const aisles = aislesBy.get(ref) ?? [];
    const aisleUnion = aisles.length ? union(aisles.map((a) => a.polygon.outer), f) : [];
    const obstacles: { id: string; what: string; ring: XY[] }[] = [
      ...(obstaclesBy.get(ref) ?? []).map((o: ParkingObstacle) => ({ id: o.id, what: o.kind, ring: o.polygon.outer })),
      ...aisles.map((a: ParkingAisle) => ({ id: a.id, what: 'aisle', ring: a.polygon.outer })),
      ...rampsAt(ref).map((r: ParkingRamp) => ({ id: r.id, what: 'ramp', ring: r.polygon.outer })),
    ];
    const oBoxes = obstacles.map((o) => bbox(o.ring));
    const sBoxes = stalls.map((s) => bbox(s.corners));
    const realObstacles = (obstaclesBy.get(ref) ?? []).map((o) => o.polygon.outer);

    // Batched pre-checks (one Clipper call per test for the whole level). Each is a bound: when
    // the batch total is within tolerance, every per-stall value is too, and the per-stall test
    // is skipped; otherwise the per-stall tests run exactly as before (same issues, same order).
    const rings = stalls.map((s) => s.corners as unknown as XY[]);
    const allInside = outside(rings, [lv.polygon.outer], f) <= AREA_EPS_M2; // each stall's outside ⊆ the union's
    // Σ area − area(∪) ≥ the overlap of any one pair (count ≥ 2 there).
    const noOverlaps = rings.reduce((t, r) => t + Math.abs(netArea([r])), 0) - netArea(union(rings, f)) <= AREA_EPS_M2;
    const allClear = overlap(rings, obstacles.map((o) => o.ring), f) <= AREA_EPS_M2;
    const fronts: XY[][] = [];
    for (const [i, st] of stalls.entries()) {
      if (st.kind === 'mechanical' || (st.angle_deg !== 90 && st.angle_deg !== 0)) continue;
      const rect = rectOf(rings[i]!);
      const e = rect && entryOf(rings[i]!, rect, st.angle_deg);
      if (e) fronts.push(frontBox(e.a, e.b, e.n, stallRequirement(st.angle_deg, L).aisle));
    }
    const frontsInAisles = fronts.length > 0 && outside(fronts, aisleUnion, f) <= AREA_EPS_M2;
    const frontsClear = !realObstacles.length || (fronts.length > 0 && overlap(fronts, realObstacles, f) <= AREA_EPS_M2);
    function entryOf(ring: XY[], rect: NonNullable<ReturnType<typeof rectOf>>, angle: number) {
      const centre = lerp(ring[0]!, ring[2]!, 0.5);
      const candidates = rect.sides.filter(([a, b]) => {
        const l = len(sub(b, a));
        return angle === 0 ? Math.abs(l - rect.l) <= 1e-6 * rect.l : Math.abs(l - rect.w) <= 1e-6 * rect.l;
      });
      for (const [a, b] of candidates) {
        const n = outward(a, b, centre);
        const probes = [0.02, 0.5, 0.98].map((t) => { const p = lerp(a, b, t); return [p[0] + n[0] * ENTRY_GAP_M, p[1] + n[1] * ENTRY_GAP_M] as XY; });
        const hits = probes.map((p) => aisles.filter((ai) => pointInRing(p, ai.polygon.outer)).map((ai) => ai.id));
        if (hits.every((h) => h.length)) return { served: new Set(hits.flat()), a, b, n };
      }
      return null;
    }

    stalls.forEach((s, i) => {
      const ring = s.corners as unknown as XY[];
      // inside
      if (!allInside && outside([ring], [lv.polygon.outer], f) > AREA_EPS_M2) fail('stallsInsideLevels', `stall ${s.id} extends outside level ${ref}`);
      // non-overlapping (pairs once)
      if (!noOverlaps) for (let j = i + 1; j < stalls.length; j++)
        if (boxesMeet(sBoxes[i]!, sBoxes[j]!) && overlap([ring], [stalls[j]!.corners as unknown as XY[]], f) > AREA_EPS_M2)
          fail('stallsNonOverlapping', `stalls ${s.id} and ${stalls[j]!.id} overlap`);
      // clear of columns, cores, walls, aisles, ramps
      if (!allClear) obstacles.forEach((o, k) => {
        if (boxesMeet(sBoxes[i]!, oBoxes[k]!) && overlap([ring], [o.ring], f) > AREA_EPS_M2)
          fail('stallsClearOfColumnsCoresObstacles', `stall ${s.id} overlaps ${o.what} ${o.id}`);
      });
      // dimensions
      const rect = rectOf(ring);
      if (s.kind === 'mechanical') { fail('stallDimensionsOk', `stall ${s.id} is mechanical: needs a system approval, not checked here`); return; }
      if (!rect) { fail('stallDimensionsOk', `stall ${s.id} is not a rectangle`); return; }
      const req = stallRequirement(s.angle_deg, L);
      if (rect.w + LEN_EPS_M < L.stallW || rect.l + LEN_EPS_M < req.length)
        fail('stallDimensionsOk', `stall ${s.id} is ${rect.w.toFixed(3)} × ${rect.l.toFixed(3)} m; needs ≥ ${L.stallW} × ${req.length} m at ${s.angle_deg}°`);
      // entry side: short sides (long sides for parallel stalls), lying on an aisle
      const entry = entryOf(ring, rect, s.angle_deg);
      const served = entry?.served ?? null;
      if (!served || !entry) { fail('everyStallReachesAisle', `stall ${s.id} has no entry side on an aisle`); return; }
      servedBy.set(s.id, served);
      // aisle width for this angle: declared, and physically clear in front of 90° and parallel stalls
      for (const id of served) {
        const ai = aisles.find((x) => x.id === id)!;
        if (ai.width_m + LEN_EPS_M < req.aisle) fail('aisleWidthsOk', `aisle ${id} declared ${ai.width_m} m < ${req.aisle} m needed for ${s.angle_deg}° stall ${s.id}`);
        if (s.angle_deg === 90 && ai.oneWay) fail('aisleWidthsOk', `90° stall ${s.id} is served by one-way aisle ${id}`);
      }
      if (s.angle_deg === 90 || s.angle_deg === 0) {
        const box = frontBox(entry.a, entry.b, entry.n, req.aisle);
        if (!frontsInAisles && outside([box], aisleUnion, f) > AREA_EPS_M2) fail('aisleWidthsOk', `stall ${s.id}: the ${req.aisle} m manoeuvre space in front of it is not all aisle`);
        else if (!frontsClear && realObstacles.length && overlap([box], realObstacles, f) > AREA_EPS_M2) fail('aisleWidthsOk', `stall ${s.id}: an obstacle stands in its ${req.aisle} m manoeuvre space`);
      }
    });
  }

  // ---- ramps ---------------------------------------------------------------------------------
  for (const r of layout.ramps) {
    for (const ref of [r.fromLevelRef, r.toLevelRef]) if (ref !== 'street' && !levels.has(ref)) fail('rampsOk', `ramp ${r.id} refers to unknown level ${ref}`);
    if (!(r.length_m > 0) || !(r.width_m > 0)) { fail('rampsOk', `ramp ${r.id} has no length or width`); continue; }
    const slope = (Math.abs(r.rise_m) / r.length_m) * 100;
    const curved = r.innerRadius_m !== undefined;
    const maxSlope = curved ? L.curvedMaxSlope : L.maxRampSlope;
    if (slope > maxSlope + 1e-9) fail('rampsOk', `ramp ${r.id} slope ${slope.toFixed(2)} % > ${maxSlope} %`);
    if (curved && r.innerRadius_m! + LEN_EPS_M < L.curvedMinRadius) fail('rampsOk', `ramp ${r.id} inner radius ${r.innerRadius_m} m < ${L.curvedMinRadius} m`);
    if (Math.abs(r.rise_m) > L.maxRunRise + 1e-9) fail('rampsOk', `ramp ${r.id} rises ${Math.abs(r.rise_m)} m in one run (> ${L.maxRunRise} m) and the contract has no landing to show`);
    if (r.width_m + LEN_EPS_M < L.drivewayOneWay) fail('rampsOk', `ramp ${r.id} width ${r.width_m} m < ${L.drivewayOneWay} m`);
    const ring = r.polygon.outer;
    if (ringProblems(ring).length) { fail('rampsOk', `ramp ${r.id} polygon is not simple`); continue; }
    if (!curved) {
      const rect = rectOf(ring);
      if (!rect) fail('rampsOk', `ramp ${r.id} (straight) is not drawn as a rectangle`);
      else if (rect.w + LEN_EPS_M < r.width_m || rect.l + LEN_EPS_M < r.length_m) fail('rampsOk', `ramp ${r.id} drawn ${rect.w.toFixed(3)} × ${rect.l.toFixed(3)} m, declared ${r.width_m} × ${r.length_m} m`);
    } else if (Math.abs(netArea([ring])) + AREA_EPS_M2 < r.length_m * r.width_m * 0.999) fail('rampsOk', `ramp ${r.id} (curved) drawn smaller than its declared length × width`);
    const z = (ref: string) => (ref === 'street' ? 0 : levels.get(ref)?.floorZ_m ?? null);
    const zf = z(r.fromLevelRef), zt = z(r.toLevelRef);
    if (zf !== null && zt !== null && Math.abs(Math.abs(zt - zf) - Math.abs(r.rise_m)) > 0.01)
      fail('rampsOk', `ramp ${r.id} rise ${r.rise_m} m does not match the level difference ${(zt - zf).toFixed(2)} m`);
  }

  // ---- circulation: aisles and ramps reachable from the street --------------------------------
  // A ramp is entered only at its ends: for a straight (rectangular) ramp, contact counts only
  // across its two short sides, never along its length.
  type Node = { id: string; levels: string[]; ring: XY[]; root: boolean; ends: XY[][] | null };
  const rampEnds = (r: ParkingRamp): XY[][] | null => {
    if (r.innerRadius_m !== undefined) return null;
    const rect = rectOf(r.polygon.outer);
    if (!rect) return null;
    const c = lerp(r.polygon.outer[0]!, r.polygon.outer[2]!, 0.5);
    return rect.sides.filter(([a, b]) => Math.abs(len(sub(b, a)) - rect.w) <= 1e-6 * rect.l).map(([a, b]) => frontBox(a, b, outward(a, b, c), CONTACT_M));
  };
  const assumed = new Set(input.assumeConnected ?? []);
  const streetRoot = (r: ParkingRamp): boolean => {
    if (r.fromLevelRef !== 'street' && r.toLevelRef !== 'street') return false;
    if (input.streetConnections === undefined) return true; // Existing stack callers supply their own street geometry.
    const routes = input.streetConnections.filter((c) => c.rampId === r.id);
    for (const route of routes) {
      const entrance = input.entrances?.find((e) => e.id === route.entranceId);
      if (!entrance || entrance.width_m + LEN_EPS_M < L.drivewayOneWay) continue;
      const [a, b] = route.frontage, d = sub(b, a), length = len(d);
      const along = ((entrance.centre[0] - a[0]) * d[0] + (entrance.centre[1] - a[1]) * d[1]) / length;
      if (segDist(entrance.centre, a, b) > CONTACT_M || along < entrance.width_m / 2 || along > length - entrance.width_m / 2) continue;
      const corridor = route.corridor.outer;
      if (ringProblems(corridor).length || distToRing(entrance.centre, corridor) > CONTACT_M) continue;
      if (insetUniform(corridor, L.drivewayOneWay / 2 - 1e-3).length !== 1) continue;
      const f = frameFor(route.plot.outer);
      if (outside([corridor], [route.plot.outer], f) > AREA_EPS_M2) continue;
      // Require a driveway-wide contact at an END of the ramp, not its long side.
      const connected = rampEnds(r)?.some((strip) => netArea(intersection([strip], [corridor], f)) >= CONTACT_M * L.drivewayOneWay - AREA_EPS_M2);
      if (connected) return true;
    }
    fail('circulationConnectedToStreet', `ramp ${r.id} has no driveway-width route from an entrance on the detected road-facing edge`);
    return false;
  };
  const nodes: Node[] = [
    ...layout.aisles.map((a) => ({ id: a.id, levels: [a.levelRef], ring: a.polygon.outer, root: assumed.has(a.id), ends: null })),
    ...layout.ramps.map((r) => ({
      id: r.id, levels: [r.fromLevelRef, r.toLevelRef].filter((x) => x !== 'street'), ring: r.polygon.outer,
      root: streetRoot(r) || assumed.has(r.id), ends: rampEnds(r),
    })),
  ];
  for (const nd of nodes) {
    if (nd.root) continue;
    const lv = levels.get(nd.levels[0] ?? '');
    if (!lv?.atGrade) continue;
    for (const e of input.entrances ?? []) {
      if (distToRing(e.centre, nd.ring) <= CONTACT_M) {
        if (e.width_m + LEN_EPS_M < L.drivewayOneWay) issue(`entrance ${e.id} is ${e.width_m} m wide (< ${L.drivewayOneWay} m)`);
        else nd.root = true;
      }
    }
  }
  const need = L.drivewayOneWay; // a connection must be at least one driveway wide
  const meets = (a: Node, b: Node): boolean => {
    if (!a.levels.some((x) => b.levels.includes(x))) return false;
    if (!boxesMeet(bbox(a.ring), bbox(b.ring), CONTACT_M)) return false;
    const f = frameFor(a.ring);
    const full = (strip: XY[], ring: XY[]) => netArea(intersection([strip], [ring], f)) >= CONTACT_M * need - AREA_EPS_M2;
    // Ramp ends are thin strips just outside the ramp; the other piece must cover one over a
    // driveway width (end to end for two ramps).
    if (a.ends && b.ends) return a.ends.some((e) => full(e, b.ring)) && b.ends.some((e) => full(e, a.ring));
    if (a.ends || b.ends) {
      const [r, o] = a.ends ? [a, b] : [b, a];
      return r.ends!.some((e) => full(e, o.ring));
    }
    return netArea(intersection(outsetUniform(a.ring, CONTACT_M), [b.ring], f)) >= CONTACT_M * need - AREA_EPS_M2;
  };
  const reached = new Set<string>();
  const queue = nodes.filter((n) => n.root);
  for (const n of queue) reached.add(n.id);
  while (queue.length) {
    const a = queue.shift()!;
    for (const b of nodes) if (!reached.has(b.id) && meets(a, b)) { reached.add(b.id); queue.push(b); }
  }
  if (!nodes.some((n) => n.root) && (layout.stalls.length || input.streetConnections !== undefined)) fail('circulationConnectedToStreet', 'no ramp from the street and no aisle at a vehicle entrance');
  for (const [sid, aisleIds] of servedBy)
    if (![...aisleIds].some((id) => reached.has(id))) fail('circulationConnectedToStreet', `stall ${sid} is on aisles not connected to the street`);
  for (const r of layout.ramps) if (!reached.has(r.id)) fail('circulationConnectedToStreet', `ramp ${r.id} is not connected to the street`);
  if (input.allowEmpty && layout.ramps.length && !layout.aisles.some((a) => reached.has(a.id)))
    fail('circulationConnectedToStreet', 'the ramp does not discharge into a connected aisle or turning area');

  // ---- clear height --------------------------------------------------------------------------
  const used = new Set([...layout.stalls, ...layout.aisles].map((x) => x.levelRef));
  for (const r of layout.ramps) for (const ref of [r.fromLevelRef, r.toLevelRef]) if (ref !== 'street') used.add(ref);
  for (const ref of used) {
    const lv = levels.get(ref);
    if (!lv) continue;
    if (lv.clearHeight_m === null) fail('clearHeightOk', `level ${ref} clear height unknown (parking, aisle or ramp)`);
    else if (lv.clearHeight_m + LEN_EPS_M < L.minClearHeight) fail('clearHeightOk', `level ${ref} clear height ${lv.clearHeight_m} m < ${L.minClearHeight} m`);
  }

  return {
    validator: VALIDATOR_ID,
    validatorVersion: VALIDATOR_VERSION,
    validatedAt: input.validatedAt,
    limitsRef: L.limitsRef,
    checks,
    issues,
  };
}
