import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TerraDraw, TerraDrawModeUndoRedo, TerraDrawPolygonMode, TerraDrawSelectMode, type GeoJSONStoreFeatures } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import type { InputProvenance, RoadFrontage, Tolerance } from '../contracts/engine';
import { fromUtm, type GeomError } from '../engine/geom';
import { useFeasibility } from '../state/store';
import { BMA_ZONING_ATTRIBUTION, fetchRoadsNear, fetchY10Zones, type ZoneCheck } from './bmaClient';
import { CONTINUITY_SEARCH_M, detectFrontage } from './frontage';
import { idOf, envelopeKey, envelopeLegend, envelopeToGeoJSON } from './envelopeLayer';
import { basementSummary, designToGeoJSON, MASSING_COLOUR } from './designLayer';
import { loadCandidates, type Candidate } from './candidates';
import { trafficToFrame, UNKNOWN_TRAFFIC } from './traffic';
import { boundsToGeoJSON } from './boundsLayer';
import { edgeFeatures, edgeHoverText, nearestSegment } from './edgeLabels';
import { captureCamera, chooseBearing, type CameraSnapshot, type ContextBuilding } from './camera';
import { checkZoneAtBound } from './zoneBound';
import { fetchOverlays, STATION_POINT_TOL_M, STATION_SEARCH_M, UNKNOWN_OVERLAYS, type Overlays } from './overlays';
import { DRAWN_TOLERANCE, drawnProvenance, toPlotUpdate, type LngLatPair } from './plotInput';
import { CLOSE_MIN_CORNERS, DRAW_TIP_TEXT, drawHint, drawKeys, drawStep, hasSeenDrawTip, markDrawTipSeen, placedCorners } from './drawGuide';
import './map.css';

export const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const BANGKOK: [number, number] = [100.556, 13.745];
const OSM_ATTR = 'Outlines © OpenStreetMap contributors (ODbL)';
const BMA_BUILDINGS_ATTR = 'Context buildings © สำนักผังเมืองกรุงเทพมหานคร (surveyed 2008)';
/** Context display only, never a rule input: height = storeys × 3.0 m (±0.5 m per storey), an estimate. */
export const STOREY_HEIGHT_M = 3.0;
export const STOREY_HEIGHT_TOL_M = 0.5;
const BASEMAP_3D_LAYER = 'building-3d';
/** Envelope source updates at most this often (a drag recalculates per frame; drawing 100+ extrusions that often is wasted). */
const ENVELOPE_MIN_GAP_MS = 100;
const OSM_BUILDINGS_ATTR = 'OpenStreetMap buildings © OpenStreetMap contributors (ODbL)';

type Mode = 'idle' | 'draw' | 'edit';

interface DrawingInteractionState {
  dragRotate: boolean;
  touchPitch: boolean;
  touchZoomRotationDisabled: boolean;
  keyboardRotationDisabled: boolean;
  compass: { button: HTMLButtonElement; disabled: boolean }[];
}

/** What the current plot came from, so edits keep honest provenance. */
interface PlotOrigin {
  candidate: Candidate | null;
  tolerance: Tolerance;
  vertexCount: number;
}

type ZoneState = { status: 'none' } | { status: 'checking' } | { status: 'done'; check: ZoneCheck } | { status: 'error'; message: string };

const insideRing = ([x, y]: number[], ring: LngLatPair[]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > y! !== yj > y! && x! < ((xj - xi) * (y! - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const ringCentroid = (g: GeoJSON.Geometry): number[] | null => {
  const r = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null;
  if (!r || r.length === 0) return null;
  return [r.reduce((a, p) => a + p[0]!, 0) / r.length, r.reduce((a, p) => a + p[1]!, 0) / r.length];
};

const featureRing = (f: GeoJSONStoreFeatures | undefined): LngLatPair[] | null =>
  f && f.geometry.type === 'Polygon' ? (f.geometry.coordinates[0] as LngLatPair[]) : null;

const evidenceKey = (value: unknown): string =>
  JSON.stringify(value, (key, x) => (key === 'capturedAt' ? undefined : x)) ?? 'null';
const sameEvidence = (a: unknown, b: unknown): boolean => a === b || evidenceKey(a) === evidenceKey(b);
const openLngLatRing = (ring: LngLatPair[]): LngLatPair[] => {
  const first = ring[0], last = ring.at(-1);
  return first && last && ring.length > 1 && first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring;
};
const sameLngLatRing = (aa: LngLatPair[], bb: LngLatPair[]): boolean => {
  const a = openLngLatRing(aa), b = openLngLatRing(bb);
  return a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i]![0]) < 1e-10 && Math.abs(p[1] - b[i]![1]) < 1e-10);
};

export interface MapViewProps {
  className?: string;
}

