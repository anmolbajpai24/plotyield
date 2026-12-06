/**
 * Site overlays (contract SiteInput.overlays) from live, read-only BMA queries.
 *
 *  specialControlArea   BMA building-control bylaw areas intersecting the plot.
 *                       present  -> the bylaws, by code and area (no maxHeight: these are not
 *                                   encoded as height limits; rules decides applicability).
 *                       no hit   -> "unknown", not "absent": the layer holds BMA bylaws only;
 *                                   ministerial-regulation zones (military, airport) are not in it.
 *  transitStationDistance  nearest BMA rail-station point to the plot boundary (0 if inside).
 *                       The point marks the station, not an entrance: tolerance ±80 m (about half
 *                       a platform), basis capture-method. None within the search -> "absent"
 *                       with the search radius stated.
 *  aviationHeightLimit  always "unknown": the air navigation safety zones (Air Navigation Act
 *                       s.58/59) are designated by Gazette notices with no open map or API. The
 *                       provenance note carries the distances to both airports as evidence.
 */
import type { InputProvenance, SiteInput } from '../contracts/engine';
import { toLocalGrid } from '../engine/geom';
import { bmaQuery, BMA_LAYERS } from './bmaClient';
import { BMA_BYLAW_USE_RESTRICTIONS } from '../engine/rules/overlayEffects';
import type { LngLatPair } from './plotInput';

export type Overlays = SiteInput['overlays'];
type XY = [number, number];

/**
 * Corrections to the Gazette reference BMA publishes in BD_DETAIL, from the rules owner's cross-check of the
 * Gazette itself. The BMA value is still quoted (attributed to the BMA layer); the correction follows it.
 */
const GAZETTE_CORRECTIONS: Record<string, string> = {
  '7.1': ' [corrected by Gazette cross-check: the 2548 retail/wholesale bylaw is in special part 36 ง, not 31 ง]',
};

export const STATION_SEARCH_M = 3000;
export const STATION_POINT_TOL_M = 80;
const LICENCE = 'licence not stated by BMA (risk R-1); attribution: สำนักผังเมืองกรุงเทพมหานคร';

interface EsriPointFeatures { features: { attributes: Record<string, unknown>; geometry?: { x: number; y: number } }[] }
interface EsriAttrFeatures { features: { attributes: Record<string, unknown> }[] }

