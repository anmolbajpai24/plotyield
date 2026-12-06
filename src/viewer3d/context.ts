/**
 * Neighbouring buildings and roads for the 3D viewer, in the contract frame.
 *
 * Buildings: the same files the map draws for the preset candidates (BMA basemap layer 3, surveyed
 * 2008, plus newer OSM buildings where extracted). For a hand-drawn plot the same BMA layer is
 * queried live around the plot. Roads: BMA ROAD_BMA layers 0-1 (read-only /query), drawn at their
 * recorded right-of-way width. Heights from storey counts are estimates, and are labelled so.
 */
import type { LocalFrame } from '../contracts/engine';
import { fromUtm, toUtm } from '../engine/geom';
import { cleanRing, centroid, type XY } from './sceneModel';

export const STOREY_M = 3;
export const UNKNOWN_HEIGHT_M = 3;
export const DEFAULT_ROAD_WIDTH_M = 6;
/** BMA fills unknown storeys with codes such as 999; matches scripts/data/extract_bma_buildings.py. */
export const MAX_PLAUSIBLE_STOREYS = 100;
export const CONTEXT_RADIUS_M = 450;

const BMA = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services';
const BMA_BUILDINGS = `${BMA}/GI_Platform/BMAGI_Basemap/MapServer/3/query`;
const BMA_ROADS = [0, 1].map((l) => `${BMA}/ROAD/ROAD_BMA/FeatureServer/${l}/query`);

export interface ContextBuilding {
  outer: XY[];
  height_m: number;
  estimated: boolean;
  heightBasis: 'recorded-height' | 'storeys-times-three' | 'placeholder';
  /** Recorded on the plot itself (an existing structure the designs assume is cleared). */
  onPlot: boolean;
  source: 'bma-2008' | 'osm';
}

export interface ContextRoad {
  line: XY[];
  width_m: number;
  widthKnown: boolean;
  name: string;
}

export interface ContextData {
  buildings: ContextBuilding[];
  roads: ContextRoad[];
  notes: string[];
  /** Name of the preset candidate site, when the plot is one. */
  site?: string;
}

type LL = [number, number];
type Geometry = { type: string; coordinates: unknown } | null;
type Feature = { geometry: Geometry; properties?: Record<string, unknown> | null };
type FC = { features: Feature[]; exceededTransferLimit?: boolean; properties?: { exceededTransferLimit?: boolean } };
const MAX_PAGES = 8;

export function toLocal(frame: LocalFrame, [lng, lat]: LL): XY {
  const [x, y] = toUtm([lng, lat]);
  return [x - frame.originUtm[0], y - frame.originUtm[1]];
}

function outerRingOf(g: Geometry): LL[] | null {
  if (!g) return null;
  if (g.type === 'Polygon') return ((g.coordinates as LL[][])[0] ?? null);
  if (g.type === 'MultiPolygon') return ((g.coordinates as LL[][][])[0]?.[0] ?? null);
  return null;
}

