/**
 * Selected concept design -> GeoJSON for the map.
 *
 *  - plates:    fill-extrusion from finished floor to floor + floor-to-floor (datum siteGrade).
 *               Neutral colour: massing is a design, not a compliance result.
 *  - basements: MapLibre cannot extrude below 0 m, so each basement footprint is a dashed outline
 *               at grade with a label giving levels and finished-floor depth ("not drawn below
 *               ground"). The section/cutaway view is gm-ui's (src/ui).
 *  - fireRoute: outline at grade, so a basement under the fire route is visible in plan.
 * Polygons are in the site frame (EPSG:32647-local); converted with geometry's fromUtm, never repaired.
 * A height on another datum is not converted here: that plate is skipped and counted.
 */
import type { DesignInput, LocalFrame, Polygon } from '../contracts/engine';
import { toLngLat } from './envelopeLayer';

export const MASSING_COLOUR = '#7d8aa3';

export interface DesignFeatureProps {
  kind: 'plate' | 'basement' | 'basement-label' | 'fire-route';
  id: string;
  base: number;
  top: number;
  label: string;
}

type Feature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.Point, DesignFeatureProps>;

const ring = (p: Polygon) => p.outer.map(([x, y]) => [x, y] as [number, number]);

function centroid(p: Polygon): [number, number] {
  const r = p.outer;
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[i]!, [x1, y1] = r[(i + 1) % r.length]!;
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  return a === 0 ? r[0]! as [number, number] : [cx / (3 * a), cy / (3 * a)];
}

const fmt = (m: number) => `${m < 0 ? '−' : ''}${Math.abs(m).toFixed(1)} m`;

/** Text for the basement label and the status box. Null when the design has no basement. */
export function basementSummary(d: DesignInput): string | null {
  if (d.basements.length === 0) return null;
  const levels = d.basements.map((b) => b.level).sort((a, b) => b - a);
  const deepest = d.basements.reduce((m, b) => (b.floor.value_m < m.floor.value_m ? b : m));
  const name = levels.length === 1 ? `B${-levels[0]!}` : `B${-levels[0]!}–B${-levels[levels.length - 1]!}`;
  const datum = deepest.floor.datum === 'siteGrade' ? 'below site grade' : `datum ${deepest.floor.datum}`;
  return `Basement ${name}: deepest finished floor ${fmt(deepest.floor.value_m)} ${datum} (not drawn below ground)`;
}

export function designToGeoJSON(d: DesignInput | null, frame: LocalFrame | null): { fc: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.Point, DesignFeatureProps>; skippedPlates: number } {
  const features: Feature[] = [];
  let skippedPlates = 0;
  if (!d || !frame) return { fc: { type: 'FeatureCollection', features }, skippedPlates };
  const poly = (p: Polygon, props: DesignFeatureProps): Feature => ({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [toLngLat(frame, ring(p))] } });
  for (const p of d.plates) {
    if (p.bottom.datum !== 'siteGrade') { skippedPlates++; continue; }
    features.push(poly(p.polygon, { kind: 'plate', id: p.id, base: Math.max(0, p.bottom.value_m), top: Math.max(0, p.bottom.value_m + p.floorToFloor_m), label: `L${p.level} ${p.use}` }));
  }
  for (const b of d.basements) {
    features.push(poly(b.polygon, { kind: 'basement', id: b.id, base: 0, top: 0, label: `B${-b.level}` }));
  }
  const summary = basementSummary(d);
  if (summary) {
    const widest = d.basements.reduce((m, b) => (b.polygon.outer.length >= m.polygon.outer.length ? b : m));
    const [ll] = toLngLat(frame, [centroid(widest.polygon)]);
    features.push({ type: 'Feature', properties: { kind: 'basement-label', id: 'basement-label', base: 0, top: 0, label: summary }, geometry: { type: 'Point', coordinates: ll! } });
  }
  for (const [i, fr] of (d.fireRoute ?? []).entries()) {
    features.push(poly(fr, { kind: 'fire-route', id: `fire-route-${i}`, base: 0, top: 0, label: 'Fire route' }));
  }
  return { fc: { type: 'FeatureCollection', features }, skippedPlates };
}
