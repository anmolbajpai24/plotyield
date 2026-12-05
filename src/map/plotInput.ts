/**
 * Pure conversion from a polygon drawn or loaded on the map (WGS84 lng/lat) to the store's
 * PlotUpdate. Validation is geometry's validatePlot: an invalid plot is reported, never repaired.
 */
import type { InputProvenance, LocalFrame, Polygon, Tolerance, Vec2 } from '../contracts/engine';
import { toLocalGrid, toUtm, validatePlot, type GeomError } from '../engine/geom';

export type LngLatPair = [number, number];

export interface PlotUpdate {
  plot: Polygon;
  frame: LocalFrame;
  tolerance: Tolerance;
  provenance: InputProvenance;
}

export type PlotConversion = { ok: true; update: PlotUpdate; ring: LngLatPair[] } | { ok: false; errors: GeomError[] };

/** A hand-drawn outline is traced over the OpenFreeMap (OSM) basemap. */
export const DRAWN_TOLERANCE: Tolerance = {
  kind: 'absolute',
  value: 3,
  unit: 'm',
  basis: 'capture-method',
  note: 'Hand-traced over the OSM basemap; OSM edges near the candidates sat 1.5–4.8 m from BMA kerb lines. Not surveyed.',
};

export function drawnProvenance(note?: string): InputProvenance {
  return { source: 'map-drawn', ref: 'Drawn on the OpenFreeMap / OSM basemap', capturedAt: new Date().toISOString(), note };
}

/** Accepts an open or closed ring. Closes it for validation exactly as GeoJSON requires, nothing else. */
export function toPlotUpdate(ring: LngLatPair[], tolerance: Tolerance, provenance: InputProvenance): PlotConversion {
  const open = ring.length > 1 && ring[0]![0] === ring[ring.length - 1]![0] && ring[0]![1] === ring[ring.length - 1]![1] ? ring.slice(0, -1) : ring;
  const closed = open.length > 0 ? [...open, open[0]!] : [];
  const v = validatePlot({ type: 'Polygon', coordinates: [closed] });
  if (!v.ok) return { ok: false, errors: v.errors };
  const origin = open[0]!;
  const originUtm = toUtm(origin);
  const frame: LocalFrame = {
    crs: 'EPSG:32647-local',
    origin: { lat: origin[1], lon: origin[0] },
    originUtm: [originUtm[0], originUtm[1]],
  };
  const outer: Vec2[] = open.map((p) => {
    const [x, y] = toLocalGrid(p, origin);
    return [x, y];
  });
  return { ok: true, ring: open, update: { plot: { outer }, frame, tolerance, provenance } };
}