function segDist(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function inside([x, y]: XY, r: XY[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Metres from the plot boundary (0 inside), in the plot's local grid. */
export function distanceToPlot(ring: LngLatPair[], p: LngLatPair): number {
  const o = ring[0]!;
  const r = ring.map((q) => toLocalGrid(q, o) as XY);
  const q = toLocalGrid(p, o) as XY;
  if (inside(q, r)) return 0;
  return Math.min(...r.map((a, i) => segDist(q, a, r[(i + 1) % r.length]!)));
}

const bboxEnvelope = (ring: LngLatPair[], padM: number) => {
  const lat = ring[0]![1];
  const dLat = padM / 110574, dLon = padM / (111320 * Math.cos((lat * Math.PI) / 180));
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return `${Math.min(...xs) - dLon},${Math.min(...ys) - dLat},${Math.max(...xs) + dLon},${Math.max(...ys) + dLat}`;
};

export const UNKNOWN_OVERLAYS = (note: string): Overlays => ({
  aviationHeightLimit: { state: 'unknown', provenance: { source: 'derived', note } },
  specialControlArea: { state: 'unknown', provenance: { source: 'derived', note } },
  transitStationDistance: { state: 'unknown', provenance: { source: 'derived', note } },
});

export async function fetchOverlays(ring: LngLatPair[], signal?: AbortSignal): Promise<Overlays> {
  const capturedAt = new Date().toISOString();
  const closed = [...ring, ring[0]!];
  const polygon = JSON.stringify({ rings: [closed], spatialReference: { wkid: 4326 } });
  const [control, stations, airports] = await Promise.all([
    bmaQuery<EsriAttrFeatures>('buildingControl', {
      geometry: polygon, geometryType: 'esriGeometryPolygon', inSR: 4326, spatialRel: 'esriSpatialRelIntersects',
      where: '1=1', outFields: 'BD_CODE,BD_SHORTNAME,BD_SITE,BD_DETAIL,BD_URL1,UPDATE_YEAR', returnGeometry: false,
    }, signal),
    bmaQuery<EsriPointFeatures>('railStations', {
      geometry: bboxEnvelope(ring, STATION_SEARCH_M), geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326,
      spatialRel: 'esriSpatialRelIntersects', where: '1=1', outFields: 'OBJECTID,MS_NAME,MS_ROUTE,UPDATE_YEAR', returnGeometry: true,
    }, signal),
    bmaQuery<EsriPointFeatures>('airports', { where: '1=1', outFields: 'OBJECTID,NAME', outSR: 4326, returnGeometry: true }, signal),
  ]);

  /* ---- special control area */
  const hits = control.features.map((f) => f.attributes);
  const controlProv = (note: string): InputProvenance => ({
    source: 'bma-gis', ref: `${BMA_LAYERS.buildingControl} (spatialRel Intersects)`, licence: LICENCE, capturedAt, note,
  });
  const coverage = 'Layer holds BMA building-control bylaws only (147 areas, survey year B.E. 2564); ministerial-regulation zones (airport, military) are not in it.';
  const areas = hits.map((a) => {
    const effect = BMA_BYLAW_USE_RESTRICTIONS[String(a.BD_CODE)];
    return {
      id: `BMA-${String(a.BD_CODE)}`,
      name: `${String(a.BD_SHORTNAME ?? '').trim()}${a.BD_SITE ? ` (${String(a.BD_SITE)})` : ''}`,
      ...(effect ? { restrictsUse: effect.restrictsUse } : {}),
    };
  });
  const specialControlArea: Overlays['specialControlArea'] = hits.length
    ? {
        state: 'present',
        value: {
          // v3 `areas` (stable id "BMA-<code>", no maxHeight/restrictsUse: the clauses are not read). `name` keeps
          // the same areas joined with " ; " for v2 consumers.
          name: areas.map((x) => `${x.id} ${x.name}`).join(' ; '),
          areas,
        },
        provenance: controlProv(
          `${hits.map((a) => `${String(a.BD_CODE)}: Royal Gazette per BMA layer ${String(a.BD_DETAIL ?? '?')}${GAZETTE_CORRECTIONS[String(a.BD_CODE)] ?? ''}${a.BD_URL1 ? ` ${String(a.BD_URL1).trim()}` : ''}`).join(' | ')}. ` +
            `${hits.map((a) => BMA_BYLAW_USE_RESTRICTIONS[String(a.BD_CODE)]?.citation).filter(Boolean).join(' ')} ` +
            `No height limit encoded from these bylaws. ${coverage}`,
        ),
      }
    : { state: 'unknown', provenance: controlProv(`No BMA building-control bylaw area intersects the plot. Not recorded as absent: ${coverage}`) };

  /* ---- transit station distance */
  const near = stations.features
    .filter((f) => f.geometry)
    .map((f) => ({ a: f.attributes, d: distanceToPlot(ring, [f.geometry!.x, f.geometry!.y]) }))
    .sort((x, y) => x.d - y.d);
  const st = near[0];
  const stationProv: InputProvenance = {
    source: 'bma-gis', ref: `${BMA_LAYERS.railStations}${st ? ` OBJECTID ${String(st.a.OBJECTID)}` : ''}`, licence: LICENCE, capturedAt,
    note: st
      ? `Nearest: ${String(st.a.MS_NAME)} (${String(st.a.MS_ROUTE ?? '').trim()}), from the plot boundary to the station point (station location, not an entrance); layer survey year B.E. ${String(st.a.UPDATE_YEAR ?? '?')}; lines opened since may be missing.`
      : `No rail station point within ${STATION_SEARCH_M} m of the plot.`,
  };
  const transitStationDistance: Overlays['transitStationDistance'] = st
    ? {
        state: 'present',
        value: {
          value: Math.round(st.d), unit: 'm',
          tolerance: { kind: 'absolute', value: STATION_POINT_TOL_M, unit: 'm', basis: 'capture-method', note: 'BMA station point vs platform/entrance extent (about half a platform length)' },
          provenance: stationProv,
        },
        provenance: stationProv,
      }
    : { state: 'absent', provenance: stationProv };

  /* ---- aviation: evidence only */
  const dists = airports.features
    .filter((f) => f.geometry)
    .map((f) => `${String(f.attributes.NAME)} ${(distanceToPlot(ring, [f.geometry!.x, f.geometry!.y]) / 1000).toFixed(1)} km`);
  const aviationHeightLimit: Overlays['aviationHeightLimit'] = {
    state: 'unknown',
    provenance: {
      source: 'derived', ref: `${BMA_LAYERS.airports} (airport location points)`, capturedAt,
      note:
        `Not checked against the legal instrument. Distance from the plot to the BMA airport points: ${dists.join('; ')}. ` +
        'Air navigation safety zones (Air Navigation Act B.E. 2497 s.58-59) are designated by Gazette notices; no open map or API was found. ' +
        'Confirm with the CAAT height check within the air navigation safety zone, or the Gazette notices for Suvarnabhumi and Don Mueang.',
    },
  };

  return { aviationHeightLimit, specialControlArea, transitStationDistance };
}
