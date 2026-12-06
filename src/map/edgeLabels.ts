/**
 * Plot edge labels: each edge's 1-based number (and length) at its midpoint, nudged outward, so users can
 * match edges to the road editor's "Faces plot edges" boxes and to rule reasons ("edge 6 has no
 * counterpart at −3 m"). Data indices stay 0-based; only the text is 1-based.
 *
 * Two feature kinds share one source: a label Point per edge (symbol layer, hidden when zoomed out) and the
 * edge's LineString (a wide, nearly invisible hit area for the hover popup).
 */
import type { LocalFrame, Vec2 } from '../contracts/engine';
import { fromUtm } from '../engine/geom';

/** How far outside the edge the number sits, m. */
export const LABEL_OFFSET_M = 2.5;

export interface EdgeFeatureProps {
  kind: 'label' | 'edge';
  /** 0-based data index. */
  edge: number;
  /** 1-based number, as shown to people. */
  label: string;
  length_m: number;
}

export function edgeFeatures(outer: readonly Vec2[] | null, frame: LocalFrame | null): GeoJSON.FeatureCollection<GeoJSON.Point | GeoJSON.LineString, EdgeFeatureProps> {
  const features: GeoJSON.Feature<GeoJSON.Point | GeoJSON.LineString, EdgeFeatureProps>[] = [];
  if (!outer || outer.length < 3 || !frame) return { type: 'FeatureCollection', features };
  const [ox, oy] = frame.originUtm;
  const ll = (p: readonly [number, number]): [number, number] => [...fromUtm([ox + p[0], oy + p[1]])] as [number, number];
  const area2 = outer.reduce((s, p, i) => s + p[0] * outer[(i + 1) % outer.length]![1] - outer[(i + 1) % outer.length]![0] * p[1], 0);
  const ccw = area2 > 0;
  outer.forEach((a, i) => {
    const b = outer[(i + 1) % outer.length]!;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len === 0) return;
    // Outward normal: right of travel for a counter-clockwise ring, left for clockwise.
    const nx = (ccw ? dy : -dy) / len, ny = (ccw ? -dx : dx) / len;
    const mid: [number, number] = [(a[0] + b[0]) / 2 + nx * LABEL_OFFSET_M, (a[1] + b[1]) / 2 + ny * LABEL_OFFSET_M];
    const props = { edge: i, label: String(i + 1), length_m: Math.round(len * 10) / 10 };
    features.push({ type: 'Feature', properties: { kind: 'label', ...props }, geometry: { type: 'Point', coordinates: ll(mid) } });
    features.push({ type: 'Feature', properties: { kind: 'edge', ...props }, geometry: { type: 'LineString', coordinates: [ll([a[0], a[1]]), ll([b[0], b[1]])] } });
  });
  return { type: 'FeatureCollection', features };
}

export const edgeHoverText = (p: Pick<EdgeFeatureProps, 'label' | 'length_m'>) => `Edge ${p.label} · ${p.length_m.toFixed(1)} m`;
