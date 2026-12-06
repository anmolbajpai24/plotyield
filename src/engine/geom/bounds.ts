/**
 * Plot tolerance bounds as their true meaning (contract v4; GEOMETRY-DECISIONS.md, G-12).
 *
 *   contracted (−d): every point at least d inside the plot  — erosion by a disk of radius d
 *   expanded   (+d): every point within d of the plot        — dilation by a disk of radius d
 *
 * Clipper offset with ROUND joins is that disk operation (a mitre join would put expanded corners
 * more than d away and let contracted reflex corners come closer than d).
 *
 * Conservative to BOUND_ACCURACY_M (1 cm, agreed with rules for v4): the offset is d + 1 cm and
 * arcs are chords at most 1 cm inside their circle, so every chord is at least d away. Hence
 * contracted ⊆ true erosion, expanded ⊇ true dilation, each within 1 cm of the exact set.
 * (Exact-d arcs at 0.1 mm would cost ~190 vertices per half-turn at d = 3 m.)
 *
 * - The user's ring is never changed; a bound is derived geometry. Short edges simply have no
 *   counterpart at a bound (plotEdges[i].parts is empty).
 * - The contracted bound may split into several pieces (never holes: the complement of an
 *   erosion is connected). The expanded bound may enclose a courtyard where the plot nearly
 *   closes on itself; it is then cut into simple pieces that tile it exactly (contract Polygons
 *   have no holes). The bound area is the total over pieces.
 * - OFFSET_COLLAPSED only when the eroded region is empty.
 * - Edge tracing: a bound edge lying on the offset line of plot edge i, within edge i's extent,
 *   derives from i; anything else (corner arcs, the cuts of a courtyard) is null.
 *
 * Pieces keep the plot's winding. Pure plane geometry in metres; no regulatory meaning.
 */
import { EndType, JoinType, inflatePathsD, type PathD } from 'clipper2-ts';
import { PRECISION_DECIMALS } from './clip';
import type { PlotBound } from './offset';
import type { XY } from './projection';
import { MIN_AREA_M2, TOUCH_TOLERANCE_M, signedArea2, type GeomError } from './validate';
import { simplePieces } from './zones';

/** Accuracy of a bound, m: the offset margin and the arc chord tolerance (conservative, see above). */
export const BOUND_ACCURACY_M = 0.01;
/** A bound edge counts as on an offset line when both ends are this close to it, m. */
export const EDGE_TRACE_TOL_M = 2e-5;

export interface PlotBoundGeometry {
  ok: true;
  bound: PlotBound;
  /** Requested tolerance d, m. */
  distance_m: number;
  /** Offset actually applied: d + accuracy (0 when d = 0). Edge tracing uses offset lines at this distance. */
  offset_m: number;
  /** The bound is conservative to this distance, m. */
  accuracy_m: number;
  join: 'round';
  /** Simple rings, at least one, in the plot's winding. */
  pieces: XY[][];
  /** Total area of the pieces, m². */
  area_m2: number;
  /** edgeSource[p][k]: plot edge whose offset line holds edge k (vertex k → k+1) of piece p; null = corner arc or cut. */
  edgeSource: (number | null)[][];
  /** Per plot edge: the bound edges on its offset line, and their total length within the edge's extent. Empty = gone. */
  plotEdges: { parts: { piece: number; edge: number }[]; length_m: number }[];
}
export type PlotBoundResult = PlotBoundGeometry | { ok: false; error: GeomError };