function inside([x, y]: XY, r: readonly XY[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function buildingsFromGeoJSON(fc: FC, frame: LocalFrame, plot: readonly XY[] | null, source: ContextBuilding['source'], centre: XY, radius = CONTEXT_RADIUS_M): ContextBuilding[] {
  const out: ContextBuilding[] = [];
  for (const f of fc.features) {
    const ring = outerRingOf(f.geometry);
    if (!ring || ring.length < 4) continue;
    const outer = cleanRing(ring.map((p) => toLocal(frame, p)));
    if (outer.length < 3) continue;
    const c = centroid(outer);
    if (Math.hypot(c[0] - centre[0], c[1] - centre[1]) > radius) continue;
    const props = f.properties ?? {};
    let height: number | null = null;
    if (source === 'osm') {
      const h = props.height_m;
      height = typeof h === 'number' && h > 0 ? h : null;
    } else {
      const s = props.storeys ?? props.BL_NSTOREY;
      height = typeof s === 'number' && s > 0 && s <= MAX_PLAUSIBLE_STOREYS ? s * STOREY_M : null;
    }
    const heightBasis = height === null ? 'placeholder' : source === 'bma-2008' || props.heightSource === 'osm-levels' ? 'storeys-times-three' : 'recorded-height';
    out.push({ outer, height_m: height ?? UNKNOWN_HEIGHT_M, heightBasis, estimated: heightBasis !== 'recorded-height', onPlot: !!plot && plot.length >= 3 && inside(c, plot), source });
  }
  return out;
}

/** Re-marks buildings standing on the plot for the current boundary. Returns the same array when nothing changes. */
export function classifyOnPlot(buildings: ContextBuilding[], plot: readonly XY[] | null): ContextBuilding[] {
  let changed = false;
  const out = buildings.map((b) => {
    const onPlot = !!plot && plot.length >= 3 && inside(centroid(b.outer), plot);
    if (onPlot === b.onPlot) return b;
    changed = true;
    return { ...b, onPlot };
  });
  return changed ? out : buildings;
}

export function roadsFromGeoJSON(fc: FC, frame: LocalFrame, centre: XY, radius = CONTEXT_RADIUS_M): ContextRoad[] {
  const out: ContextRoad[] = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates as LL[]] : g.type === 'MultiLineString' ? (g.coordinates as LL[][]) : [];
    const w = f.properties?.ROAD_WIDTH;
    const widthKnown = typeof w === 'number' && w > 0;
    const name = typeof f.properties?.ROAD_NAME === 'string' ? (f.properties.ROAD_NAME as string) : '';
    for (const line of lines) {
      // Keep only the run of points near the site; split where the line leaves the radius.
      let run: XY[] = [];
      const flush = () => { if (run.length >= 2) out.push({ line: run, width_m: widthKnown ? (w as number) : DEFAULT_ROAD_WIDTH_M, widthKnown, name }); run = []; };
      for (const p of line) {
        const q = toLocal(frame, p);
        if (Math.hypot(q[0] - centre[0], q[1] - centre[1]) <= radius) run.push(q);
        else { if (run.length) run.push(q); flush(); }
      }
      flush();
    }
  }
  return out;
}

type CandidateFlags = { label?: string; hideBma2008: boolean; osmContext: boolean; ring: LL[] };
const candidateFlags = new Map<string, CandidateFlags>();

async function flagsFor(id: string, signal: AbortSignal): Promise<CandidateFlags> {
  const cached = candidateFlags.get(id);
  if (cached) return cached;
  const r = await fetch(`${import.meta.env.BASE_URL}data/candidates.json`, { signal });
  type Flags = { id: string; label?: string; onSite?: { hideBma2008?: boolean }; osmContext?: boolean; ring?: LL[] };
  const json = (r.ok ? await r.json() : null) as { candidates?: Flags[] } | Flags[] | null;
  const list = Array.isArray(json) ? json : json?.candidates ?? [];
  for (const c of list) candidateFlags.set(c.id, { label: c.label, hideBma2008: !!c.onSite?.hideBma2008, osmContext: !!c.osmContext, ring: c.ring ?? [] });
  return candidateFlags.get(id) ?? { hideBma2008: false, osmContext: false, ring: [] };
}

function envelopeAround(frame: LocalFrame, centre: XY, radius: number): string {
  const [ox, oy] = frame.originUtm;
  const [w, s] = fromUtm([ox + centre[0] - radius, oy + centre[1] - radius]);
  const [e, n] = fromUtm([ox + centre[0] + radius, oy + centre[1] + radius]);
  return `${w},${s},${e},${n}`;
}

