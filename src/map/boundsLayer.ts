/**
 * Plot tolerance bounds for the map: the contracted (−d, erosion) and expanded (+d, dilation) rings as
 * thin dashed lines inside and outside the drawn plot, plus the text that explains them.
 *
 * Uses geometry's plotBounds (contract v4 meaning of the bounds), so the lines are exactly the sets the
 * rules are evaluated on. Display only; the drawn plot is never changed. Edge numbers in text are
 * 1-based (data indices stay 0-based).
 */
import type { LocalFrame, Tolerance, Vec2 } from '../contracts/engine';
import { fromUtm, plotBounds } from '../engine/geom';

export const CONTRACTED_COLOUR = '#1f6fb2';
export const EXPANDED_COLOUR = '#c26a00';

export interface BoundsFeatureProps { bound: 'contracted' | 'expanded'; colour: string }

export interface BoundsSummary {
  /** Tolerance in metres; null when the tolerance is not an absolute length (no lines are drawn). */
  d_m: number | null;
  /** One-line legend: what the dashed lines mean. */
  legend: string;
  /** Short warning, shown even when the status box is collapsed (the contracted bound is empty). */
  warning: string | null;
  /** Detail lines for the expanded status box. */
  details: string[];
}

const fmtD = (d: number) => `${Number.isInteger(d) ? d : d.toFixed(1)} m`;

export function boundsToGeoJSON(
  outer: readonly Vec2[] | null, frame: LocalFrame | null, tolerance: Tolerance | null,
): { fc: GeoJSON.FeatureCollection<GeoJSON.LineString, BoundsFeatureProps>; summary: BoundsSummary | null } {
  const empty = { type: 'FeatureCollection' as const, features: [] as GeoJSON.Feature<GeoJSON.LineString, BoundsFeatureProps>[] };
  if (!outer || outer.length < 3 || !frame || !tolerance) return { fc: empty, summary: null };
  if (tolerance.kind !== 'absolute' || tolerance.unit !== 'm') {
    return { fc: empty, summary: { d_m: null, warning: null, details: [], legend: 'Boundary tolerance is not an absolute length in metres: the ±d bounds are not drawn.' } };
  }
  const d = tolerance.value;
  if (!(d > 0)) return { fc: empty, summary: { d_m: 0, warning: null, details: [], legend: 'Boundary tolerance 0 m: no tolerance bounds.' } };

  const [ox, oy] = frame.originUtm;
  const o = outer[0]!;
  const edgeLen = (i: number) => Math.hypot(outer[(i + 1) % outer.length]![0] - outer[i]![0], outer[(i + 1) % outer.length]![1] - outer[i]![1]);
  const features: GeoJSON.Feature<GeoJSON.LineString, BoundsFeatureProps>[] = [];
  const details: string[] = [];
  let warning: string | null = null;

  for (const [bound, sign, colour, label] of [['contracted', -1, CONTRACTED_COLOUR, `−${fmtD(d)}`], ['expanded', 1, EXPANDED_COLOUR, `+${fmtD(d)}`]] as const) {
    const res = plotBounds(outer as [number, number][], d, sign);
    if (!res.ok) {
      if (bound === 'contracted') warning = `Plot is empty at the ${label} tolerance bound: results at that bound are Unknown.`;
      details.push(`${bound === 'contracted' ? 'Contracted' : 'Expanded'} bound (${label}) could not be built: ${res.error.message}`);
      continue;
    }
    for (const piece of res.pieces) {
      const ring = piece.map(([x, y]) => [...fromUtm([ox + x + o[0], oy + y + o[1]])] as [number, number]);
      features.push({ type: 'Feature', properties: { bound, colour }, geometry: { type: 'LineString', coordinates: [...ring, ring[0]!] } });
    }
    const gone = res.plotEdges.map((e, i) => (e.parts.length === 0 ? i : -1)).filter((i) => i >= 0);
    if (gone.length)
      details.push(
        `Edge${gone.length > 1 ? 's' : ''} ${gone.map((i) => `${i + 1} (${edgeLen(i).toFixed(1)} m)`).join(', ')} ha${gone.length > 1 ? 've' : 's'} no counterpart at ${label}: ` +
          'a short edge disappears at the bound (the user\'s plot is not reshaped); road checks on it are Unknown at that bound.',
      );
    if (res.pieces.length > 1) details.push(`The ${bound} bound (${label}) is ${res.pieces.length} separate pieces.`);
  }
  return {
    fc: { type: 'FeatureCollection', features },
    summary: {
      d_m: d,
      warning,
      details,
      legend: `Boundary tolerance ±${fmtD(d)}: results must hold for any plot between the dashed lines (blue = inside −${fmtD(d)}, orange = outside +${fmtD(d)}).`,
    },
  };
}
