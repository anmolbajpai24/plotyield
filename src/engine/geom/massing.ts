/**
 * Pure massing operations for rules' design generators (GEOMETRY-DECISIONS.md, G-10).
 *
 * Geometry only: what fits where under a given envelope. The concept, its parameters and every
 * legal meaning stay in src/engine/designs (rules). Each function returns plain rings in the
 * caller's frame (EPSG:32647-local metres) and never reshapes an input.
 *
 * Conservative by construction: a plate is tested against the envelope cross-section at the TOP
 * of its storey (plus any roof allowance). The envelope only narrows with height, so the whole
 * storey is inside.
 */
import { difference, frameFor, intersection, netArea } from './clip';
import type { EnvelopeSectioner } from './envelope';
import type { XY } from './projection';
import { bboxOf, freeIntervalsX, fromF, rectF, rotFor, toF } from './strips';
import type { GeomError } from './validate';

/** Area outside a container below this is Clipper grid noise (1 cm²). */
export const MASSING_AREA_EPS_M2 = 1e-4;

const insideArea = (a: readonly XY[][], container: readonly XY[][]) => {
  if (!a.length) return 0;
  const f = frameFor(a[0]!);
  return container.length ? netArea(difference(a, container, f)) : netArea(a as XY[][]);
};
/** True if every ring of `a` lies inside the union of `container` (to 1 cm²). */
export const isInside = (a: readonly XY[][], container: readonly XY[][]) => insideArea(a, container) <= MASSING_AREA_EPS_M2;

// ---- fitRect -----------------------------------------------------------------------------------
export interface FitRectOptions {
  /** Fixed short dimension of the rectangle, m. */
  depth_m: number;
  /** Smallest acceptable long dimension, m. */
  minLength_m: number;
  /** Longest wanted, m (default: as long as fits). */
  maxLength_m?: number;
  /** Orientations to try, degrees from local +x. Default: the four longest edge directions of the region. */
  anglesDeg?: number[];
  /** Prefer positions whose centre is nearest this point (also breaks ties). */
  near?: XY;
  /** Scan step across the depth, m. Default 0.5. */
  stepM?: number;
}
export interface FitRect { ring: XY[]; length_m: number; depth_m: number; angleDeg: number; centre: XY }

function edgeAngles(region: readonly XY[][], k = 4): number[] {
  const edges: { a: number; l: number }[] = [];
  for (const r of region) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const a = ((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + 360) % 180;
    edges.push({ a: Math.round(a * 1e6) / 1e6, l });
  }
  edges.sort((x, y) => y.l - x.l);
  const out: number[] = [];
  for (const e of edges) if (!out.some((a) => Math.min(Math.abs(a - e.a), 180 - Math.abs(a - e.a)) < 0.5)) { out.push(e.a); if (out.length === k) break; }
  return out;
}

/**
 * Largest rectangle of the given depth inside `region` (simple rings, or Clipper rings with
 * holes), searched over orientations and positions. null if none reaches minLength_m.
 */
export function fitRect(region: readonly XY[][], o: FitRectOptions): FitRect | null {
  if (!region.length || !(o.depth_m > 0) || !(o.minLength_m > 0)) return null;
  const maxL = o.maxLength_m ?? Infinity;
  const step = o.stepM ?? 0.5;
  const origin = region[0]![0]!;
  let best: (FitRect & { dist: number }) | null = null;
  for (const deg of o.anglesDeg ?? edgeAngles(region)) {
    const rot = rotFor((deg * Math.PI) / 180, origin);
    const regF = region.map((r) => r.map((p) => toF(rot, p)));
    const f = frameFor(regF[0]!);
    const bb = bboxOf(regF);
    const nearF = o.near ? toF(rot, o.near) : null;
    const ys = new Set<number>();
    for (let y = bb.y0; y <= bb.y1 - o.depth_m + 1e-9; y += step) ys.add(y);
    ys.add(bb.y1 - o.depth_m);
    if (nearF) ys.add(Math.min(Math.max(nearF[1] - o.depth_m / 2, bb.y0), bb.y1 - o.depth_m));
    for (const y0 of ys) {
      if (y0 < bb.y0 - 1e-9) continue;
      for (const [a, b] of freeIntervalsX(regF, f, y0, y0 + o.depth_m, bb.x0 - 1, bb.x1 + 1)) {
        const L = Math.min(b - a, maxL);
        if (L + 1e-9 < o.minLength_m) continue;
        const cx = nearF ? Math.min(Math.max(nearF[0], a + L / 2), b - L / 2) : (a + b) / 2;
        const cy = y0 + o.depth_m / 2;
        const dist = nearF ? Math.hypot(cx - nearF[0], cy - nearF[1]) : 0;
        if (best && (L < best.length_m - 1e-6 || (Math.abs(L - best.length_m) <= 1e-6 && dist >= best.dist))) continue;
        const ring = rectF(cx - L / 2, y0, cx + L / 2, y0 + o.depth_m).map((p) => fromF(rot, p) as XY);
        best = { ring, length_m: L, depth_m: o.depth_m, angleDeg: deg, centre: fromF(rot, [cx, cy]) as XY, dist };
      }
    }
  }
  if (!best) return null;
  const { dist: _d, ...r } = best;
  return r;
}

