/**
 * Zone check at the EXPANDED plot bound.
 *
 * "Whole plot inside Y.10" must hold for every plot the boundary tolerance allows, so it is tested
 * with the dilated ring (every point within d of the drawn plot, geometry's plotBounds), not the
 * drawn one. The expanded bound can be several simple pieces (a courtyard is cut into tiling
 * pieces); the plot counts as inside only if every piece is inside a Y.10 polygon.
 *
 * If d is not an absolute length in metres, or the bound cannot be built, the drawn ring is tested
 * and the result can never claim "whole plot inside": wholePlotInZone is at most null (not proven).
 */
import type { LocalFrame, Tolerance } from '../contracts/engine';
import { difference, fromUtm, frameFor, netArea, plotBounds, toUtm } from '../engine/geom';
import { checkZone, fetchY10Polygons, Y10_CODE, type ZoneCheck } from './bmaClient';
import type { LngLatPair } from './plotInput';

export interface ExpandedRings {
  /** Rings to test, lng/lat. */
  rings: LngLatPair[][];
  /** Distance the rings are expanded by, m; 0 = the drawn ring itself. */
  d_m: number;
  /** Why the drawn ring is used instead of an expanded one, if it is. */
  fallbackReason?: string;
}

/** outer: plot ring in the frame's local metres (origin = first vertex, as toPlotUpdate builds it). */
export function expandedRings(outer: [number, number][], frame: LocalFrame, tolerance: Tolerance, drawn: LngLatPair[]): ExpandedRings {
  if (tolerance.kind !== 'absolute' || tolerance.unit !== 'm')
    return { rings: [drawn], d_m: 0, fallbackReason: 'boundary tolerance is not an absolute length in metres' };
  const d = tolerance.value;
  if (!(d > 0)) return { rings: [drawn], d_m: 0 };
  const res = plotBounds(outer, d, 1);
  if (!res.ok) return { rings: [drawn], d_m: 0, fallbackReason: `expanded bound could not be built: ${res.error.message}` };
  const [ox, oy] = frame.originUtm;
  // plotBounds returns coordinates relative to its first input vertex; the frame origin is that vertex.
  const o = outer[0]!;
  const rings = res.pieces.map((piece) => piece.map(([x, y]) => [...fromUtm([ox + (x + o[0]), oy + (y + o[1])])] as LngLatPair));
  return { rings, d_m: d };
}

/** Uncovered area tolerated when proving coverage by BMA polygons: slivers between published polygons, m². */
export const COVER_TOL_M2 = 0.5;

/**
 * Is the expanded ring covered by the union of Y.10 polygons (all subzones)? A plot spanning subzones is
 * inside Y.10 if no part of it lies outside the Y.10 polygons, provided the subzones publish the same
 * FAR and OSR. Returns the uncovered area and the subzones used.
 */
export async function y10Coverage(rings: LngLatPair[][], signal?: AbortSignal): Promise<{ uncovered_m2: number; subzones: string[]; sameParameters: boolean }> {
  const polys = (await Promise.all(rings.map((r) => fetchY10Polygons(r, signal)))).flat();
  const unique = new Map(polys.map((p) => [p.subzone + JSON.stringify(p.rings[0]?.[0] ?? null), p]));
  const used = [...unique.values()];
  let uncovered = 0;
  for (const ring of rings) {
    const local = ring.map((p) => toUtm(p) as [number, number]);
    const f = frameFor(local);
    const clip = used.flatMap((p) => p.rings.map((r) => r.map((q) => toUtm(q) as [number, number])));
    uncovered += netArea(difference([local], clip, f));
  }
  const key = (p: { far: number | null; osr: number | null }) => `${p.far}/${p.osr}`;
  return { uncovered_m2: uncovered, subzones: [...new Set(used.map((p) => p.subzone))], sameParameters: used.length > 0 && used.every((p) => key(p) === key(used[0]!)) && used[0]!.far !== null && used[0]!.osr !== null };
}

/** Worst case over pieces: split beats not-proven beats whole; zones touched are the union. */
export function combineZoneChecks(checks: ZoneCheck[]): ZoneCheck {
  const rank = (c: ZoneCheck) => (c.code === null ? 0 : c.wholePlotInZone === false ? 1 : c.wholePlotInZone === null ? 2 : 3);
  const worst = checks.reduce((a, b) => (rank(b) < rank(a) ? b : a));
  return { ...worst, touched: [...new Set(checks.flatMap((c) => c.touched))] };
}

export async function checkZoneAtBound(
  outer: [number, number][], frame: LocalFrame, tolerance: Tolerance, drawn: LngLatPair[], signal?: AbortSignal,
): Promise<ZoneCheck> {
  const ex = expandedRings(outer, frame, tolerance, drawn);
  const checks = await Promise.all(ex.rings.map((r) => checkZone(r, signal)));
  let check = combineZoneChecks(checks);
  let coverage = '';
  const onlyY10 = check.code === 'Y.10' && check.touched.length > 0 && check.touched.every((z) => z.startsWith(Y10_CODE));
  if (ex.d_m > 0 && onlyY10 && check.wholePlotInZone !== true && check.wholePlotInZone !== false) {
    // The bound meets only Y.10 polygons but lies in no single one: prove coverage by their union.
    const cov = await y10Coverage(ex.rings, signal);
    if (cov.uncovered_m2 <= COVER_TOL_M2 && cov.sameParameters) {
      check = { ...check, wholePlotInZone: true, subzone: cov.subzones.join(' + '), provenance: { ...check.provenance, note: 'Expanded plot bound inside Y.10 (proven by coverage, not by a single polygon).' } };
      coverage = ` Covered by the union of Y.10 polygons ${cov.subzones.join(', ')} (same FAR/OSR in all; ${cov.uncovered_m2.toFixed(2)} m² uncovered, tolerance ${COVER_TOL_M2} m²).`;
    } else {
      coverage = cov.uncovered_m2 > COVER_TOL_M2
        ? ` Coverage not proven: ${cov.uncovered_m2.toFixed(1)} m² of the expanded bound lies outside the Y.10 polygons.`
        : ` Coverage not proven: the subzones ${cov.subzones.join(', ')} do not all publish the same FAR/OSR.`;
    }
  }
  const note = ex.d_m > 0
    ? `Tested at the expanded plot bound (+${ex.d_m} m, ${ex.rings.length} piece${ex.rings.length === 1 ? '' : 's'}): inside only if every plot within the boundary tolerance is inside.`
    : `Tested on the drawn ring only: ${ex.fallbackReason ?? 'no boundary tolerance in metres'}; not proven for the tolerance range.`;
  // Without an expanded bound the result may say outside/split, but never "whole plot inside".
  const wholePlotInZone = ex.d_m > 0 || check.wholePlotInZone !== true ? check.wholePlotInZone : null;
  return { ...check, wholePlotInZone, provenance: { ...check.provenance, note: `${check.provenance.note ?? ''} ${note}${coverage}`.trim() } };
}
