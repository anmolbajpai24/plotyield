/**
 * Plot tolerance bounds (contract v1, "Plot bounds"): move every edge LINE outward (+1, the
 * expanded bound) or inward (-1, the contracted bound) by the boundary tolerance, and rebuild
 * each corner as the intersection of its two neighbouring edge lines.
 *
 *   - The vertex count and order are kept, so edge i of the result is still edge i of the plot
 *     and RoadFrontage.plotEdgeIndices stays valid at every bound.
 *   - If that is impossible (an edge flips or shrinks to nothing, or the ring crosses or
 *     touches itself, i.e. the plot would split or vanish) the result is OFFSET_COLLAPSED.
 *     Nothing is dropped, merged or simplified to rescue it; rules marks that case Unknown.
 *   - At a corner with interior angle α the corner moves d / sin(α/2): sharp corners move far.
 *     That is what "offset each edge line" means, so it is not capped. (Unlike buffer, there
 *     is no mitre limit.)
 *
 * Pure plane geometry in metres, either winding. No regulatory meaning.
 */
import type { XY } from './projection';
import { MIN_AREA_M2, TOUCH_TOLERANCE_M, ringProblems, signedArea2, type GeomError } from './validate';

export type PlotBound = 1 | -1;

export type OffsetResult = { ok: true; ring: XY[] } | { ok: false; error: GeomError };

export function offsetPlotEdges(ring: readonly XY[], toleranceM: number, bound: PlotBound): OffsetResult {
  if (!(toleranceM >= 0) || !Number.isFinite(toleranceM)) throw new RangeError('tolerance must be a finite number ≥ 0');
  const nv = ring.length;
  if (toleranceM === 0) return { ok: true, ring: ring.map((p) => [p[0], p[1]] as XY) };

  const o = ring[0]!;
  const P = ring.map(([x, y]) => [x - o[0], y - o[1]] as const);
  const orient = Math.sign(signedArea2(P)); // +1 ccw, -1 cw
  const delta = bound * toleranceM;
  const label = bound === 1 ? `expanded bound (+${toleranceM} m)` : `contracted bound (−${toleranceM} m)`;
  const collapsed = (message: string, extra: Partial<GeomError> = {}): OffsetResult => ({
    ok: false,
    error: { code: 'OFFSET_COLLAPSED', message: `At the ${label}: ${message} The plot is not reshaped; cases at this bound are Unknown.`, ...extra },
  });

  // Unit direction and outward normal of each edge.
  const u: [number, number][] = [];
  const nrm: [number, number][] = [];
  for (let i = 0; i < nv; i++) {
    const a = P[i]!, b = P[(i + 1) % nv]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    u.push([ux, uy]);
    nrm.push([orient * uy, -orient * ux]); // right of travel for ccw, left for cw
  }

  // New corner i = intersection of shifted edge lines i-1 and i.
  const Q: [number, number][] = [];
  for (let i = 0; i < nv; i++) {
    const h = (i - 1 + nv) % nv;
    const v = P[i]!;
    const a: [number, number] = [v[0] + nrm[h]![0] * delta, v[1] + nrm[h]![1] * delta]; // on line h
    const b: [number, number] = [v[0] + nrm[i]![0] * delta, v[1] + nrm[i]![1] * delta]; // on line i
    const den = u[h]![0] * u[i]![1] - u[h]![1] * u[i]![0];
    if (Math.abs(den) < 1e-12) {
      // Exactly collinear corner: both lines coincide after shifting.
      if (u[h]![0] * u[i]![0] + u[h]![1] * u[i]![1] < 0) return collapsed(`corner ${i + 1} reverses direction.`, { vertices: [i] });
      Q.push(b);
      continue;
    }
    const t = ((b[0] - a[0]) * u[i]![1] - (b[1] - a[1]) * u[i]![0]) / den;
    Q.push([a[0] + t * u[h]![0], a[1] + t * u[h]![1]]);
  }

  // Every edge must keep its direction and a real length: otherwise it has flipped or vanished.
  for (let i = 0; i < nv; i++) {
    const a = Q[i]!, b = Q[(i + 1) % nv]!;
    const ex = b[0] - a[0], ey = b[1] - a[1];
    const len = Math.hypot(ex, ey);
    if (len <= TOUCH_TOLERANCE_M || ex * u[i]![0] + ey * u[i]![1] <= 0)
      return collapsed(`edge ${i + 1} shrinks to nothing or turns inside out (the boundary would lose a side).`, { edges: [i] });
  }

  const problems = ringProblems(Q);
  if (problems.length) {
    const first = problems[0]!;
    return collapsed(`the moved boundary is no longer simple (${first.code}: ${first.message}) — the plot would split or pinch.`, {
      edges: first.edges,
      vertices: first.vertices,
    });
  }

  const area2 = signedArea2(Q);
  if (Math.sign(area2) !== orient || Math.abs(area2) / 2 < MIN_AREA_M2) return collapsed('the plot vanishes.');

  return { ok: true, ring: Q.map(([x, y]) => [x + o[0], y + o[1]] as XY) };
}