function bmaQuery(url: string, frame: LocalFrame, centre: XY, radius: number, fields: string, offset = 0): string {
  const q = new URLSearchParams({
    resultOffset: String(offset),
    where: '1=1', geometry: envelopeAround(frame, centre, radius), geometryType: 'esriGeometryEnvelope', inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects', outFields: fields, returnGeometry: 'true', outSR: '4326', f: 'geojson',
  });
  return `${url}?${q}`;
}

async function getJSON(url: string, signal: AbortSignal): Promise<FC | null> {
  try {
    const r = await fetch(url, { signal });
    if (!r.ok) return null;
    const j = (await r.json()) as FC;
    return Array.isArray(j?.features) ? j : null;
  } catch (e) {
    if (signal.aborted) throw e;
    return null;
  }
}

/** Follows BMA's transfer limit page by page, so a dense area is not cut at the first page. */
async function getPaged(page: (offset: number) => string, signal: AbortSignal): Promise<FC | null> {
  const features: Feature[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const fc = await getJSON(page(features.length), signal);
    if (!fc) return i === 0 ? null : { features };
    features.push(...fc.features);
    const more = fc.exceededTransferLimit ?? fc.properties?.exceededTransferLimit ?? false;
    if (!more || fc.features.length === 0) break;
  }
  return { features };
}

export async function loadContext(opts: { candidateId: string | null; frame: LocalFrame; plot: XY[]; centre: XY; signal: AbortSignal }): Promise<ContextData> {
  const { candidateId, frame, plot, centre, signal } = opts;
  const notes: string[] = [];
  const base = import.meta.env.BASE_URL;
  let buildings: ContextBuilding[] = [];
  const roadsP = Promise.all(BMA_ROADS.map((u) => getPaged((o) => bmaQuery(u, frame, centre, CONTEXT_RADIUS_M, 'OBJECTID,ROAD_WIDTH,ROAD_NAME', o), signal)));
  if (candidateId) {
    const flags = await flagsFor(candidateId, signal).catch((): CandidateFlags => ({ hideBma2008: false, osmContext: false, ring: [] }));
    const [bma, osm] = await Promise.all([
      getJSON(`${base}data/context/buildings_${candidateId}.geojson`, signal),
      flags.osmContext ? getJSON(`${base}data/context/osm_buildings_${candidateId}.geojson`, signal) : Promise.resolve(null),
    ]);
    let fromBma = bma ? buildingsFromGeoJSON(bma, frame, plot, 'bma-2008', centre) : [];
    if (flags.hideBma2008 && flags.ring.length >= 3) {
      // The clearance evidence is for the candidate's own outline, not for a plot edited from it.
      const cleared = cleanRing(flags.ring.map((p) => toLocal(frame, p)));
      const isCleared = (b: ContextBuilding) => inside(centroid(b.outer), cleared);
      const n = fromBma.filter(isCleared).length;
      fromBma = fromBma.filter((b) => !isCleared(b));
      if (n) notes.push(`${n} buildings recorded on the plot in 2008 are hidden (since cleared).`);
    }
    buildings = [...fromBma, ...(osm ? buildingsFromGeoJSON(osm, frame, plot, 'osm', centre) : [])];
    if (!bma) notes.push('Neighbouring buildings could not be loaded.');
  } else {
    const live = await getPaged((o) => bmaQuery(BMA_BUILDINGS, frame, centre, CONTEXT_RADIUS_M, 'BL_NSTOREY', o), signal);
    buildings = live ? buildingsFromGeoJSON(live, frame, plot, 'bma-2008', centre) : [];
    if (!live) notes.push('Neighbouring buildings could not be loaded from BMA for this plot.');
  }
  const roadsFc = await roadsP;
  const roads = roadsFc.flatMap((fc) => (fc ? roadsFromGeoJSON(fc, frame, centre) : []));
  if (roadsFc.every((r) => !r)) notes.push('Roads could not be loaded from BMA.');
  return { buildings, roads, notes, site: candidateId ? (await flagsFor(candidateId, signal).catch(() => null))?.label : undefined };
}
