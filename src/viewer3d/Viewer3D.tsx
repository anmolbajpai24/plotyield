import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeasibility } from '../state/store';
import { classifyOnPlot, loadContext, type ContextData } from './context';
import type { ViewKind, ViewerEngine, ViewerStats } from './engine';
import { buildSceneModel, siteKeyOf } from './sceneModel';
import { bangkokDate, bangkokToday } from './sun';
import './viewer3d.css';

const EMPTY_CONTEXT: ContextData = { buildings: [], roads: [], notes: [] };
const NO_DESIGNS: never[] = [];
const DATE_PRESETS = [
  { id: 'today', label: 'Today' },
  { id: '03-21', label: '21 Mar' },
  { id: '06-21', label: '21 Jun' },
  { id: '12-21', label: '21 Dec' },
];

const fmtHour = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

declare global {
  interface Window {
    __viewer3d?: { stats: () => ViewerStats };
  }
}

export default function Viewer3D() {
  const frame = useFeasibility((s) => s.site.frame);
  const plot = useFeasibility((s) => s.site.plot);
  const roads = useFeasibility((s) => s.site.roads);
  const candidateId = useFeasibility((s) => s.selectedCandidateId);
  const plotSource = useFeasibility((s) => s.site.plotProvenance?.source ?? null);
  const envelope = useFeasibility((s) => s.result.envelope);
  const designs = useFeasibility((s) => s.result.designs);
  const selectedDesignId = useFeasibility((s) => s.result.selectedDesignId);
  const selectDesign = useFeasibility((s) => s.selectDesign);
  const generation = useFeasibility((s) => s.generation.status);

  // Designs on screen while the generator reruns belong to the site they were made for. Draw them
  // only while that is still the site in view; never place one site's designs on another plot.
  const currentKey = siteKeyOf(frame, plot);
  const fresh = useRef<{ key: string; designs: unknown } | null>(null);
  if (generation === 'idle' && designs !== fresh.current?.designs) fresh.current = { key: currentKey, designs };
  const designsForSite = fresh.current?.designs === designs && fresh.current.key === currentKey ? designs : NO_DESIGNS;
  const model = useMemo(
    () => buildSceneModel({ frame, plot, roads, envelope, designs: designsForSite, selectedDesignId }),
    [frame, plot, roads, envelope, designsForSite, selectedDesignId],
  );

  const [view, setView] = useState<ViewKind>('aerial');
  const [compare, setCompare] = useState(false);
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [showContext, setShowContext] = useState(true);
  const [datePreset, setDatePreset] = useState('today');
  const [hour, setHour] = useState(15.5);
  const [context, setContext] = useState<ContextData>(EMPTY_CONTEXT);
  const [contextState, setContextState] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<ViewerStats | null>(null);

  const shownContext = useMemo(() => {
    const buildings = classifyOnPlot(context.buildings, model.plot);
    return buildings === context.buildings ? context : { ...context, buildings };
  }, [context, model.plot]);

  const hostRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ViewerEngine | null>(null);

  const isoDate = datePreset === 'today' ? bangkokToday() : `${bangkokToday().slice(0, 4)}-${datePreset}`;
  const sunDate = useMemo(() => bangkokDate(isoDate, hour), [isoDate, hour]);
  const primaryId = model.selectedDesignId;
  const secondaryId = model.designs.find((d) => d.id !== primaryId)?.id ?? null;
  const options = { view, compare, primaryId, secondaryId, showEnvelope, showContext, sunDate };

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current, labels = labelsRef.current;
    if (!host || !labels) return;
    import('./engine')
      .then(({ ViewerEngine }) => {
        if (cancelled) return;
        try {
          const engine = new ViewerEngine(host, labels, options);
          engineRef.current = engine;
          window.__viewer3d = { stats: () => engine.stats() };
          engine.setModel(model);
          engine.setContext(shownContext);
          setStats(engine.stats());
        } catch (e) {
          setError(`3D view unavailable: ${e instanceof Error ? e.message : String(e)}. WebGL may be turned off in this browser.`);
        }
      })
      .catch((e) => setError(`3D view failed to load: ${String(e)}`));
    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
      delete window.__viewer3d;
    };
    // The engine is created once; later changes are pushed by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setModel(model);
    if (engineRef.current) setStats(engineRef.current.stats());
  }, [model]);

  useEffect(() => {
    engineRef.current?.setOptions(options);
    if (engineRef.current) setStats(engineRef.current.stats());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, compare, primaryId, secondaryId, showEnvelope, showContext, sunDate]);

  useEffect(() => {
    engineRef.current?.setContext(shownContext);
    if (engineRef.current) setStats(engineRef.current.stats());
  }, [shownContext]);

  // Neighbours and roads follow the site. A hand-drawn plot being dragged reloads once edits settle.
  const plotRing = model.plot;
  const siteKey = model.siteKey;
  useEffect(() => {
    if (!frame || !plotRing) {
      setContext(EMPTY_CONTEXT);
      setContextState('idle');
      return;
    }
    if (plotSource === 'user-entered') {
      // Coordinates typed by hand sit on a placeholder frame, not a real location: no surroundings.
      setContext({ ...EMPTY_CONTEXT, notes: ['Neighbours and roads are not shown for a plot entered by coordinates: it has no real map location.'] });
      setContextState('ready');
      return;
    }
    const ctl = new AbortController();
    setContextState('loading');
    const t = setTimeout(() => {
      loadContext({ candidateId, frame, plot: plotRing, centre: model.centre, signal: ctl.signal })
        .then((c) => {
          if (ctl.signal.aborted) return;
          setContext(c);
          setContextState('ready');
        })
        .catch(() => undefined);
    }, candidateId ? 0 : 600);
    return () => { clearTimeout(t); ctl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, candidateId, plotSource]);

  const estimatedCount = shownContext.buildings.filter((b) => b.estimated).length;
  const onPlotCount = shownContext.buildings.filter((b) => b.onPlot).length;
  const shown = compare && secondaryId ? [primaryId, secondaryId] : [primaryId];
  const titleOf = (id: string | null) => model.designs.find((d) => d.id === id)?.title ?? '';

  return (
    <section className="panel v3d" aria-label="3D result viewer" data-testid="v3d">
      <div className="v3d-toolbar">
        <div className="v3d-group" role="group" aria-label="Camera view">
          {(['aerial', 'street', 'orbit'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} data-testid={`v3d-view-${v}`} onClick={() => { setView(v); engineRef.current?.applyView(); }}>
              {v === 'aerial' ? 'Aerial' : v === 'street' ? 'Street' : 'Orbit'}
            </button>
          ))}
        </div>
        <div className="v3d-group" role="group" aria-label="Design">
          {model.designs.map((d) => (
            <button key={d.id} type="button" aria-pressed={shown.includes(d.id)} data-testid={`v3d-design-${d.id}`} onClick={() => selectDesign(d.id)} title={d.label}>
              {d.title}
            </button>
          ))}
          <button type="button" aria-pressed={compare} disabled={model.designs.length < 2} data-testid="v3d-compare" onClick={() => setCompare((c) => !c)}>
            Compare two
          </button>
        </div>
        <label className="v3d-check"><input type="checkbox" checked={showEnvelope} onChange={(e) => setShowEnvelope(e.target.checked)} data-testid="v3d-envelope" /> Allowed envelope</label>
        <label className="v3d-check"><input type="checkbox" checked={showContext} onChange={(e) => setShowContext(e.target.checked)} data-testid="v3d-context" /> Neighbours</label>
        <div className="v3d-group v3d-sun">
          <select value={datePreset} onChange={(e) => setDatePreset(e.target.value)} data-testid="v3d-date" aria-label="Sun date">
            {DATE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <input type="range" min={6} max={18.5} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} data-testid="v3d-hour" aria-label="Time of day (Bangkok)" />
          <span className="v3d-time">{fmtHour(hour)}</span>
        </div>
      </div>
      <div className="v3d-stage">
        <div className="v3d-canvas" ref={hostRef} data-testid="v3d-canvas" />
        <div className="v3d-labels" ref={labelsRef} />
        {compare && secondaryId && (
          <div className="v3d-compare-tags">
            <span>{titleOf(primaryId)}</span>
            <span>{titleOf(secondaryId)}</span>
          </div>
        )}
        {!model.plot && <div className="v3d-empty">Pick a candidate or draw a plot to see it in 3D.</div>}
        {model.plot && generation === 'updating' && <div className="v3d-badge" data-testid="v3d-updating">Updating designs…</div>}
        {model.plot && generation === 'error' && <div className="v3d-badge v3d-badge--warn">Designs could not be updated for this plot; showing plot and envelope only.</div>}
        {error && <div className="v3d-empty" data-testid="v3d-error">{error}</div>}
      </div>
      <p className="v3d-footer muted" data-testid="v3d-status">
        {contextState === 'loading' && 'Loading neighbours and roads… '}
        {contextState === 'ready' && (
          <>
            Neighbours: {context.buildings.length} buildings ({estimatedCount} with height estimated from BMA 2008 storey counts × 3 m). Roads: {context.roads.length} BMA segments at recorded right-of-way width.{' '}
            {onPlotCount > 0 && `${onPlotCount} structures recorded on the plot are drawn as red ghosts (the designs assume they are cleared). `}
          </>
        )}
        {stats && (
          <>
            Sun {fmtHour(hour)} on {isoDate}: {stats.sun.elevationDeg > 0 ? `elevation ${stats.sun.elevationDeg.toFixed(0)}°, azimuth ${stats.sun.azimuthDeg.toFixed(0)}°` : 'below the horizon'}. Basements are not drawn (see the section view).{' '}
          </>
        )}
        {context.notes.join(' ')}
      </p>
    </section>
  );
}
