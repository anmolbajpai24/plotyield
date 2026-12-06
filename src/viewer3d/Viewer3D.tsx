import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeasibility } from '../state/store';
import { classifyOnPlot, loadContext, type ContextData } from './context';
import type { ViewKind, ViewerEngine, ViewerStats } from './engine';
import { buildSceneModel, signedArea, siteKeyOf } from './sceneModel';
import { IMAGERY_CREDIT } from './ground';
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
  const [explore, setExplore] = useState(() => typeof location !== 'undefined' && location.hash === '#explore');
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
  const imagery = plotSource !== 'user-entered';
  const options = { view, compare, primaryId, secondaryId, showEnvelope, showContext, sunDate, explore, imagery };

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
          engine.onStatsChange = () => setStats(engine.stats());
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
  }, [view, compare, primaryId, secondaryId, showEnvelope, showContext, sunDate, explore, imagery]);

  // Full-screen explore mode: the URL keeps it (#explore) so the view can be shared; Esc leaves it.
  useEffect(() => {
    const url = `${location.pathname}${location.search}${explore ? '#explore' : ''}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, '', url);
    document.documentElement.classList.toggle('v3d-exploring', explore);
    if (!explore) return;
    // Everything outside the full-screen viewer is covered, so take it out of the tab order.
    const inert: HTMLElement[] = [];
    for (let el = hostRef.current?.closest<HTMLElement>('[data-testid="v3d"]'); el?.parentElement; el = el.parentElement) {
      for (const sib of Array.from(el.parentElement.children) as HTMLElement[]) {
        if (sib !== el && !sib.inert) { sib.inert = true; inert.push(sib); }
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExplore(false);
      if (e.key !== 'Tab') return;
      // Wrap focus at the ends so Tab never leaves Explore.
      const root = hostRef.current?.closest<HTMLElement>('[data-testid="v3d"]');
      const els = Array.from(root?.querySelectorAll<HTMLElement>('.x-ui button, .x-ui select, .x-ui input') ?? []);
      if (!els.length) return;
      const first = els[0]!, last = els[els.length - 1]!;
      const at = document.activeElement;
      if (e.shiftKey ? at === first || !els.includes(at as HTMLElement) : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      for (const el of inert) el.inert = false;
    };
  }, [explore]);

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
  // Picking the view already shown re-frames it.
  const pickView = (v: ViewKind) => { if (v === view) engineRef.current?.applyView(); else setView(v); };
  const primary = model.designs.find((d) => d.id === primaryId) ?? null;
  const fact = (d: typeof primary, id: string) => d?.facts.find((f) => f.id === id)?.value.replace(' above site grade', '') ?? '–';
  const plotArea = model.plot ? Math.abs(signedArea(model.plot)) : 0;
  const siteName = context.site ?? (model.plot ? (plotSource === 'user-entered' ? 'Plot entered by coordinates' : 'Hand-drawn plot') : 'No plot yet');
  const sunText = stats ? (stats.sun.elevationDeg > 0 ? `sun ${stats.sun.elevationDeg.toFixed(0)}° up` : 'after dark') : '';

  return (
    <section className={`panel v3d${explore ? ' v3d--explore' : ''}`} aria-label="3D result viewer" data-testid="v3d">
      <div className="v3d-toolbar">
        <button type="button" className="v3d-explore-btn" data-testid="v3d-explore" onClick={() => setExplore(true)}>Explore in 3D ⤢</button>
        <div className="v3d-group" role="group" aria-label="Camera view">
          {(['aerial', 'street', 'orbit'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} data-testid={`v3d-view-${v}`} onClick={() => pickView(v)}>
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
        {!model.plot && <div className="v3d-empty">Pick a candidate or draw a plot to see it in 3D.</div>}
        {model.plot && generation === 'updating' && <div className="v3d-badge" data-testid="v3d-updating">Updating designs…</div>}
        {model.plot && generation === 'error' && <div className="v3d-badge v3d-badge--warn">Designs could not be updated for this plot; showing plot and envelope only.</div>}
        {error && <div className="v3d-empty" data-testid="v3d-error">{error}</div>}
        {explore && (
          <div className="x-ui" data-testid="x-ui">
            <header className="x-title">
              <h2>{siteName.replace(/^[A-C] · /, '')}</h2>
              <p>Bangkok · Y.10 condominium feasibility{plotArea > 0 && ` · plot ${Math.round(plotArea).toLocaleString('en-GB')} m²`}</p>
            </header>
            <nav className="x-glass x-views" aria-label="Camera view">
              {(['aerial', 'street', 'orbit'] as const).map((v, i) => (
                <button key={v} type="button" aria-pressed={view === v} data-testid={`x-view-${v}`} onClick={() => pickView(v)}>
                  <span>0{i + 1}</span>{v === 'aerial' ? 'Aerial' : v === 'street' ? 'Street' : 'Orbit'}
                </button>
              ))}
            </nav>
            <aside className="x-glass x-card" aria-label="Designs">
              <p className="x-kicker">Choose a design</p>
              <h3>{model.designs.length ? <>{model.designs.length} designs, <b>{fact(primary, 'units')} homes</b> in {titleOf(primaryId).replace(/^[A-Z] · /, '').toLowerCase()}</> : 'No designs for this plot yet'}</h3>
              <div className="x-chips">
                {model.designs.map((d) => (
                  <button key={d.id} type="button" aria-pressed={shown.includes(d.id)} data-testid={`x-design-${d.id}`} onClick={() => selectDesign(d.id)} title={d.label}>
                    {d.title.split(' · ')[0]} <small>{fact(d, 'storeys')} fl</small>
                  </button>
                ))}
                {model.designs.length >= 2 && (
                  <button type="button" className="x-compare" aria-pressed={compare} data-testid="x-compare" onClick={() => setCompare((c) => !c)}>Compare</button>
                )}
              </div>
              {primary && (
                <dl className="x-facts">
                  <div><dt>Height</dt><dd>{fact(primary, 'height')}</dd></div>
                  <div><dt>Storeys</dt><dd>{fact(primary, 'storeys')}</dd></div>
                  <div><dt>Floor area</dt><dd>{fact(primary, 'gfa')}</dd></div>
                  <div><dt>FAR</dt><dd>{fact(primary, 'far')}</dd></div>
                </dl>
              )}
              {primary && (
                <p className="x-rules">
                  <i className="x-dot x-dot--pass" />{primary.counts.Pass} pass <i className="x-dot x-dot--fail" />{primary.counts.Fail} fail{' '}
                  <i className="x-dot x-dot--cond" />{primary.counts.Conditional} conditional <i className="x-dot x-dot--unk" />{primary.counts.Unknown} unknown
                </p>
              )}
            </aside>
            <div className="x-glass x-bar" role="group" aria-label="Scene">
              <button type="button" aria-pressed={showEnvelope} onClick={() => setShowEnvelope((v) => !v)}>Envelope</button>
              <button type="button" aria-pressed={showContext} onClick={() => setShowContext((v) => !v)}>Neighbours</button>
              <span className="x-sep" />
              <select value={datePreset} onChange={(e) => setDatePreset(e.target.value)} aria-label="Sun date">
                {DATE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <input type="range" min={5.5} max={20} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-label="Time of day (Bangkok)" data-testid="x-hour" />
              <span className="x-time">{fmtHour(hour)} <small>{sunText}</small></span>
            </div>
            <button type="button" className="x-glass x-exit" data-testid="x-exit" onClick={() => setExplore(false)}>Edit plot ↩</button>
            <p className="x-credit">{stats?.imagery === 'ready' && `${IMAGERY_CREDIT} · `}Buildings: BMA 2008 (heights estimated) and OSM · Designs are massing studies</p>
          </div>
        )}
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
