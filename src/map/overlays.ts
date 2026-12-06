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
 *  aviationHeightLimit  Don Mueang / Suvarnabhumi safety-zone geometry read from the Gazette
 *                       notices. Inside a zone the result is present: Air Navigation Act s.59
 *                       makes construction conditional on CAAT written permission. Fringe cases
 *                       the simplified geometry cannot prove outside remain "unknown".
 */
import type { Height, InputProvenance, SiteInput } from '../contracts/engine';
import { toLocalGrid } from '../engine/geom';
import { bmaQuery, BMA_LAYERS, fetchRoadsNear } from './bmaClient';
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

/* ------------------------------------------------ Gazette overlay geometry */
const VICTORY_MONUMENT: LngLatPair = [100.5383, 13.7648];
const VICTORY_RADIUS_M = 300;
const CORRIDOR_HALF_WIDTH_M = 100;
const CORRIDOR_ROADS = ['พหลโยธิน', 'แจ้งวัฒนะ', 'รามอินทรา'];

interface Runway { id: string; low: LngLatPair; high: LngLatPair }
interface AviationHit { airport: string; area: 'A' | 'B'; heightMSL?: number; runway?: string }

/* CAAT eAIP threshold coordinates, used only to apply the geometry printed on the Gazette maps. */
const DON_MUEANG_RUNWAYS: Runway[] = [
  { id: '03L/21R', low: [100.5959389, 13.8970111], high: [100.6123944, 13.9263528] },
  { id: '03R/21L', low: [100.6015278, 13.8995694], high: [100.6155472, 13.9245361] },
];
const SUVARNABHUMI_RUNWAYS: Runway[] = [
  { id: '01R/19L', low: [100.7518300, 13.6566972], high: [100.7610333, 13.6917139] },
  { id: '01L/19R', low: [100.7346639, 13.6712778], high: [100.7431778, 13.7036694] },
];
const DON_MUEANG_ARP: LngLatPair = [100.6068028, 13.9127056];
const SUVARNABHUMI_ARP: LngLatPair = [100.7472778, 13.6811083];
const APPROACH_LENGTH_M = 15000;
const APPROACH_HALF_ANGLE = (8.5 * Math.PI) / 180;
const APPROACH_START_HALF_WIDTH_M = 150;
const SAFETY_ZONE_FRINGE_M = 250;

const xy = (p: LngLatPair, origin: LngLatPair): XY => toLocalGrid(p, origin) as XY;
const norm = (v: XY): XY => {
  const n = Math.hypot(v[0], v[1]);
  return [v[0] / n, v[1] / n];
};
const metresApart = (a: LngLatPair, b: LngLatPair) => Math.hypot(...xy(a, b));