// ---- stackPlates -------------------------------------------------------------------------------
export interface StackOptions {
  /** The intended plate outline (e.g. a fitRect result), local metres. */
  footprint: readonly XY[];
  /** Floor-to-floor of each storey from the bottom, m. */
  storeys: readonly number[];
  /** "stop": keep the plate unchanged and stop at the first storey that does not fit (a prismatic tower).
   *  "clip": cut each plate to the envelope (a stepped mass), stop when below minPlateArea_m2. */
  mode: 'stop' | 'clip';
  minPlateArea_m2?: number;
  /** Height above each storey's top that must also fit (parapet, roof structures). Default 0. */
  roofExtra_m?: number;
  /** Floor level of the first storey above siteGrade. Default 0. */
  base_m?: number;
}
export interface StackedLevel { level: number; bottom_m: number; top_m: number; pieces: XY[][]; area_m2: number }
export interface StackResult {
  levels: StackedLevel[];
  stoppedBecause: 'all-storeys' | 'envelope' | 'min-area' | 'geometry-error';
  /** Top of the last storey above siteGrade (roof slab), or base if none. */
  top_m: number;
  /** Copied from the sectioner: false means some constraint was NOT PLACED. */
  complete: boolean;
  error?: GeomError;
}

export function stackPlates(sect: EnvelopeSectioner, o: StackOptions): StackResult {
  const levels: StackedLevel[] = [];
  const minA = o.minPlateArea_m2 ?? 1;
  const extra = o.roofExtra_m ?? 0;
  let z = o.base_m ?? 0;
  const fp = [o.footprint.map(([x, y]) => [x, y] as XY)];
  const done = (why: StackResult['stoppedBecause'], error?: GeomError): StackResult => ({ levels, stoppedBecause: why, top_m: z, complete: sect.complete, ...(error ? { error } : {}) });
  for (let i = 0; i < o.storeys.length; i++) {
    const h = o.storeys[i]!;
    const top = z + h;
    const s = sect.at(top + extra);
    if (!s.ok) return done('geometry-error', s.error);
    let pieces: XY[][];
    if (o.mode === 'stop') {
      if (!isInside(fp, s.pieces)) return done('envelope');
      pieces = fp;
    } else {
      pieces = s.pieces.length ? intersection(fp, s.pieces, frameFor(fp[0]!)).filter((r) => netArea([r]) > MASSING_AREA_EPS_M2) : [];
      if (pieces.some((r) => netArea([r]) < 0)) {
        // a hole in a plate would need a courtyard Polygon the contract cannot carry
        return done('envelope');
      }
      const area = netArea(pieces);
      if (area < minA) return done(pieces.length ? 'min-area' : 'envelope');
    }
    levels.push({ level: i, bottom_m: z, top_m: top, pieces, area_m2: netArea(pieces) });
    z = top;
  }
  return done('all-storeys');
}

// ---- cores and ramps ---------------------------------------------------------------------------
/**
 * A w × d core rectangle inside every given plate (pass the smallest plates, e.g. the top
 * storey's), nearest `near` (default: the plates' area centroid). null if none fits.
 */
export function placeCore(plates: readonly XY[][], w_m: number, d_m: number, near?: XY): FitRect | null {
  if (!plates.length) return null;
  let region: XY[][] = plates.map((r) => r.map(([x, y]) => [x, y] as XY));
  if (plates.length > 1) {
    // a core has to be inside all of them: intersect
    const f = frameFor(plates[0]!);
    region = [plates[0]!.map(([x, y]) => [x, y] as XY)];
    for (const p of plates.slice(1)) region = intersection(region, [p as XY[]], f);
    if (!region.length) return null;
  }
  const c = near ?? areaCentroid(region);
  const long = Math.max(w_m, d_m), short = Math.min(w_m, d_m);
  return fitRect(region, { depth_m: short, minLength_m: long, maxLength_m: long, near: c, anglesDeg: edgeAngles(region, 2) });
}

function areaCentroid(rings: readonly XY[][]): XY {
  let A = 0, cx = 0, cy = 0;
  const o = rings[0]![0]!;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i]!, b = r[(i + 1) % r.length]!;
    const ax = a[0] - o[0], ay = a[1] - o[1], bx = b[0] - o[0], by = b[1] - o[1];
    const k = ax * by - bx * ay;
    A += k; cx += (ax + bx) * k; cy += (ay + by) * k;
  }
  return A === 0 ? o : [cx / (3 * A) + o[0], cy / (3 * A) + o[1]];
}

/**
 * A straight ramp footprint: width_m wide, centred on `point` (on the plot boundary), running
 * length_m along `inward`. insidePlot reports whether it lies wholly within the plot.
 */
export function placeRamp(plot: readonly XY[], point: XY, inward: XY, width_m: number, length_m: number): { ring: XY[]; foot: XY; insidePlot: boolean } {
  const n = Math.hypot(inward[0], inward[1]);
  const u: XY = [inward[0] / n, inward[1] / n], v: XY = [-u[1], u[0]];
  const h = width_m / 2;
  const a: XY = [point[0] - v[0] * h, point[1] - v[1] * h], b: XY = [point[0] + v[0] * h, point[1] + v[1] * h];
  const ring: XY[] = [a, b, [b[0] + u[0] * length_m, b[1] + u[1] * length_m], [a[0] + u[0] * length_m, a[1] + u[1] * length_m]];
  const foot: XY = [point[0] + u[0] * length_m, point[1] + u[1] * length_m];
  return { ring, foot, insidePlot: isInside([ring], [plot as XY[]]) };
}
