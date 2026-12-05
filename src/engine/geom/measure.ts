/**
 * Measurements of a validated plot. Pure numbers in metres / m²; no legal meaning.
 * Which of these is a legal "plot area" is decided by rules (GEOMETRY-DECISIONS.md, G-2).
 */
import { fromUtm, gridScaleFactor, type XY } from './projection';
import { signedArea2, type ValidPlot } from './validate';

export interface PlotEdge {
  /** 0-based; edge i runs from vertex i to vertex i+1 (wrapping), in the order the plot was drawn. */
  index: number;
  from: XY;
  to: XY;
  /** Grid length in EPSG:32647 metres. */
  lengthM: number;
  /** Grid bearing, degrees clockwise from grid north, 0–360. */
  bearingDeg: number;
}

export interface PlotMeasures {
  /** Planimetric area on the EPSG:32647 grid (what Shapely/pyproj compute). */
  gridAreaM2: number;
  /** Grid area divided by k² at the centroid: approximates true ellipsoidal area. */
  ellipsoidalAreaM2: number;
  /** Point scale factor at the centroid. */
  scaleFactorAtCentroid: number;
  perimeterM: number;
  centroidUtm: XY;
  edges: PlotEdge[];
}

/** Local coordinates relative to the first vertex keep shoelace sums well-conditioned. */
function local(ring: readonly XY[]): { o: XY; P: [number, number][] } {
  const o = ring[0]!;
  return { o, P: ring.map(([x, y]) => [x - o[0], y - o[1]]) };
}

export function gridArea(ring: readonly XY[]): number {
  return Math.abs(signedArea2(local(ring).P)) / 2;
}

export function centroid(ring: readonly XY[]): XY {
  const { o, P } = local(ring);
  let cx = 0, cy = 0, a2 = 0;
  for (let i = 0; i < P.length; i++) {
    const [x0, y0] = P[i]!, [x1, y1] = P[(i + 1) % P.length]!;
    const c = x0 * y1 - x1 * y0;
    a2 += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  return [o[0] + cx / (3 * a2), o[1] + cy / (3 * a2)];
}

export function measurePlot(plot: ValidPlot): PlotMeasures {
  const ring = plot.ringUtm;
  const nv = ring.length;
  const edges: PlotEdge[] = [];
  let perimeterM = 0;
  for (let i = 0; i < nv; i++) {
    const from = ring[i]!, to = ring[(i + 1) % nv]!;
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const lengthM = Math.hypot(dx, dy);
    perimeterM += lengthM;
    edges.push({ index: i, from, to, lengthM, bearingDeg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 });
  }
  const gridAreaM2 = gridArea(ring);
  const centroidUtm = centroid(ring);
  const k = gridScaleFactor(fromUtm(centroidUtm));
  return { gridAreaM2, ellipsoidalAreaM2: gridAreaM2 / (k * k), scaleFactorAtCentroid: k, perimeterM, centroidUtm, edges };
}