function ringSamples(ring: LngLatPair[]): LngLatPair[] {
  const out: LngLatPair[] = [];
  const cx = ring.reduce((n, p) => n + p[0], 0) / ring.length;
  const cy = ring.reduce((n, p) => n + p[1], 0) / ring.length;
  out.push([cx, cy]); // catches a small plot wholly inside a zone, which boundary samples would miss
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const len = metresApart(a, b);
    const steps = Math.max(1, Math.ceil(len / 10));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/** ICAO-style approach surface printed on the Gazette airport maps; horizontal part is 150 m above ground. */
function approachSurfaceHit(point: LngLatPair, airport: 'Don Mueang' | 'Suvarnabhumi', runway: Runway, aerodromeElevationM: number): AviationHit | null {
  const axis0 = xy(runway.high, runway.low);
  const axis = norm(axis0);
  const ends = [
    { end: runway.low, outward: [-axis[0], -axis[1]] as XY },
    { end: runway.high, outward: axis },
  ];
  for (const { end, outward } of ends) {
    const rel = xy(point, end);
    const along = rel[0] * outward[0] + rel[1] * outward[1];
    const cross = -outward[1] * rel[0] + outward[0] * rel[1];
    if (along < 0 || along > APPROACH_LENGTH_M) continue;
    const halfWidth = APPROACH_START_HALF_WIDTH_M + Math.tan(APPROACH_HALF_ANGLE) * along;
    if (Math.abs(cross) > halfWidth) continue;
    const agl = along < 3000 ? along * 0.02 : along < 6600 ? 60 + (along - 3000) * 0.025 : 150;
    // The Don Mueang Gazette map gives aerodrome elevation 2.65 m and heights above ground.
    // 150 + 2.65 is stated conservatively as 152.6 m MSL (the user's requested rounding).
    const heightMSL = agl === 150 && airport === 'Don Mueang' ? 152.6 : aerodromeElevationM + agl;
    return { airport, area: 'A', heightMSL, runway: runway.id };
  }
  return null;
}

function aviationAt(point: LngLatPair): { hits: AviationHit[]; uncertain: boolean } {
  const hits: AviationHit[] = [];
  for (const r of DON_MUEANG_RUNWAYS) {
    const hit = approachSurfaceHit(point, 'Don Mueang', r, 2.65);
    if (hit) hits.push(hit);
  }
  for (const r of SUVARNABHUMI_RUNWAYS) {
    const hit = approachSurfaceHit(point, 'Suvarnabhumi', r, 1.5);
    if (hit) hits.push(hit);
  }
  if (hits.length) return { hits, uncertain: false };
  // Area B is a 6 km airport-adjacent zone in the Don Mueang notice. A point this close cannot be
  // called absent from the simplified model even when it is outside the approach fans.
  const nearDonMueang = metresApart(point, DON_MUEANG_ARP) <= 6000 + SAFETY_ZONE_FRINGE_M;
  // Near either airport beyond the modelled fans we do not prove absence: the Gazette maps use
  // administrative boundaries as well as the fan geometry. 16 km clears the 15 km fans with margin.
  const nearEither = nearDonMueang || metresApart(point, DON_MUEANG_ARP) <= 16000 || metresApart(point, SUVARNABHUMI_ARP) <= 16000;
  return { hits, uncertain: nearEither };
}

function orient(a: XY, b: XY, c: XY) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function onSeg(a: XY, b: XY, p: XY) {
  return Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
}
function segmentsIntersect(a: XY, b: XY, c: XY, d: XY) {
  const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
  if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) return true;
  return (o1 === 0 && onSeg(a, b, c)) || (o2 === 0 && onSeg(a, b, d)) || (o3 === 0 && onSeg(c, d, a)) || (o4 === 0 && onSeg(c, d, b));
}

