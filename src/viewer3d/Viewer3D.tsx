import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeasibility } from '../state/store';
import { classifyOnPlot, loadContext, type ContextData } from './context';
import type { ViewKind, ViewerEngine, ViewerStats } from './engine';
import { buildSceneModel, signedArea, siteKeyOf } from './sceneModel';
import { IMAGERY_CREDIT } from './ground';
import { bangkokDate, bangkokToday } from './sun';
import { ModeSwitch, setWorkspaceMode, useWorkspaceMode } from './mode';
import { Checklist } from '../ui/Checklist';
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
  const zone = useFeasibility((s) => s.site.zone);
  const zoneLabel = !zone ? 'zone not checked' : zone.code === null ? 'outside Y.10' : zone.code;
  const envelope = useFeasibility((s) => s.result.envelope);
  const designs = useFeasibility((s) => s.result.designs);
  const selectedDesignId = useFeasibility((s) => s.result.selectedDesignId);
  const selectDesign = useFeasibility((s) => s.selectDesign);
  const generation = useFeasibility((s) => s.generation.status);
  const checklist = useFeasibility((s) => s.result.checklist);
  const plotErrors = useFeasibility((s) => s.result.plotErrors);
  const setEnvelopeVisible = useFeasibility((s) => s.setEnvelopeLayerVisible);
  const restoreEnvelope = useFeasibility((s) => s.showAllEnvelopeLayers);

  // Designs on screen while the generator reruns belong to the site they were made for. Draw them
  // only while that is still the site in view; never place one site's designs on another plot.
  const currentKey = siteKeyOf(frame, plot);
  const fresh = useRef<{ key: string; designs: unknown } | null>(null);
  if (generation === 'idle' && designs !== fresh.current?.designs) fresh.current = { key: currentKey, designs };
  const designsForSite = fresh.current?.designs === designs && fresh.current.key === currentKey ? designs : NO_DESIGNS;
  const model = useMemo(
    () => buildSceneModel({ frame, plot, roads, envelope, designs: designsForSite, selectedDesignId, plotErrors }),
    [frame, plot, roads, envelope, designsForSite, selectedDesignId, plotErrors],
  );

  const [view, setView] = useState<ViewKind>('aerial');
  const explore = useWorkspaceMode() === 'explore';
  const [panel, setPanel] = useState<'none' | 'layers' | 'checklist'>('none');
  const panelRef = useRef(panel);
  panelRef.current = panel;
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

  // Explore 3D covers the page: lock scrolling and keep keyboard focus inside it. Esc closes a panel, then leaves.
  useEffect(() => {
    document.documentElement.classList.toggle('v3d-exploring', explore);
    if (!explore) { setPanel('none'); return; }
    // Everything outside the full-screen viewer is covered, so take it out of the tab order.
    const inert: HTMLElement[] = [];
    for (let el = hostRef.current?.closest<HTMLElement>('[data-testid="v3d"]'); el?.parentElement; el = el.parentElement) {
      for (const sib of Array.from(el.parentElement.children) as HTMLElement[]) {
        if (sib !== el && !sib.inert) { sib.inert = true; inert.push(sib); }
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (panelRef.current !== 'none') setPanel('none');
        else setWorkspaceMode('edit');
      }
      if (e.key !== 'Tab') return;
      // Wrap focus at the ends so Tab never leaves Explore.
      const root = hostRef.current?.closest<HTMLElement>('[data-testid="v3d"]');
      const els = Array.from(root?.querySelectorAll<HTMLElement>('.x-ui button, .x-ui select, .x-ui input, .x-ui summary') ?? []).filter((el) => !el.closest('[inert]'));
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
      document.documentElement.classList.remove('v3d-exploring');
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

  const storeyCount = shownContext.buildings.filter((b) => b.heightBasis === 'storeys-times-three' && b.source === 'bma-2008').length;
  const osmStoreyCount = shownContext.buildings.filter((b) => b.heightBasis === 'storeys-times-three' && b.source === 'osm').length;
  const placeholderCount = shownContext.buildings.filter((b) => b.heightBasis === 'placeholder').length;
  const recordedHeightCount = shownContext.buildings.filter((b) => b.heightBasis === 'recorded-height').length;
  const fallbackRoadCount = context.roads.filter((r) => !r.widthKnown).length;
  const onPlotCount = shownContext.buildings.filter((b) => b.onPlot).length;
  const shown = compare && secondaryId ? [primaryId, secondaryId] : [primaryId];
  // Picking the view already shown re-frames it.
  const pickView = (v: ViewKind) => { if (v === view) engineRef.current?.applyView(); else setView(v); };
  const primary = model.designs.find((d) => d.id === primaryId) ?? null;
  const fact = (d: typeof primary, id: string) => d?.facts.find((f) => f.id === id)?.value.replace(' above site grade', '') ?? '–';
  const plotArea = model.plot ? Math.abs(signedArea(model.plot)) : 0;
  const siteName = context.site ?? (model.plot ? (plotSource === 'user-entered' ? 'Plot entered by coordinates' : 'Hand-drawn plot') : 'No plot yet');
  const sunText = stats ? (stats.sun.elevationDeg > 0 ? `sun ${stats.sun.elevationDeg.toFixed(0)}° up` : 'after dark') : '';

  const togglePanel = (p: typeof panel) => setPanel((cur) => (cur === p ? 'none' : p));
  const views = (['aerial', 'street', 'orbit'] as const).map((v) => (
    <button key={v} type="button" aria-pressed={view === v} data-testid={`v3d-view-${v}`} onClick={() => pickView(v)}>
      {v === 'aerial' ? 'Aerial' : v === 'street' ? 'Street' : 'Orbit'}
    </button>
  ));

  return (
    <section className={`v3d${explore ? ' v3d--explore' : ' v3d--hidden'}`} aria-label="Explore 3D" data-testid="v3d" hidden={!explore}>
      <div className="v3d-stage">
        <div className="v3d-canvas" ref={hostRef} data-testid="v3d-canvas" />
        <div className="v3d-labels" ref={labelsRef} />
        {!model.plot && !model.plotErrors.length && <div className="v3d-empty">Pick a candidate or draw a plot in Edit plot to see it in 3D.</div>}
        {!!model.plotErrors.length && <div className="v3d-empty" role="alert" data-testid="v3d-plot-error">{model.plotErrors.join(' ')} Correct the boundary in Edit plot.</div>}
        {error && <div className="v3d-empty" data-testid="v3d-error">{error}</div>}
        <div className={`x-ui${panel !== 'none' ? ' x-ui--sheet' : ''}`} data-testid="x-ui">
          <header className="x-glass x-top">
            <div className="x-site">
              <b>{siteName.replace(/^[A-C] · /, '')}</b>
              {plotArea > 0 && <span>Plot {Math.round(plotArea).toLocaleString('en-GB')} m² · {zoneLabel}</span>}
            </div>
            <ModeSwitch testIdPrefix="x-mode" className="x-mode" />
            <nav className="x-views" aria-label="Camera view">{views}</nav>
          </header>
          <div className="x-warnings" role="status">
            {envelope?.pending && <div className="x-glass x-badge" data-testid="v3d-envelope-pending">Updating the envelope… Previous geometry shown.</div>}
            {model.plot && generation === 'updating' && <div className="x-glass x-badge" data-testid="v3d-updating">Updating designs…</div>}
            {model.plot && generation === 'error' && <div className="x-glass x-badge x-badge--warn">Designs could not be updated for this plot; showing the plot and envelope only.</div>}
            {model.plot && model.disabledRuleIds.length > 0 && <div className="x-glass x-badge x-badge--warn" data-testid="v3d-envelope-warning">Relaxed envelope — {model.disabledRuleIds.join(', ')} excluded. Not the all-rules allowed envelope.</div>}
          </div>

          <aside className="x-glass x-card" aria-label="Design">
            {model.designs.length ? (
              <div className="x-chips">
                {model.designs.map((d) => (
                  <button key={d.id} type="button" aria-pressed={shown.includes(d.id)} data-testid={`v3d-design-${d.id}`} onClick={() => selectDesign(d.id)} title={d.label}>
                    {d.title.split(' · ')[0]} <small>{fact(d, 'storeys')} fl</small>
                  </button>
                ))}
                {model.designs.length >= 2 && (
                  <button type="button" className="x-compare" aria-pressed={compare} data-testid="v3d-compare" onClick={() => setCompare((c) => !c)}>Compare two</button>
                )}
              </div>
            ) : (
              <p className="x-none">{model.plot ? 'No designs for this plot yet.' : 'No plot yet.'}</p>
            )}
            <p className="x-card-site">{siteName.replace(/^[A-C] · /, '')}{plotArea > 0 && ` · Plot ${Math.round(plotArea).toLocaleString('en-GB')} m² · ${zoneLabel}`}</p>
            {primary && <p className="x-name" data-testid="x-name">{primary.title}</p>}
            {primary && (
              <dl className="x-facts" data-testid="x-facts">
                <div><dt>Height</dt><dd>{fact(primary, 'height')}</dd></div>
                <div><dt>Storeys</dt><dd>{fact(primary, 'storeys')}</dd></div>
                <div><dt>Floor area</dt><dd>{fact(primary, 'gfa')}</dd></div>
                <div><dt>FAR</dt><dd>{fact(primary, 'far')}</dd></div>
              </dl>
            )}
            {primary && (
              <button type="button" className="x-rules" aria-expanded={panel === 'checklist'} data-testid="x-checklist-open" onClick={() => togglePanel('checklist')}>
                <span><i className="x-dot x-dot--pass" />{primary.counts.Pass} pass</span>
                <span><i className="x-dot x-dot--fail" />{primary.counts.Fail} fail</span>
                <span><i className="x-dot x-dot--cond" />{primary.counts.Conditional} conditional</span>
                <span><i className="x-dot x-dot--unk" />{primary.counts.Unknown} unknown</span>
                <b>Rule checklist ›</b>
              </button>
            )}
          </aside>

          <div className="x-glass x-sun" role="group" aria-label="Sun and layers">
            <input type="range" min={5.5} max={20} step={0.25} value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-label="Time of day (Bangkok)" data-testid="v3d-hour" />
            <span className="x-time">{fmtHour(hour)} <small>{sunText}</small></span>
            <button type="button" className="x-more" aria-expanded={panel === 'layers'} data-testid="x-layers-open" onClick={() => togglePanel('layers')}>Layers</button>
          </div>
          {panel === 'layers' && (
            <div className="x-glass x-pop" role="dialog" aria-label="Layers and sun date" data-testid="x-layers">
              <label>Sun date
                <select value={datePreset} onChange={(e) => setDatePreset(e.target.value)} data-testid="v3d-date">
                  {DATE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <label><input type="checkbox" checked={showEnvelope} onChange={(e) => setShowEnvelope(e.target.checked)} data-testid="v3d-envelope" /> {model.disabledRuleIds.length ? 'Relaxed envelope' : 'Allowed envelope'}</label>
              <label><input type="checkbox" checked={showContext} onChange={(e) => setShowContext(e.target.checked)} data-testid="v3d-context" /> Neighbours and roads</label>
              {envelope && <fieldset className="x-env-rules">
                <legend>Inspect rule effects</legend>
                <p>Picture only: hiding a constraint shows a relaxed comparison. Designs and checklists still use every rule.</p>
                <button type="button" onClick={restoreEnvelope} data-testid="v3d-reset-constraints">Restore all rules</button>
                {envelope.constraints.filter((c) => !c.partOf && c.kind !== 'opening').map((c) => <label key={c.id}>
                  <input type="checkbox" checked={c.visible} onChange={(e) => setEnvelopeVisible(c.id, e.target.checked)} data-testid={`v3d-constraint-${c.id}`} />
                  <span>{c.label}<small>{c.removedUnique_m3 === null ? 'Geometric effect not available' : `${Math.round(c.removedUnique_m3).toLocaleString('en-GB')} m³ unique reduction`}</small></span>
                </label>)}
                <p data-testid="v3d-envelope-volume">Geometric space: {envelope.pending ? 'Updating…' : envelope.envelopeVolume_m3 === null ? 'Not available — see rule notes in Details' : `${Math.round(envelope.envelopeVolume_m3).toLocaleString('en-GB')} m³`}</p>
                <p>Overlapping rules can add no further cut. FAR, OSR, parking and other design-dependent checks are not independent 3D cuts; see the rule checklist.</p>
              </fieldset>}
              <p data-testid="v3d-status">
                {contextState === 'loading' && 'Loading neighbours and roads… '}
                {contextState === 'ready' && (
                  <>
                    {context.buildings.length} context buildings: {recordedHeightCount} with OSM-provided heights, {storeyCount} estimated from BMA 2008 storeys × 3 m, {osmStoreyCount} estimated from OSM storeys × 3 m, {placeholderCount} with unknown heights drawn as 3 m placeholders (not surveyed).{' '}
                    {context.roads.length} BMA road segments: {context.roads.length - fallbackRoadCount} with recorded widths, {fallbackRoadCount} with unknown widths drawn using a 6 m placeholder.{' '}
                    {onPlotCount > 0 && `${onPlotCount} structures recorded on the plot are drawn as red ghosts (the designs assume they are cleared). `}
                  </>
                )}
                {stats && `Sun on ${isoDate}: ${stats.sun.elevationDeg > 0 ? `elevation ${stats.sun.elevationDeg.toFixed(0)}°, azimuth ${stats.sun.azimuthDeg.toFixed(0)}°` : 'below the horizon'}. `}
                Basements are not drawn; see the section view in Edit plot. {context.notes.join(' ')}
              </p>
            </div>
          )}
          {panel === 'checklist' && (
            <aside className="x-sheet" aria-label="Rule checklist" data-testid="x-checklist">
              <button type="button" className="x-sheet-close" onClick={() => setPanel('none')} aria-label="Close the rule checklist">×</button>
              <Checklist rows={checklist} emptyMessage="No rule results for this design yet." title={primary ? `Rule checklist: ${primary.label}` : 'Rule checklist'} />
            </aside>
          )}
          <p className="x-credit">{stats?.imagery === 'ready' && `${IMAGERY_CREDIT} · `}Buildings: BMA 2008 (heights estimated) and OSM · Designs are massing studies</p>
        </div>
      </div>
    </section>
  );
}