/** `exact` (tests only): no margin and fine arcs, to check the method itself against buffer(±d). */
export function plotBounds(ring: readonly XY[], toleranceM: number, bound: PlotBound, opts: { exact?: boolean } = {}): PlotBoundResult {
  if (!(toleranceM >= 0) || !Number.isFinite(toleranceM)) throw new RangeError('tolerance must be a finite number ≥ 0');
  const n = ring.length;
  const o = ring[0]!;
  const P = ring.map(([x, y]) => [x - o[0], y - o[1]] as const);
  const ccw = signedArea2(P) > 0;
  const label = bound === 1 ? `expanded bound (+${toleranceM} m)` : `contracted bound (−${toleranceM} m)`;
  const accuracy = opts.exact ? 0 : BOUND_ACCURACY_M;
  const offset = toleranceM === 0 ? 0 : toleranceM + accuracy;

  let local: [number, number][][];
  if (toleranceM === 0) local = [P.map(([x, y]) => [x, y] as [number, number])];
  else {
    // Clipper: offset a counter-clockwise path; positive delta grows it.
    const path: PathD = (ccw ? P : [...P].reverse()).map(([x, y]) => ({ x, y }));
    const out = inflatePathsD([path], bound * offset, JoinType.Round, EndType.Polygon, 2, PRECISION_DECIMALS, opts.exact ? 1e-4 : BOUND_ACCURACY_M);
    const split = simplePieces(out.map((p) => p.map((q) => [q.x, q.y] as XY)), `The ${label}`);
    if (!split.ok) return { ok: false, error: { ...split.error, message: `At the ${label}: ${split.error.message}` } };
    // Clipper returns counter-clockwise outers; give the pieces the plot's winding. Arc steps
    // next to a tangent point can be closer than the plot simplicity tolerance (1 mm): drop such
    // a vertex (the boundary moves < 1 mm), so a bound ring passes the same test as a plot.
    local = split.pieces
      .map((r) => {
        const q = tidyRing(r.map(([x, y]) => [x, y] as [number, number]));
        return signedArea2(q) > 0 === ccw ? q : q.reverse();
      })
      .filter((q) => q.length >= 3);
  }
  const area_m2 = local.reduce((s, r) => s + Math.abs(signedArea2(r)) / 2, 0);
  if (!local.length || area_m2 < MIN_AREA_M2)
    return { ok: false, error: { code: 'OFFSET_COLLAPSED', message: `At the ${label}: ${local.length ? `under ${MIN_AREA_M2} m² of` : 'no point of'} the plot is ${toleranceM} m inside its boundary, so the contracted plot is empty. The plot is not reshaped; cases at this bound are Unknown.` } };

  // Edge tracing.
  const E = P.map((a, i) => {
    const b = P[(i + 1) % n]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L] as const;
    // outward normal: right of travel for ccw, left for cw
    const out = ccw ? ([u[1], -u[0]] as const) : ([-u[1], u[0]] as const);
    return { a, L, u, off: [a[0] + out[0] * bound * offset, a[1] + out[1] * bound * offset] as const };
  });
  const plotEdges: PlotBoundGeometry['plotEdges'] = E.map(() => ({ parts: [], length_m: 0 }));
  const edgeSource = local.map((r, p) =>
    r.map((s, k) => {
      const t = r[(k + 1) % r.length]!;
      let best: number | null = null, bestLen = 0;
      for (let i = 0; i < n; i++) {
        const e = E[i]!;
        // signed distance of both ends from edge i's offset line
        const ds = (q: readonly number[]) => (q[0]! - e.off[0]) * -e.u[1] + (q[1]! - e.off[1]) * e.u[0];
        if (Math.abs(ds(s)) > EDGE_TRACE_TOL_M || Math.abs(ds(t)) > EDGE_TRACE_TOL_M) continue;
        const ts = (s[0] - e.off[0]) * e.u[0] + (s[1] - e.off[1]) * e.u[1];
        const tt = (t[0] - e.off[0]) * e.u[0] + (t[1] - e.off[1]) * e.u[1];
        if (tt <= ts) continue; // runs the other way: not this edge
        const overlap = Math.min(tt, e.L) - Math.max(ts, 0);
        if (overlap <= EDGE_TRACE_TOL_M) continue;
        plotEdges[i]!.parts.push({ piece: p, edge: k });
        plotEdges[i]!.length_m += overlap;
        if (overlap > bestLen) { bestLen = overlap; best = i; }
      }
      return best;
    }),
  );
  const pieces = local.map((r) => r.map(([x, y]) => [x + o[0], y + o[1]] as XY));
  return { ok: true, bound, distance_m: toleranceM, offset_m: offset, accuracy_m: accuracy, join: 'round', pieces, area_m2, edgeSource, plotEdges };
}

function tidyRing(r: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const v of r) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(v[0] - prev[0], v[1] - prev[1]) < TOUCH_TOLERANCE_M) continue;
    out.push(v);
  }
  while (out.length > 3 && Math.hypot(out[0]![0] - out[out.length - 1]![0], out[0]![1] - out[out.length - 1]![1]) < TOUCH_TOLERANCE_M) out.pop();
  return out;
}
