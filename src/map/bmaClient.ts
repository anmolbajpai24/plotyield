/**
 * The ONLY way the app talks to BMA ArcGIS services.
 *
 * Safeguard (director, DECISIONS "Data sources"): ROAD_BMA is a FeatureServer that advertises
 * Create/Update/Delete. This module can only build `<allowed layer>/query` requests:
 * no applyEdits/addFeatures/updateFeatures/deleteFeatures path exists, the layer must be on
 * the allowlist below, and credentials are never sent.
 */
import type { InputProvenance } from '../contracts/engine';

const BMA = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services';

export const BMA_LAYERS = {
  /** Land-use map of the Bangkok Comprehensive Plan B.E. 2556 (2013), in force. */
  landUse: `${BMA}/GI_Platform/BMAGI_Planing/MapServer/1`,
  /** BMA road register, Public Works Dept / district offices / other agencies. */
  roadsPWD: `${BMA}/ROAD/ROAD_BMA/FeatureServer/0`,
  roadsDistrict: `${BMA}/ROAD/ROAD_BMA/FeatureServer/1`,
  roadsOther: `${BMA}/ROAD/ROAD_BMA/FeatureServer/2`,
  /** BMA building-control bylaw areas (ข้อบัญญัติควบคุมการก่อสร้างอาคาร), 147 areas, updated B.E. 2564. */
  buildingControl: `${BMA}/GI_Platform/BMAGI_Planing/MapServer/2`,
  /** Rail transit stations (สถานีรถไฟฟ้า), BMA thematic layer, updated B.E. 2564. */
  railStations: `${BMA}/GI_Platform/BMAGI_Thematic/MapServer/36`,
  /** Airports (ท่าอากาศยาน), BMA thematic layer: location points only. */
  airports: `${BMA}/GI_Platform/BMAGI_Thematic/MapServer/43`,
} as const;

export type BmaLayer = keyof typeof BMA_LAYERS;

export const BMA_ZONING_ATTRIBUTION =
  'Zoning © สำนักผังเมืองกรุงเทพมหานคร (BMA City Planning Dept), Bangkok Comprehensive Plan B.E. 2556';

/** Thai-numeral zone code as stored by BMA for Y.10. */
export const Y10_CODE = 'ย.๑๐';

export async function bmaQuery<T = unknown>(
  layer: BmaLayer,
  params: Record<string, string | number | boolean>,
  signal?: AbortSignal,
): Promise<T> {
  const base = BMA_LAYERS[layer];
  if (!base) throw new Error(`BMA layer not allowed: ${String(layer)}`);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries({ f: 'json', ...params })) body.set(k, String(v));
  // POST form-encoded: a CORS "simple" request (no preflight), and long polygons fit.
  const res = await fetch(`${base}/query`, {
    method: 'POST',
    body,
    credentials: 'omit',
    mode: 'cors',
    signal,
  });
  if (!res.ok) throw new Error(`BMA ${layer} query failed: HTTP ${res.status}`);
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (json && typeof json === 'object' && 'error' in json && json.error)
    throw new Error(`BMA ${layer} query error: ${json.error.message ?? 'unknown'}`);
  return json;
}

/** All Y.10 polygons as GeoJSON (WGS84), for the map overlay. Queried live; not bundled. */
export function fetchY10Zones(signal?: AbortSignal) {
  return bmaQuery<GeoJSON.FeatureCollection>(
    'landUse',
    {
      where: `LUP_ZONE='${Y10_CODE}'`,
      outFields: 'LUP_ZONE,LUP_SUBZON,LUP_FAR,LUP_OSR,LUP_DEST,LAW_URL,TABLE_URL',
      returnGeometry: true,
      outSR: 4326,
      geometryPrecision: 7,
      f: 'geojson',
    },
    signal,
  );
}

export interface ZoneCheck {
  code: 'Y.10' | null;
  subzone?: string;
  wholePlotInZone: boolean | null;
  /** Every zone the plot touches, as BMA codes, for display. */
  touched: string[];
  /** Raw BMA attributes of the containing Y.10 polygon (FAR/OSR etc.), shown as source data, not rules. */
  raw?: Record<string, unknown>;
  provenance: InputProvenance;
}

interface EsriFeatures {
  features: { attributes: Record<string, unknown> }[];
}

/**
 * Is the whole plot inside one Y.10 polygon?
 *  - spatialRel Within (ArcGIS: the input geometry is completely enclosed by the layer feature)
 *    returns a Y.10 feature -> Y.10, whole plot inside.
 *  - otherwise list intersecting zones: only Y.10 subzones -> spans subzones, coverage not
 *    proven (null); some non-Y.10 zone -> split (false); no Y.10 -> outside Y.10.
 */