/** Exact planar distance between a polyline and the plot boundary (0 when they meet). */
export function polylineDistanceToPlot(ring: LngLatPair[], path: LngLatPair[]): number {
  if (path.length === 1) return distanceToPlot(ring, path[0]!);
  const o = ring[0]!;
  const rr = ring.map((p) => xy(p, o));
  const pp = path.map((p) => xy(p, o));
  if (pp.some((p) => inside(p, rr))) return 0;
  let best = Infinity;
  for (let i = 0; i < pp.length - 1; i++) {
    const a = pp[i]!, b = pp[i + 1]!;
    for (let j = 0; j < rr.length; j++) {
      const c = rr[j]!, d = rr[(j + 1) % rr.length]!;
      if (segmentsIntersect(a, b, c, d)) return 0;
      best = Math.min(best, segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
    }
  }
  return best;
}

function aviationClassification(ring: LngLatPair[]): { hits: AviationHit[]; uncertain: boolean } {
  const hits: AviationHit[] = [];
  let uncertain = false;
  for (const p of ringSamples(ring)) {
    const z = aviationAt(p);
    hits.push(...z.hits);
    uncertain ||= z.uncertain;
  }
  const unique = new Map<string, AviationHit>();
  for (const h of hits) {
    const key = `${h.airport}:${h.area}:${h.runway ?? ''}`;
    const old = unique.get(key);
    if (!old || (h.heightMSL ?? Infinity) < (old.heightMSL ?? Infinity)) unique.set(key, h);
  }
  return { hits: [...unique.values()], uncertain };
}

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
  const [control, stations, airports, roadsNear] = await Promise.all([
    bmaQuery<EsriAttrFeatures>('buildingControl', {
      geometry: polygon, geometryType: 'esriGeometryPolygon', inSR: 4326, spatialRel: 'esriSpatialRelIntersects',
      where: '1=1', outFields: 'BD_CODE,BD_SHORTNAME,BD_SITE,BD_DETAIL,BD_URL1,UPDATE_YEAR', returnGeometry: false,
    }, signal),
    bmaQuery<EsriPointFeatures>('railStations', {
      geometry: bboxEnvelope(ring, STATION_SEARCH_M), geometryType: 'esriGeometryEnvelope', inSR: 4326, outSR: 4326,
      spatialRel: 'esriSpatialRelIntersects', where: '1=1', outFields: 'OBJECTID,MS_NAME,MS_ROUTE,UPDATE_YEAR', returnGeometry: true,
    }, signal),
    bmaQuery<EsriPointFeatures>('airports', { where: '1=1', outFields: 'OBJECTID,NAME', outSR: 4326, returnGeometry: true }, signal),
    fetchRoadsNear(ring, CORRIDOR_HALF_WIDTH_M + 20, signal),
  ]);

  /* ---- special control area */
  type AreaEntry = { id: string; name: string; maxHeight?: Height; restrictsUse?: string };
  const hits = control.features.map((f) => f.attributes);
  const controlProv = (note: string, derived = false): InputProvenance => ({
    source: derived ? 'derived' : 'bma-gis',
    ref: `${BMA_LAYERS.buildingControl} (spatialRel Intersects); docs/sources/gazette/`, licence: LICENCE, capturedAt, note,
  });
  const coverage = 'Layer holds BMA building-control bylaws only (147 areas, survey year B.E. 2564); airport zones are checked separately under R18.';
  const areas: AreaEntry[] = hits.map((a) => {
    const effect = BMA_BYLAW_USE_RESTRICTIONS[String(a.BD_CODE)];
    return {
      id: `BMA-${String(a.BD_CODE)}`,
      name: `${String(a.BD_SHORTNAME ?? '').trim()}${a.BD_SITE ? ` (${String(a.BD_SITE)})` : ''}`,
      ...(effect ? { restrictsUse: effect.restrictsUse } : {}),
    };
  });

  const gazetteNotes: string[] = [];
  const victoryDistance = distanceToPlot(ring, VICTORY_MONUMENT);
  if (victoryDistance <= VICTORY_RADIUS_M) {
    areas.push({
      id: 'victory-monument-mr-2563',
      name: 'Victory Monument 300 m control area (cream walls, dark-grey roof, non-reflective facade)',
    });
    gazetteNotes.push(
      `Victory Monument Ministerial Regulation B.E. 2563 cl. 1: plot is ${Math.round(victoryDistance)} m from the monument centre, inside the 300 m radius; exterior walls cream tone, roof dark-grey tone, facade non-reflective/non-glossy. Royal Gazette vol. 137 part 41 Kor pp. 33-35, 9 Jun 2563 (documents/17133950.pdf; victory-monument-mr-2563.pdf sha256 4599866d77b5e2db5068befdc3a220c5a4cb4f718110d80d1577972fa687b822).`,
    );
  }
  const corridorRoads = roadsNear.filter((r) => CORRIDOR_ROADS.some((name) => r.name.includes(name)));
  const corridorDistances = corridorRoads.flatMap((r) => r.paths.map((path) => ({ road: r, d: polylineDistanceToPlot(ring, path) })));
  const corridor = corridorDistances.sort((a, b) => a.d - b.d)[0];
  if (corridor && corridor.d <= CORRIDOR_HALF_WIDTH_M) {
    areas.push({
      id: 'phahonyothin-mr3-2498-mr4-2503',
      name: 'Phahonyothin / Chaeng Watthana / Ram Intra 100 m corridor control (MR No. 3 B.E. 2498 as amended by No. 4 B.E. 2503)',
    });
    gazetteNotes.push(
      `MR No. 4 (B.E. 2503) cl. 3 controls buildings within 100 m each side of the centreline of Phahonyothin, Chaeng Watthana and Ram Intra; plot is ${Math.round(corridor.d)} m from ${corridor.road.name} (BMA layer ${corridor.road.layer} OBJECTID ${corridor.road.objectId}). MR No. 3 B.E. 2498: Royal Gazette vol. 72 part 73 special pp. 1-5, 13 Sep 2498 (documents/1162499.pdf; mr3-2498-phahonyothin.pdf sha256 5e8d14ed4ca731ec273bb37e8f168c909fd2139b1d6c73b403f453aec819c70d). MR No. 4 B.E. 2503: vol. 77 part 112 special pp. 45-47, 27 Dec 2503 (documents/1193650.pdf; mr4-2503-phahonyothin.pdf sha256 4b6086a665361de7b372add29e0d45aceb77fe633202559aeadb304dbc9edc3d).`,
    );
  }

  const specialControlArea: Overlays['specialControlArea'] = areas.length
    ? {
        state: 'present',
        value: {
          name: areas.map((x) => `${x.id} ${x.name}`).join(' ; '),
          areas,
        },
        provenance: controlProv(
          `${hits.map((a) => `${String(a.BD_CODE)}: Royal Gazette per BMA layer ${String(a.BD_DETAIL ?? '?')}${GAZETTE_CORRECTIONS[String(a.BD_CODE)] ?? ''}${a.BD_URL1 ? ` ${String(a.BD_URL1).trim()}` : ''}`).join(' | ')}. ` +
            `${hits.map((a) => BMA_BYLAW_USE_RESTRICTIONS[String(a.BD_CODE)]?.citation).filter(Boolean).join(' ')} ` +
            `${gazetteNotes.join(' ')} No height limit encoded from the BMA bylaws. ${coverage}`,
          gazetteNotes.length > 0,
        ),
      }
    : { state: 'unknown', provenance: controlProv(`No BMA building-control bylaw area or encoded Gazette special area intersects the plot. Not recorded as absent: ${coverage}`) };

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

  /* ---- aviation safety zones */
  const dists = airports.features
    .filter((f) => f.geometry)
    .map((f) => `${String(f.attributes.NAME)} ${(distanceToPlot(ring, [f.geometry!.x, f.geometry!.y]) / 1000).toFixed(1)} km`);
  const aviation = aviationClassification(ring);
  const aviationProv = (note: string): InputProvenance => ({
    source: 'derived',
    ref: 'docs/sources/gazette/donmueang-safety-zone-2540.pdf; docs/sources/gazette/suvarnabhumi-safety-zone-2551.pdf',
    capturedAt,
    note: `${note} Distances to BMA airport points: ${dists.join('; ')}.`,
  });
  const aviationHeightLimit: Overlays['aviationHeightLimit'] = aviation.hits.length
    ? (() => {
        const heights = aviation.hits.map((h) => h.heightMSL).filter((h): h is number => typeof h === 'number');
        const lowest = heights.length ? Math.min(...heights) : null;
        const where = aviation.hits.map((h) => `${h.airport} Area ${h.area}${h.runway ? ` (${h.runway})` : ''}`).join('; ');
        return {
          state: 'present' as const,
          ...(lowest === null ? {} : { value: { value_m: lowest, datum: 'MSL' as const } }),
          provenance: aviationProv(
            `Inside ${where}. Don Mueang safety-zone notice B.E. 2540, Royal Gazette vol. 114 part 86 Ngor pp. 5-7, 28 Oct 2540 (documents/1689733.pdf; sha256 78d7de34f4db77294e32867109e522a57322ab844d513cd754bda188a46f6c74); its map gives aerodrome elevation 2.65 m and a 150 m horizontal approach surface, about 152.6 m MSL in the outer Area A section. Suvarnabhumi notice B.E. 2551, vol. 125 special part 26 Ngor p. 5, 6 Feb 2551 (sha256 7d9a6209a9a56632dc8207399e6babaded8cc958f8e374aa6953fec1322c4e69). Runway threshold coordinates are a CAAT eAIP implementation aid; exact permission and height are determined by CAAT under Air Navigation Act s.59.`,
          ),
        };
      })()
    : aviation.uncertain
      ? {
          state: 'unknown',
          provenance: aviationProv('Near an airport fringe that the simplified Gazette geometry cannot prove outside the safety zone; not recorded as absent.'),
        }
      : {
          state: 'absent',
          provenance: aviationProv(
            'Outside the Don Mueang and Suvarnabhumi safety zones: outside every 15 km approach wedge in the Gazette geometry and outside the airport-fringe uncertainty buffer. Don Mueang notice: vol. 114 part 86 Ngor pp. 5-7, 28 Oct 2540 (documents/1689733.pdf); Suvarnabhumi notice: vol. 125 special part 26 Ngor p. 5, 6 Feb 2551.',
          ),
        };

  return { aviationHeightLimit, specialControlArea, transitStationDistance };
}