export function MapView({ className }: MapViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const originRef = useRef<PlotOrigin | null>(null);
  const zoneAbort = useRef<AbortController | null>(null);
  const debounce = useRef<number | undefined>(undefined);
  const applySeq = useRef(0);
  const lastAppliedRing = useRef<LngLatPair[] | null>(null);

  const [mode, setModeState] = useState<Mode>('idle');
  const [errors, setErrors] = useState<GeomError[]>([]);
  const [zone, setZoneState] = useState<ZoneState>({ status: 'none' });
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<'loading' | 'ok' | string>('loading');
  const [frontage, setFrontage] = useState<'idle' | 'detecting' | 'ok' | 'none' | string>('idle');
  const [context, setContext] = useState<{ count: number; withStoreys: number; hiddenOnSite: number; onSite: string } | null>(null);
  const [overlayState, setOverlayState] = useState<{ status: 'none' | 'checking' } | { status: 'done'; o: Overlays } | { status: 'error'; message: string }>({ status: 'none' });
  /** Last content key set per GeoJSON source: setData runs only when the content changed. */
  const lastKey = useRef<Record<string, string>>({});
  const lastEnvelopeAt = useRef(-Infinity);
  const setIfChanged = (id: string, key: string, build: () => GeoJSON.FeatureCollection) => {
    const src = mapRef.current?.getSource(id) as GeoJSONSource | undefined;
    if (!src || lastKey.current[id] === key) return; // source not added yet: don't record a key it never received
    src.setData(build());
    lastKey.current[id] = key;
  };
  const framing = useRef<{ id: string; userMoved: boolean } | null>(null);
  const drawingCamera = useRef<CameraSnapshot | null>(null);
  const drawingInteractions = useRef<DrawingInteractionState | null>(null);
  const drawingPlanReady = useRef(false);
  const [statusOpen, setStatusOpen] = useState(false);
  /** Drawing tools exist only after the map style loads; until then plot buttons are disabled, never silently ignored. */
  const [toolsReady, setToolsReady] = useState(false);
  const [newer, setNewer] = useState<{ count: number; withHeight: number; maxHeight: number | null } | null>(null);
  /** Corners placed in the plot being drawn (0 when not drawing). */
  const [placed, setPlaced] = useState(0);
  /** The one-time drawing tip, open until the user presses "Got it". */
  const [tipOpen, setTipOpen] = useState(false);

  const selectedCandidateId = useFeasibility((s) => s.selectedCandidateId);
  const site = useFeasibility((s) => s.site);
  const envelope = useFeasibility((s) => s.result.envelope);
  const designs = useFeasibility((s) => s.result.designs);
  const selectedDesignId = useFeasibility((s) => s.result.selectedDesignId);
  const selectedDesign = designs.find((d) => d.id === selectedDesignId)?.design ?? null;
  const designGeo = useMemo(() => designToGeoJSON(selectedDesign, site.frame), [selectedDesign, site.frame]);
  const highlightedId = useFeasibility((s) => s.highlightedConstraintId);

  /* ------------------------------------------------------------------ apply a plot */
  const applyRing = (ring: LngLatPair[], provenance: InputProvenance, origin: PlotOrigin, roads: RoadFrontage[] | 'keep-if-same-edges' | 'detect') => {
    const seq = ++applySeq.current;
    const st = useFeasibility.getState();
    const conv = toPlotUpdate(ring, origin.tolerance, provenance);
    zoneAbort.current?.abort();
    if (!conv.ok) {
      // Never repair: report and withdraw the plot so no result is computed from it.
      setErrors(conv.errors);
      st.clearPlot();
      setZoneState({ status: 'none' });
      setOverlayState({ status: 'none' });
      return;
    }
    setErrors([]);
    const prior = st.site;
    let detect = roads === 'detect';
    if (roads === 'keep-if-same-edges') {
      if (conv.ring.length !== origin.vertexCount) {
        detect = true;
        setNotice('Vertex count changed: curated road evidence no longer matches the edges, so frontage is re-detected from BMA.');
      }
    }
    const explicitRoads = Array.isArray(roads) ? roads : null;
    const provisionalRoads = detect || explicitRoads === null ? prior.roads : explicitRoads;
    const context = {
      zone: prior.zone,
      roads: provisionalRoads,
      trafficFeatures: origin.candidate ? trafficToFrame(origin.candidate.traffic, conv.update.frame) : UNKNOWN_TRAFFIC,
      overlays: prior.overlays,
    };
    // Publish the plot and the previous context in one input change. Generation may use that as a
    // provisional input while the BMA evidence is rechecked; generation.ts holds its result until
    // the refresh below either proves the context unchanged or publishes the changed evidence.
    st.beginPlotContext(conv.update, context);
    origin.vertexCount = conv.ring.length;
    originRef.current = origin;
    lastAppliedRing.current = ring.map((p) => [...p] as LngLatPair);

    const ctl = new AbortController();
    zoneAbort.current = ctl;
    setZoneState({ status: 'checking' });
    setOverlayState({ status: 'checking' });
    if (detect) setFrontage('detecting');
    else setFrontage('ok');

    const roadsPromise: Promise<{ roads: RoadFrontage[]; state: 'ok' | 'none' | 'detecting' | 'idle' | string }> = detect
      ? fetchRoadsNear(conv.ring, CONTINUITY_SEARCH_M, ctl.signal)
          .then((roadsNear) => {
            if (ctl.signal.aborted) return { roads: provisionalRoads, state: 'detecting' };
            const found = detectFrontage(conv.ring, roadsNear);
            return { roads: found, state: found.length ? 'ok' : 'none' };
          })
          .catch((e: unknown) => ({ roads: [] as RoadFrontage[], state: `Road check failed: ${e instanceof Error ? e.message : String(e)}` }))
      : Promise.resolve({ roads: explicitRoads ?? prior.roads, state: 'ok' });

    const overlaysPromise = fetchOverlays(conv.ring, ctl.signal)
      .then((o) => ({ overlays: o, state: { status: 'done', o } as const }))
      .catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e);
        return { overlays: UNKNOWN_OVERLAYS(`BMA overlay query failed: ${message}`), state: { status: 'error', message } as const };
      });

    const zonePromise = checkZoneAtBound(conv.update.plot.outer, conv.update.frame, origin.tolerance, conv.ring, ctl.signal)
      .then((check) => ({
        evidence: { code: check.code, subzone: check.subzone, wholePlotInZone: check.wholePlotInZone, provenance: check.provenance },
        state: { status: 'done', check } as const,
      }))
      .catch((e: unknown) => ({
        evidence: null,
        state: { status: 'error', message: e instanceof Error ? e.message : String(e) } as const,
      }));

    void Promise.all([roadsPromise, overlaysPromise, zonePromise]).then(([roadResult, overlayResult, zoneResult]) => {
      if (seq !== applySeq.current) return;
      const current = useFeasibility.getState().site;
      const next = {
        // Refreshed evidence is often byte-identical apart from its capture timestamp. Reuse the
        // previous object in that case so this completion does not look like a fresh input change.
        zone: sameEvidence(current.zone, zoneResult.evidence) ? current.zone : zoneResult.evidence,
        roads: sameEvidence(current.roads, roadResult.roads) ? current.roads : roadResult.roads,
        trafficFeatures: current.trafficFeatures,
        overlays: sameEvidence(current.overlays, overlayResult.overlays) ? current.overlays : overlayResult.overlays,
      };
      setFrontage(roadResult.state);
      setOverlayState(overlayResult.state);
      setZoneState(zoneResult.state);
      try {
        useFeasibility.getState().completePlotContext(next);
      } catch (e) {
        setNotice(`Map evidence checked, but recalculation failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    });
  };

  const syncFromDraw = (id: string | number) => {
    const draw = drawRef.current;
    if (!draw) return;
    const ring = featureRing(draw.getSnapshotFeature(id));
    if (!ring) return;
    // Selecting a feature can emit an update without moving anything. Only editor-originated
    // no-ops are skipped here; sample/candidate loads must always reapply over manual coordinates.
    if (lastAppliedRing.current && sameLngLatRing(lastAppliedRing.current, ring)) return;
    const origin = originRef.current;
    if (origin?.candidate) {
      applyRing(ring, { ...drawnProvenance(`Edited from OSM ${origin.candidate.osm}`), source: 'map-drawn' }, origin, 'keep-if-same-edges');
    } else {
      applyRing(ring, drawnProvenance(), origin ?? { candidate: null, tolerance: DRAWN_TOLERANCE, vertexCount: ring.length - 1 }, 'detect');
    }
  };

  /* ------------------------------------------------------------------ map + draw setup */
  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: OPENFREEMAP_STYLE,
      center: BANGKOK,
      zoom: 13.2,
      pitch: 40,
      maxPitch: 75,
      attributionControl: false,
      cooperativeGestures: true,
    });
    mapRef.current = map;
    map.on('move', enforceDrawingPlanView);
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: [BMA_ZONING_ATTRIBUTION, BMA_BUILDINGS_ATTR, OSM_ATTR] }), 'bottom-right');
    // Keep full provider credits available without opening a long attribution bar on arrival.
    const credits = map.getContainer().querySelector<HTMLDetailsElement>('.maplibregl-ctrl-attrib');
    credits?.removeAttribute('open');
    credits?.classList.remove('maplibregl-compact-show');
    const creditsToggle = credits?.querySelector('summary');
    if (creditsToggle) {
      creditsToggle.textContent = 'Credits';
      creditsToggle.title = 'Map credits and attribution';
      creditsToggle.setAttribute('aria-label', 'Map credits and attribution');
      creditsToggle.setAttribute('role', 'button');
    }
    const osmCredit = document.createElement('a');
    osmCredit.className = 'map-provider-credit';
    osmCredit.href = 'https://www.openstreetmap.org/copyright';
    osmCredit.target = '_blank';
    osmCredit.rel = 'noopener noreferrer';
    osmCredit.textContent = '© OpenStreetMap';
    credits?.after(osmCredit);
    (window as unknown as { __gmMap?: MLMap }).__gmMap = map; // e2e hook

    const ctl = new AbortController();
    map.on('load', () => {
      map.addSource('y10', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'y10-fill', type: 'fill', source: 'y10', paint: { 'fill-color': '#c0392b', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'y10-line', type: 'line', source: 'y10', paint: { 'line-color': '#c0392b', 'line-width': 1.5, 'line-dasharray': [3, 2] } });
      map.addLayer({
        id: 'y10-label', type: 'symbol', source: 'y10', minzoom: 13,
        layout: { 'text-field': ['concat', 'Y.10 ', ['get', 'LUP_SUBZON']], 'text-size': 12, 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': '#8e2a20', 'text-halo-color': '#fff', 'text-halo-width': 1.2 },
      });
      map.addSource('candidates', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'candidates-line', type: 'line', source: 'candidates', paint: { 'line-color': '#1f5fbf', 'line-width': 2, 'line-dasharray': [2, 1] } });
      map.addSource('bma-buildings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'bma-buildings-3d', type: 'fill-extrusion', source: 'bma-buildings',
        paint: {
          'fill-extrusion-color': ['case', ['to-boolean', ['get', 'storeys']], '#d8cfc4', '#c9c3bb'],
          // Unknown storeys: a 3 m stub so the footprint shows without inventing a height.
          'fill-extrusion-height': ['*', ['coalesce', ['get', 'storeys'], 1], STOREY_HEIGHT_M],
          'fill-extrusion-opacity': 0.85,
        },
      });
      // OSM footprints absent from the BMA 2008 layer (scripts/data/extract_osm_newer_buildings.py).
      // Height only where OSM states it (height or building:levels × 3 m); otherwise a flat dashed
      // footprint, never an invented height.
      map.addSource('osm-buildings', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'osm-buildings-3d', type: 'fill-extrusion', source: 'osm-buildings', filter: ['to-boolean', ['get', 'height_m']],
        paint: { 'fill-extrusion-color': '#b8c3cf', 'fill-extrusion-height': ['get', 'height_m'], 'fill-extrusion-opacity': 0.85 },
      });
      map.addLayer({
        id: 'osm-buildings-unknown-fill', type: 'fill', source: 'osm-buildings', filter: ['!', ['to-boolean', ['get', 'height_m']]],
        paint: { 'fill-color': '#6b7785', 'fill-opacity': 0.15 },
      });
      map.addLayer({
        id: 'osm-buildings-unknown-line', type: 'line', source: 'osm-buildings', filter: ['!', ['to-boolean', ['get', 'height_m']]],
        paint: { 'line-color': '#4a5563', 'line-width': 1.2, 'line-dasharray': [2, 2] },
      });
      map.addSource('envelope', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'envelope-3d', type: 'fill-extrusion', source: 'envelope', filter: ['==', ['get', 'kind'], 'envelope'],
        paint: { 'fill-extrusion-color': ['get', 'colour'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.55 },
      });
      map.addLayer({
        id: 'envelope-removed-3d', type: 'fill-extrusion', source: 'envelope', filter: ['all', ['==', ['get', 'kind'], 'removed'], ['!', ['get', 'conditional']]],
        paint: { 'fill-extrusion-color': ['get', 'colour'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.25 },
      });
      // Selected concept design: massing, basement outlines at grade (cannot extrude below 0 m), fire route.
      map.addSource('design', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'design-plates-3d', type: 'fill-extrusion', source: 'design', filter: ['==', ['get', 'kind'], 'plate'],
        paint: { 'fill-extrusion-color': MASSING_COLOUR, 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.9 },
      });
      map.addLayer({
        id: 'design-fire-route-line', type: 'line', source: 'design', filter: ['==', ['get', 'kind'], 'fire-route'],
        paint: { 'line-color': '#8e24aa', 'line-width': 2.5 },
      });
      map.addLayer({
        id: 'design-basement-line', type: 'line', source: 'design', filter: ['==', ['get', 'kind'], 'basement'],
        paint: { 'line-color': '#1b6e8a', 'line-width': 2, 'line-dasharray': [1.5, 1.5] },
      });
      map.addLayer({
        id: 'design-basement-label', type: 'symbol', source: 'design', filter: ['==', ['get', 'kind'], 'basement-label'],
        layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-max-width': 14, 'text-allow-overlap': true },
        paint: { 'text-color': '#1b6e8a', 'text-halo-color': '#fff', 'text-halo-width': 1.4 },
      });
      // Conditional removals (a road of unknown public status): amber, lighter, with a dashed footprint outline.
      map.addLayer({
        id: 'envelope-removed-conditional-3d', type: 'fill-extrusion', source: 'envelope', filter: ['all', ['==', ['get', 'kind'], 'removed'], ['get', 'conditional']],
        paint: { 'fill-extrusion-color': ['get', 'colour'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.12 },
      });
      map.addLayer({
        id: 'envelope-removed-conditional-line', type: 'line', source: 'envelope', filter: ['all', ['==', ['get', 'kind'], 'removed'], ['get', 'conditional']],
        paint: { 'line-color': ['get', 'colour'], 'line-width': 2, 'line-dasharray': [2, 1.5] },
      });
      // Plot edge numbers (1-based) at each edge's midpoint, and a wide invisible hit line for the hover popup.
      map.addSource('plot-edges', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'plot-edges-hit', type: 'line', source: 'plot-edges', filter: ['==', ['get', 'kind'], 'edge'],
        paint: { 'line-color': '#000', 'line-width': 14, 'line-opacity': 0.01 },
      });
      map.addLayer({
        id: 'plot-edge-labels', type: 'symbol', source: 'plot-edges', filter: ['==', ['get', 'kind'], 'label'], minzoom: 15.5,
        layout: { 'text-field': ['get', 'label'], 'text-size': 13, 'text-font': ['Noto Sans Regular'], 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': '#0b3d91', 'text-halo-color': '#fff', 'text-halo-width': 2 },
      });
      const edgePopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
      map.on('mousemove', 'plot-edges-hit', (e) => {
        const cursor = map.project(e.lngLat);
        let best: { p: { label?: string; length_m?: number }; distance2: number } | undefined;
        for (const f of e.features ?? []) {
          if (f.geometry.type !== 'LineString') continue;
          const c = f.geometry.coordinates as [number, number][];
          const nearest = nearestSegment(cursor, [[map.project(c[0]!), map.project(c[1]!)]]);
          const p = f.properties as { label?: string; length_m?: number };
          if (nearest && (!best || nearest.distance2 < best.distance2)) best = { p, distance2: nearest.distance2 };
        }
        const p = best?.p;
        if (!p || p.label === undefined || p.length_m === undefined) return;
        map.getCanvas().style.cursor = 'pointer';
        edgePopup.setLngLat(e.lngLat).setText(edgeHoverText({ label: p.label, length_m: p.length_m })).addTo(map);
      });
      map.on('mouseleave', 'plot-edges-hit', () => { map.getCanvas().style.cursor = ''; edgePopup.remove(); });
      // ±d tolerance bounds: thin dashed lines inside (contracted) and outside (expanded) the drawn plot.
      map.addSource('plot-bounds', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'plot-bounds-line', type: 'line', source: 'plot-bounds',
        paint: { 'line-color': ['get', 'colour'], 'line-width': 1.4, 'line-dasharray': [3, 2], 'line-opacity': 0.95 },
      });
      map.addSource('road-edges', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'road-edges-line', type: 'line', source: 'road-edges', paint: { 'line-color': '#e67e22', 'line-width': 5, 'line-opacity': 0.9 } });
      map.addLayer({
        id: 'road-edges-label', type: 'symbol', source: 'road-edges',
        layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': ['Noto Sans Regular'], 'text-offset': [0, -1] },
        paint: { 'text-color': '#7a3d00', 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
      });
      map.addSource('geom-errors', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'geom-errors-pt', type: 'circle', source: 'geom-errors', paint: { 'circle-radius': 8, 'circle-color': '#d0021b', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });

      fetchY10Zones(ctl.signal)
        .then((fc) => {
          (map.getSource('y10') as GeoJSONSource | undefined)?.setData(fc);
          setOverlay('ok');
        })
        .catch((e: unknown) => !ctl.signal.aborted && setOverlay(`BMA zoning layer unavailable: ${e instanceof Error ? e.message : String(e)}`));

      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        // Mode-level history only: lets "Undo last corner" step back while a plot is being drawn.
        undoRedo: { modeLevel: new TerraDrawModeUndoRedo() },
        modes: [
          new TerraDrawPolygonMode({
            styles: { fillColor: '#2e86de', fillOpacity: 0.25, outlineColor: '#1b4f72', outlineWidth: 2, closingPointColor: '#1b4f72' },
          }),
          new TerraDrawSelectMode({
            flags: {
              polygon: {
                feature: {
                  draggable: true,
                  coordinates: { midpoints: true, draggable: true, deletable: true },
                },
              },
            },
            styles: { selectedPolygonColor: '#2e86de', selectedPolygonFillOpacity: 0.25, selectedPolygonOutlineColor: '#0b3d91', selectionPointColor: '#0b3d91', midPointColor: '#8fb3e0' },
          }),
        ],
      });
      draw.start();
      draw.setMode('select');
      drawRef.current = draw;
      setToolsReady(true);
      map.getCanvas().tabIndex = 0;
      // Only user-initiated moves (they carry the DOM event) cancel the automatic framing.
      map.on('movestart', (e) => { if ((e as { originalEvent?: unknown }).originalEvent && framing.current) framing.current.userMoved = true; });

      draw.on('finish', (id, ctx) => {
        if (ctx.mode === 'polygon') {
          restoreDrawingCamera();
          // One plot at a time: a newly drawn plot replaces the previous one.
          for (const f of draw.getSnapshot()) if (f.id !== id) draw.removeFeatures([f.id as string]);
          const ring = featureRing(draw.getSnapshotFeature(id));
          useFeasibility.getState().selectCandidate(null);
          originRef.current = { candidate: null, tolerance: DRAWN_TOLERANCE, vertexCount: ring ? ring.length - 1 : 0 };
          setNotice('Plot drawn. Fronting roads are detected from the BMA road register; check them below.');
          if (ring) applyRing(ring, drawnProvenance(), originRef.current, 'detect');
          draw.setMode('select');
          draw.selectFeature(id);
          setModeState('edit');
          setPlaced(0);
        } else {
          syncFromDraw(id);
        }
      });
      draw.on('change', (ids, type) => {
        // While drawing, keep the corner count for the hint (React skips the render when it is unchanged).
        if (draw.getMode() === 'polygon') setPlaced(placedCorners(draw.getSnapshot()));
        if (type !== 'update' || draw.getMode() !== 'select') return;
        window.clearTimeout(debounce.current);
        debounce.current = window.setTimeout(() => ids[0] !== undefined && syncFromDraw(ids[0]), 120);
      });
    });

    const escapeDraw = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || drawRef.current?.getMode() !== 'polygon') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      cancelDraw();
    };
    document.addEventListener('keydown', escapeDraw);
    const relockDrawingRotations = () => {
      if (mapRef.current && drawingCamera.current) lockDrawingRotations(mapRef.current);
    };
    document.addEventListener('mouseup', relockDrawingRotations);
    document.addEventListener('pointerup', relockDrawingRotations);
    document.addEventListener('touchend', relockDrawingRotations);
    const blockDrawingCompassInput = (event: Event) => {
      if (!drawingCamera.current) return;
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('.maplibregl-ctrl-compass')) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('pointerdown', blockDrawingCompassInput, true);
    window.addEventListener('mousedown', blockDrawingCompassInput, true);
    window.addEventListener('touchstart', blockDrawingCompassInput, true);
    window.addEventListener('click', blockDrawingCompassInput, true);

    // Terra Draw treats any pointer-up on its canvas as a click, even when the press began on
    // a map control. Only a release whose press began on the canvas may reach Terra Draw.
    const canvasPresses = new Set<number>();
    const guardCanvasPointerInput = (event: PointerEvent) => {
      const canvas = mapRef.current?.getCanvas();
      if (!canvas) return;
      if (event.type === 'pointerdown') {
        if (event.target === canvas) canvasPresses.add(event.pointerId);
        return;
      }
      if (event.type !== 'pointerup' && event.type !== 'pointercancel') return;
      const pressedOnCanvas = canvasPresses.has(event.pointerId);
      canvasPresses.delete(event.pointerId);
      if (event.target === canvas && !pressedOnCanvas) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('pointerdown', guardCanvasPointerInput, true);
    window.addEventListener('pointerup', guardCanvasPointerInput, true);
    window.addEventListener('pointercancel', guardCanvasPointerInput, true);

    loadCandidates(ctl.signal)
      .then((cs) => {
        setCandidates(cs);
        const put = () =>
          (map.getSource('candidates') as GeoJSONSource | undefined)?.setData({
            type: 'FeatureCollection',
            features: cs.map((c) => ({ type: 'Feature', properties: { id: c.id }, geometry: { type: 'Polygon', coordinates: [[...c.ring, c.ring[0]!]] } })),
          });
        if (map.isStyleLoaded() && map.getSource('candidates')) put();
        else map.once('idle', put);
      })
      .catch(() => setCandidates([]));

    return () => {
      ctl.abort();
      zoneAbort.current?.abort();
      document.removeEventListener('keydown', escapeDraw);
      document.removeEventListener('mouseup', relockDrawingRotations);
      document.removeEventListener('pointerup', relockDrawingRotations);
      document.removeEventListener('touchend', relockDrawingRotations);
      window.removeEventListener('pointerdown', blockDrawingCompassInput, true);
      window.removeEventListener('mousedown', blockDrawingCompassInput, true);
      window.removeEventListener('touchstart', blockDrawingCompassInput, true);
      window.removeEventListener('click', blockDrawingCompassInput, true);
      window.removeEventListener('pointerdown', guardCanvasPointerInput, true);
      window.removeEventListener('pointerup', guardCanvasPointerInput, true);
      window.removeEventListener('pointercancel', guardCanvasPointerInput, true);
      window.clearTimeout(debounce.current);
      drawRef.current?.stop();
      drawRef.current = null;
      setToolsReady(false);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------------------ live overlays from the store */
  useEffect(() => {
    const map = mapRef.current;
    const src = map?.getSource('road-edges') as GeoJSONSource | undefined;
    if (!src) return;
    const { plot, frame, roads } = site;
    if (!plot || !frame) {
      setIfChanged('road-edges', 'none', () => ({ type: 'FeatureCollection', features: [] }));
      return;
    }
    const [ox, oy] = frame.originUtm;
    const ll = plot.outer.map(([x, y]) => [...fromUtm([ox + x, oy + y])] as [number, number]);
    const features = roads.flatMap((r) =>
      r.plotEdgeIndices
        .filter((i) => i < ll.length)
        .map((i) => ({
          type: 'Feature' as const,
          properties: { label: `${r.name ?? r.id}: ROW ${r.width.value ?? '?'} m ±${r.width.tolerance.value} (${r.width.provenance.source})` },
          geometry: { type: 'LineString' as const, coordinates: [ll[i]!, ll[(i + 1) % ll.length]!] },
        })),
    );
    const key = JSON.stringify(features);
    setIfChanged('road-edges', key, () => ({ type: 'FeatureCollection', features }));
  }, [site]);

  // Envelope source: not while geometry for the current inputs is still computing (the previous bands stay),
  // at most every ENVELOPE_MIN_GAP_MS, and only when the content key changed.
  useEffect(() => {
    if (envelope?.pending) return;
    const key = envelopeKey(envelope, site.frame, highlightedId);
    const run = () => setIfChanged('envelope', key, () => envelopeToGeoJSON(envelope, site.frame, highlightedId));
    const wait = Math.max(0, lastEnvelopeAt.current + ENVELOPE_MIN_GAP_MS - performance.now());
    if (wait === 0) {
      lastEnvelopeAt.current = performance.now();
      run();
      return;
    }
    const timer = window.setTimeout(() => { lastEnvelopeAt.current = performance.now(); run(); }, wait);
    return () => window.clearTimeout(timer);
  }, [envelope, site.frame, highlightedId]);

  useEffect(() => {
    setIfChanged('plot-edges', `${idOf(site.plot)}|${idOf(site.frame)}`, () => edgeFeatures(site.plot?.outer ?? null, site.frame));
  }, [site.plot, site.frame]);

  const bounds = useMemo(() => boundsToGeoJSON(site.plot?.outer ?? null, site.frame, site.plotTolerance), [site.plot, site.frame, site.plotTolerance]);
  useEffect(() => {
    setIfChanged('plot-bounds', `${idOf(bounds)}`, () => bounds.fc);
  }, [bounds]);

  useEffect(() => {
    const src = mapRef.current?.getSource('design') as GeoJSONSource | undefined;
    src?.setData(designGeo.fc);
  }, [designGeo]);

  useEffect(() => {
    const src = mapRef.current?.getSource('geom-errors') as GeoJSONSource | undefined;
    src?.setData({
      type: 'FeatureCollection',
      features: errors.filter((e) => e.at).map((e) => ({ type: 'Feature', properties: { code: e.code }, geometry: { type: 'Point', coordinates: [...e.at!] } })),
    });
  }, [errors]);

  /* ------------------------------------------------------------------ BMA context buildings for the selected candidate */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const ctl = new AbortController();
    const frameAwayFromTowers = (cand: Candidate | undefined, bma: GeoJSON.FeatureCollection, id: string) => {
      const f = framing.current;
      if (!cand || !f || f.id !== id || f.userMoved) return;
      framing.current = null;
      const lons = cand.ring.map((p) => p[0]), lats = cand.ring.map((p) => p[1]);
      const centre: LngLatPair = [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2];
      const buildings: ContextBuilding[] = bma.features.flatMap((b) => {
        const g = b.geometry;
        const outer = g?.type === 'Polygon' ? g.coordinates[0] : g?.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null;
        const st = b.properties?.storeys as number | null | undefined;
        return outer ? [{ ring: outer as LngLatPair[], height_m: st ? st * STOREY_HEIGHT_M : null }] : [];
      });
      // Refit with the bearing: an easeTo alone would keep the zoom of a fitBounds still in flight.
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], {
        padding: 80, pitch: 50, maxZoom: 18, bearing: chooseBearing(centre, buildings), duration: 900,
      });
    };
    const loadNewer = (id: string) => {
      const osmSrc = map.getSource('osm-buildings') as GeoJSONSource | undefined;
      osmSrc?.setData({ type: 'FeatureCollection', features: [] });
      setNewer(null);
      if (!candidates.find((c) => c.id === id)?.osmContext) return; // no file extracted: don't request a 404
      fetch(`${import.meta.env.BASE_URL}data/context/osm_buildings_${id}.geojson`, { signal: ctl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<GeoJSON.FeatureCollection>) : null))
        .then((fc) => {
          if (!fc || ctl.signal.aborted) return; // not extracted for this candidate: the "missing" note stays
          osmSrc?.setData(fc);
          const hs = fc.features.map((f) => f.properties?.height_m as number | null).filter((h): h is number => typeof h === 'number');
          setNewer({ count: fc.features.length, withHeight: hs.length, maxHeight: hs.length ? Math.max(...hs) : null });
        })
        .catch(() => undefined);
    };
    const apply = () => {
      const src = map.getSource('bma-buildings') as GeoJSONSource | undefined;
      if (!src) return;
      if (!selectedCandidateId) {
        src.setData({ type: 'FeatureCollection', features: [] });
        (map.getSource('osm-buildings') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
        setNewer(null);
        if (map.getLayer(BASEMAP_3D_LAYER)) map.setLayoutProperty(BASEMAP_3D_LAYER, 'visibility', 'visible');
        setContext(null);
        return;
      }
      fetch(`${import.meta.env.BASE_URL}data/context/buildings_${selectedCandidateId}.geojson`, { signal: ctl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<GeoJSON.FeatureCollection>) : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((fc) => {
          // 2008 survey: buildings standing on the candidate plot itself are pre-existing structures
          // (e.g. the demolished school at A). Hide them and disclose the count.
          const cand = candidates.find((c) => c.id === selectedCandidateId);
          const ring = cand?.onSite.hideBma2008 ? cand.ring : [];
          const keep = fc.features.filter((f) => {
            const c = f.geometry ? ringCentroid(f.geometry) : null;
            return !(c && ring.length > 2 && insideRing(c, ring));
          });
          const hiddenOnSite = fc.features.length - keep.length;
          fc = { ...fc, features: keep };
          src.setData(fc);
          loadNewer(selectedCandidateId);
          // Avoid double-drawing: inside the BMA context the OSM-derived basemap extrusions are hidden.
          if (map.getLayer(BASEMAP_3D_LAYER)) map.setLayoutProperty(BASEMAP_3D_LAYER, 'visibility', 'none');
          frameAwayFromTowers(cand, fc, selectedCandidateId);
          setContext({ count: fc.features.length, withStoreys: fc.features.filter((f) => f.properties?.storeys).length, hiddenOnSite, onSite: cand?.onSite.statement ?? '' });
        })
        .catch(() => !ctl.signal.aborted && setContext(null));
    };
    if (map.getSource('bma-buildings')) apply();
    else map.once('idle', apply);
    return () => ctl.abort();
  }, [selectedCandidateId, candidates]);

  /* ------------------------------------------------------------------ toolbar actions */
  /* Drawing is a plan-view editing task: capture the exploratory camera, keep the map flat and
     north-up while corners are placed, then restore the captured view when drawing ends. */
  const cameraMs = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 450);
  const lockDrawingRotations = (map: MLMap) => {
    if (!drawingInteractions.current) {
      drawingInteractions.current = {
        dragRotate: map.dragRotate.isEnabled(),
        touchPitch: map.touchPitch.isEnabled(),
        touchZoomRotationDisabled: map.touchZoomRotate._rotationDisabled,
        keyboardRotationDisabled: map.keyboard._rotationDisabled,
        compass: Array.from(map.getContainer().querySelectorAll<HTMLButtonElement>('.maplibregl-ctrl-compass')).map((button) => ({
          button,
          disabled: button.disabled,
        })),
      };
    }
    map.dragRotate.disable();
    map.touchPitch.disable();
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    for (const c of drawingInteractions.current.compass) {
      c.button.disabled = true;
    }
  };
  const unlockDrawingRotations = (map: MLMap) => {
    const state = drawingInteractions.current;
    if (!state) return;
    drawingInteractions.current = null;
    if (state.dragRotate) map.dragRotate.enable();
    if (state.touchPitch) map.touchPitch.enable();
    if (!state.touchZoomRotationDisabled) map.touchZoomRotate.enableRotation();
    if (!state.keyboardRotationDisabled) map.keyboard.enableRotation();
    for (const c of state.compass) {
      c.button.disabled = c.disabled;
    }
  };
  const enforceDrawingPlanView = () => {
    const map = mapRef.current;
    if (!map || !drawingCamera.current || !drawingPlanReady.current) return;
    if (map.getPitch() !== 0 || map.getBearing() !== 0) map.jumpTo({ pitch: 0, bearing: 0 });
  };
  const flattenForDrawing = () => {
    const map = mapRef.current;
    if (!map || drawingCamera.current) return;
    drawingCamera.current = captureCamera(map);
    lockDrawingRotations(map);
    drawingPlanReady.current = map.getPitch() === 0 && map.getBearing() === 0;
    if (drawingPlanReady.current) return;
    map.easeTo({ pitch: 0, bearing: 0, duration: cameraMs() });
    map.once('moveend', () => {
      if (!drawingCamera.current) return;
      drawingPlanReady.current = true;
      enforceDrawingPlanView();
    });
  };
  const restoreDrawingCamera = () => {
    const map = mapRef.current;
    const camera = drawingCamera.current;
    if (!map || !camera) return;
    drawingCamera.current = null;
    drawingPlanReady.current = false;
    map.easeTo({ center: camera.center, zoom: camera.zoom, pitch: camera.pitch, bearing: camera.bearing, duration: cameraMs() });
    unlockDrawingRotations(map);
  };
  /** terra-draw finishes a polygon on Enter, read from the map canvas. */
  const sendDrawEnter = () =>
    mapRef.current?.getCanvas().dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
  const cancelDraw = () => {
    const draw = drawRef.current;
    if (!draw || draw.getMode() !== 'polygon') return;
    draw.setMode('select');
    setPlaced(0);
    setModeState('idle');
    setNotice('Drawing cancelled. Your previous plot, if any, is unchanged.');
    restoreDrawingCamera();
  };
  const startDraw = () => {
    const draw = drawRef.current;
    if (!draw) return;
    if (draw.getMode() === 'polygon') {
      cancelDraw();
      return;
    }
    framing.current = null; // a delayed sample-site reframe must not re-pitch the map mid-draw
    flattenForDrawing();
    draw.setMode('polygon');
    setModeState('draw');
    setPlaced(0);
    setTipOpen(!hasSeenDrawTip());
    setNotice(null); // the drawing guide under the toolbar carries the instructions
  };
  const closeDraw = () => {
    // Same path as pressing Enter: terra-draw closes the ring and fires 'finish', handled above.
    if (placed >= CLOSE_MIN_CORNERS) sendDrawEnter();
  };
  const undoCorner = () => {
    const draw = drawRef.current;
    if (!draw) return;
    draw.undo();
    setPlaced(placedCorners(draw.getSnapshot()));
    // Keyboard hints belong to the drawing canvas. Without this, Enter after a mouse click on Undo
    // would activate Undo again instead of closing the ring.
    mapRef.current?.getCanvas().focus({ preventScroll: true });
  };
  const dismissTip = () => {
    markDrawTipSeen();
    setTipOpen(false);
  };
  const startEdit = () => {
    const draw = drawRef.current;
    if (!draw) return;
    if (draw.getMode() === 'polygon') cancelDraw(); // an unfinished shape is dropped, not half-saved
    draw.setMode('select');
    const f = draw.getSnapshot()[0];
    if (f) draw.selectFeature(f.id as string);
    setModeState('edit');
    setNotice('Drag corners to move them, drag a midpoint to add a corner, right-click a corner to delete it.');
  };
  const clearAll = () => {
    restoreDrawingCamera();
    setPlaced(0);
    drawRef.current?.clear();
    drawRef.current?.setMode('select');
    zoneAbort.current?.abort();
    originRef.current = null;
    lastAppliedRing.current = null;
    applySeq.current++;
    const st = useFeasibility.getState();
    st.clearPlot();
    st.setRoads([]);
    st.selectCandidate(null);
    setErrors([]);
    setZoneState({ status: 'none' });
    setOverlayState({ status: 'none' });
    setFrontage('idle');
    setNotice(null);
    setModeState('idle');
  };
  const pickCandidate = (c: Candidate) => {
    const draw = drawRef.current;
    const map = mapRef.current;
    if (!draw || !map) return;
    restoreDrawingCamera();
    setPlaced(0);
    draw.clear();
    draw.setMode('select');
    const id = crypto.randomUUID();
    const res = draw.addFeatures([
      { id, type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...c.ring, c.ring[0]!]] }, properties: { mode: 'polygon' } },
    ]);
    const added = res[0]?.valid !== false;
    useFeasibility.getState().selectCandidate(c.id);
    originRef.current = { candidate: c, tolerance: c.tolerance, vertexCount: c.ring.length };
    applyRing(c.ring, c.provenance, originRef.current, c.roads);
    setNotice(added ? `${c.label}: ${c.notes.join(' ')}` : `${c.label} loaded, but the editor refused it (${res[0]?.reason ?? 'unknown'}).`);
    setModeState('idle');
    const lons = c.ring.map((p) => p[0]);
    const lats = c.ring.map((p) => p[1]);
    map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 80, pitch: 50, maxZoom: 18 });
    // Context buildings load after this; once they do, turn the camera to look past tall ones (once, unless the user moved the map).
    framing.current = { id: c.id, userMoved: false };
  };

  /* ------------------------------------------------------------------ render */
  const zoneText =
    zone.status === 'none' ? 'Zone: not checked'
    : zone.status === 'checking' ? 'Zone: checking BMA layer…'
    : zone.status === 'error' ? `Zone: could not check (${zone.message})`
    : zone.check.code === null ? `Zone: outside Y.10 (${zone.check.touched.join(', ') || 'unmapped'})`
    : zone.check.wholePlotInZone ? `Zone: Y.10 (${zone.check.subzone}), whole plot inside`
    : zone.check.wholePlotInZone === null && zone.check.code ? `Zone: Y.10 across subzones ${zone.check.touched.join(", ")}: coverage not proven`
    : `Zone: split across ${zone.check.touched.join(', ')}`;

  return (
    <div className={`gm-map ${className ?? ''}`} data-testid="map-view">
      <div ref={container} className="gm-map__canvas" data-testid="map-canvas" />
      <div className={`gm-map__toolbar${mode === 'draw' ? ' gm-map__toolbar--drawing' : ''}`} role="toolbar" aria-label="Plot tools">
        <button type="button" onClick={startDraw} disabled={!toolsReady} aria-pressed={mode === 'draw'} data-testid="map-draw">{mode === 'draw' ? 'Cancel drawing' : 'Draw plot'}</button>
        <button type="button" onClick={startEdit} disabled={!toolsReady} aria-pressed={mode === 'edit'} data-testid="map-edit">Edit</button>
        <button type="button" onClick={clearAll} data-testid="map-clear">Clear</button>
        <span className="gm-map__sep" />
        {candidates.map((c) => (
          <button key={c.id} type="button" onClick={() => pickCandidate(c)} disabled={!toolsReady || mode === 'draw'} aria-pressed={selectedCandidateId === c.id} data-testid={`map-candidate-${c.id}`} title={!toolsReady ? 'Map is still loading' : mode === 'draw' ? 'Finish or cancel the current plot before loading a sample.' : c.notes.join(' ')}>
            {c.label}
          </button>
        ))}
      </div>
      {mode === 'draw' && (
        <div className="gm-map__guide" data-testid="draw-guide">
          {tipOpen && (
            <div className="gm-map__tip" role="note" data-testid="draw-tip">
              <span>{DRAW_TIP_TEXT}</span>
              <button type="button" onClick={dismissTip} data-testid="draw-tip-ok">Got it</button>
            </div>
          )}
          <div className="gm-map__hint" role="status" aria-live="polite" data-testid="draw-hint" data-step={drawStep(placed)}>
            {drawHint(placed)}
            <span className="gm-map__count" data-testid="draw-count">
              {placed === 0 ? '' : ` · ${placed} corner${placed === 1 ? '' : 's'} placed`}
            </span>
          </div>
          <div className="gm-map__guide-actions">
            {placed >= CLOSE_MIN_CORNERS && (
              <button type="button" className="gm-map__primary" onClick={closeDraw} data-testid="draw-close">Close plot</button>
            )}
            <button type="button" onClick={undoCorner} disabled={placed === 0} data-testid="draw-undo">Undo last corner</button>
            <button type="button" onClick={cancelDraw} data-testid="draw-cancel">Cancel</button>
          </div>
          <div className="gm-map__keys">{drawKeys(placed)}</div>
        </div>
      )}
      <div className={`gm-map__status${statusOpen ? '' : ' gm-map__status--collapsed'}`} aria-live="polite" data-testid="map-status">
        <button type="button" className="gm-map__toggle" onClick={() => setStatusOpen((o) => !o)} aria-expanded={statusOpen} data-testid="map-status-toggle">
          {statusOpen ? 'Hide source details' : 'Show source details'}
        </button>
        <div data-testid="map-zone">{zoneText}</div>
        {site.plotProvenance && site.plotTolerance && (
          <div data-testid="map-plot-source">
            Boundary: {site.plotProvenance.source}
            {site.plotProvenance.ref ? ` · ${site.plotProvenance.ref}` : ''} · ±{site.plotTolerance.value} m ({site.plotTolerance.basis}). Not surveyed.
          </div>
        )}
        {site.plot && (
          <div data-testid="map-frontage">
            {frontage === 'detecting' ? 'Roads: detecting from BMA road register…'
              : frontage === 'none' ? 'Roads: no BMA-registered road found along any plot edge. Rules needing a fronting road stay Unknown.'
              : frontage !== 'ok' && frontage !== 'idle' ? frontage
              : site.roads.length === 0 ? 'Roads: none'
              : 'Roads: ' + site.roads.map((r) =>
                  `${r.name ?? r.id} on edge ${r.plotEdgeIndices.map((i) => i + 1).join(', ')}: ROW ${r.width.value ?? '?'} ±${r.width.tolerance.value} m (${r.width.tolerance.basis})` +
                  ((r.edgeProvenance.note ?? '').startsWith('ABUTMENT UNCERTAIN:') ? ', abutment uncertain' : '') +
                  (r.continuity.value == null ? ', continuity not established' : `, continuity ${r.continuity.value} m via ${r.continuity.reachesRoadName ?? '?'}`)).join('; ')}
          </div>
        )}
        {bounds.summary?.warning && <div className="gm-map__warn" data-testid="map-bounds-warning">{bounds.summary.warning}</div>}
        {bounds.summary && (
          <div data-testid="map-bounds">
            {bounds.summary.legend}
            {bounds.summary.details.map((d) => <div key={d}>{d}</div>)}
          </div>
        )}
        {overlayState.status !== 'none' && (
          <div data-testid="map-overlays">
            {overlayState.status === 'checking' && 'Overlays: checking BMA layers...'}
            {overlayState.status === 'error' && `Overlays: BMA query failed (${overlayState.message}); all overlays Not checked.`}
            {overlayState.status === 'done' && (
              <>
                Control areas: {overlayState.o.specialControlArea.state === 'present' ? overlayState.o.specialControlArea.value?.name : 'none mapped by BMA (not proof of absence)'}.{' '}
                Rail station: {overlayState.o.transitStationDistance.state === 'present'
                  ? `${overlayState.o.transitStationDistance.value?.value} m ±${STATION_POINT_TOL_M} m (BMA station point)`
                  : `none within ${STATION_SEARCH_M} m`}.{' '}
                Aviation height limit: not checked (no open source; see the inputs table).
              </>
            )}
          </div>
        )}
        {envelope && <div data-testid="map-envelope">{envelopeLegend(envelope)}</div>}
        {selectedDesign && (
          <div data-testid="map-design">
            Design shown: {selectedDesign.label} (grey massing, purple = fire route).{' '}
            {basementSummary(selectedDesign) ?? 'No basement.'}
            {selectedDesign.basements.length > 0 && ' Dashed blue = basement outline at grade; see the section view for depth.'}
            {designGeo.skippedPlates > 0 && ` ${designGeo.skippedPlates} floor plates on another datum are not drawn.`}
          </div>
        )}
        {context && (
          <div data-testid="map-context-source">
            Context: {context.count} buildings, {BMA_BUILDINGS_ATTR}. Heights are estimates (storeys × {STOREY_HEIGHT_M} m ±{STOREY_HEIGHT_TOL_M} m per storey), not measured;{' '}
            {context.count - context.withStoreys} without a storey count are drawn as 1-storey stubs.
            {context.hiddenOnSite > 0 && ` ${context.hiddenOnSite} buildings recorded on the plot in 2008 are hidden.`}
            {context.onSite && ` On site: ${context.onSite}`}
            {newer
              ? ` Added from ${OSM_BUILDINGS_ATTR}: ${newer.count} footprints not in the 2008 layer (likely built since); ${newer.withHeight} with a height from OSM building:levels × ${STOREY_HEIGHT_M} m (tallest ${newer.maxHeight ?? '–'} m, an estimate); ${newer.count - newer.withHeight} with height unknown, drawn as flat dashed outlines.`
              : ' Towers built after 2008 are missing from this layer.'}
          </div>
        )}
        {overlay !== 'ok' && overlay !== 'loading' && <div className="gm-map__warn">{overlay}</div>}
        {errors.length > 0 && (
          <ul className="gm-map__errors" data-testid="map-geom-errors">
            {errors.map((e, i) => <li key={i}>{e.message}</li>)}
          </ul>
        )}
        {notice && <div className="gm-map__notice">{notice}</div>}
      </div>
    </div>
  );
}