export async function checkZone(ringLngLat: [number, number][], signal?: AbortSignal): Promise<ZoneCheck> {
  const closed = [...ringLngLat, ringLngLat[0]!];
  const geometry = JSON.stringify({ rings: [closed], spatialReference: { wkid: 4326 } });
  const common = {
    geometry,
    geometryType: 'esriGeometryPolygon',
    inSR: 4326,
    returnGeometry: false,
    outFields: 'LUP_ZONE,LUP_SUBZON,LUP_FAR,LUP_OSR,LUP_DEST,LAW_URL',
  };
  const provenance: InputProvenance = {
    source: 'bma-gis',
    ref: `${BMA_LAYERS.landUse} (LUP_ZONE)`,
    licence: 'licence not stated by BMA (risk R-1); attribution: สำนักผังเมืองกรุงเทพมหานคร',
    capturedAt: new Date().toISOString(),
  };
  const [containing, touching] = await Promise.all([
    bmaQuery<EsriFeatures>('landUse', { ...common, spatialRel: 'esriSpatialRelWithin', where: `LUP_ZONE='${Y10_CODE}'` }, signal),
    bmaQuery<EsriFeatures>('landUse', { ...common, spatialRel: 'esriSpatialRelIntersects', where: '1=1' }, signal),
  ]);
  const touched = [...new Set(touching.features.map((f) => String(f.attributes.LUP_SUBZON ?? f.attributes.LUP_ZONE)))];
  const inside = containing.features[0]?.attributes;
  if (inside) {
    return {
      code: 'Y.10',
      subzone: String(inside.LUP_SUBZON),
      wholePlotInZone: true,
      touched,
      raw: inside,
      provenance: { ...provenance, note: `Whole plot inside ${String(inside.LUP_SUBZON)} (spatialRel Within)` },
    };
  }
  const y10 = touching.features.find((f) => f.attributes.LUP_ZONE === Y10_CODE)?.attributes;
  if (y10 && touching.features.every((f) => f.attributes.LUP_ZONE === Y10_CODE)) {
    return {
      code: 'Y.10',
      subzone: touched.join(' + '),
      wholePlotInZone: null,
      touched,
      raw: y10,
      provenance: { ...provenance, note: `Plot spans Y.10 subzones ${touched.join(', ')}; full coverage not proven` },
    };
  }
  if (y10) {
    return {
      code: 'Y.10',
      subzone: String(y10.LUP_SUBZON),
      wholePlotInZone: false,
      touched,
      raw: y10,
      provenance: { ...provenance, note: `Plot is split across zones: ${touched.join(', ')}` },
    };
  }
  return { code: null, wholePlotInZone: false, touched, provenance: { ...provenance, note: `Plot is in ${touched.join(', ') || 'no mapped zone'}` } };
}

interface EsriPolylines {
  features: { attributes: Record<string, unknown>; geometry?: { paths?: [number, number][][] } }[];
}

/** BMA ROAD_BMA segments (all three layers) within ~`padM` of the plot's bounding box. Read-only. */
export async function fetchRoadsNear(ringLngLat: [number, number][], padM = 40, signal?: AbortSignal) {
  const lons = ringLngLat.map((p) => p[0]);
  const lats = ringLngLat.map((p) => p[1]);
  const dLat = padM / 110574;
  const dLon = padM / (111320 * Math.cos((((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI) / 180));
  const envelope = [Math.min(...lons) - dLon, Math.min(...lats) - dLat, Math.max(...lons) + dLon, Math.max(...lats) + dLat].join(',');
  const layers = [['roadsPWD', 0], ['roadsDistrict', 1], ['roadsOther', 2]] as const;
  const results = await Promise.all(
    layers.map(([layer]) =>
      bmaQuery<EsriPolylines>(
        layer,
        {
          geometry: envelope,
          geometryType: 'esriGeometryEnvelope',
          inSR: 4326,
          outSR: 4326,
          spatialRel: 'esriSpatialRelIntersects',
          outFields: 'OBJECTID,ROAD_NAME,ROAD_WIDTH,SURFACE_WIDTH,ROAD_START,ROAD_END',
          returnGeometry: true,
        },
        signal,
      ),
    ),
  );
  return results.flatMap((r, i) =>
    r.features
      .filter((f) => f.geometry?.paths?.length)
      .map((f) => ({
        layer: layers[i]![1],
        objectId: Number(f.attributes.OBJECTID),
        name: String(f.attributes.ROAD_NAME ?? 'unnamed road'),
        rowM: typeof f.attributes.ROAD_WIDTH === 'number' && f.attributes.ROAD_WIDTH > 0 ? f.attributes.ROAD_WIDTH : null,
        surfaceM: typeof f.attributes.SURFACE_WIDTH === 'number' && f.attributes.SURFACE_WIDTH > 0 ? f.attributes.SURFACE_WIDTH : null,
        start: (f.attributes.ROAD_START as string | null) ?? null,
        end: (f.attributes.ROAD_END as string | null) ?? null,
        paths: f.geometry!.paths!,
      })),
  );
}

export interface Y10Polygon {
  subzone: string;
  far: number | null;
  osr: number | null;
  /** Esri rings in lng/lat as published: clockwise = outer, counter-clockwise = hole. */
  rings: [number, number][][];
}

/** Y.10 polygons (all subzones) intersecting a lng/lat ring, with geometry, for coverage proofs. */
export async function fetchY10Polygons(ringLngLat: [number, number][], signal?: AbortSignal): Promise<Y10Polygon[]> {
  const closed = [...ringLngLat, ringLngLat[0]!];
  const res = await bmaQuery<{ features: { attributes: Record<string, unknown>; geometry?: { rings?: [number, number][][] } }[] }>('landUse', {
    geometry: JSON.stringify({ rings: [closed], spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryPolygon', inSR: 4326, outSR: 4326, spatialRel: 'esriSpatialRelIntersects',
    where: `LUP_ZONE='${Y10_CODE}'`, outFields: 'LUP_SUBZON,LUP_FAR,LUP_OSR', returnGeometry: true,
  }, signal);
  return res.features.map((f) => ({
    subzone: String(f.attributes.LUP_SUBZON),
    far: typeof f.attributes.LUP_FAR === 'number' ? f.attributes.LUP_FAR : null,
    osr: typeof f.attributes.LUP_OSR === 'number' ? f.attributes.LUP_OSR : null,
    rings: f.geometry?.rings ?? [],
  }));
}
