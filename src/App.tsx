import { lazy, Suspense, useEffect, useState } from 'react';
import './styles/workspace.css';
import { useFeasibility } from './state/store';
import { ACTIVE_BUILDING_TYPE } from './state/site';
import { isTypeEvaluated } from './state/engineAdapter';
import { buildingTypeLabel } from './ui/BuildingTypeField';
import { OwnerSummary } from './ui/OwnerSummary';
import { DesignSwitcher } from './ui/DesignSwitcher';
import { WorkspaceDetails, type DetailTab } from './ui/WorkspaceDetails';
import { ModeSwitch, useWorkspaceMode } from './viewer3d/mode';

const MapView = lazy(() => import('./map').then((m) => ({ default: m.MapView })));
const Viewer3D = lazy(() => import('./viewer3d/Viewer3D'));

export function App() {
  const result = useFeasibility((s) => s.result);
  const buildingType = useFeasibility((s) => s.site.buildingType);
  const setBuildingType = useFeasibility((s) => s.setBuildingType);
  const stale = useFeasibility((s) => s.generation.status !== 'idle' && s.result.designs.length > 0);
  // Nothing drawn or picked yet: the page asks for exactly one thing.
  const cold = useFeasibility((s) => s.site.plot === null);
  const [detail, setDetail] = useState<DetailTab | null>(null);
  const mode = useWorkspaceMode();
  const [explored, setExplored] = useState(mode === 'explore');
  useEffect(() => {
    if (buildingType !== ACTIVE_BUILDING_TYPE) setBuildingType(buildingType);
  }, [buildingType, setBuildingType]);
  useEffect(() => {
    if (mode === 'explore') { setExplored(true); setDetail(null); }
  }, [mode]);
  return (
    <div className={cold ? 'app workspace is-cold' : 'app workspace'}>
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            Y.10
          </span>
          <div className="brand__copy">
            <h1>PlotYield</h1>
            <p className="tagline">
              What can you build on this plot? <span className="tagline__place">Bangkok Y.10 zoning, in 3D.</span>
            </p>
          </div>
        </div>
        <nav className="workspace-nav" aria-label="Workspace details">
          {(['site', 'summary'] as const).map((tab) => (
            <button
              key={tab}
              className="nav-button"
              aria-expanded={detail === tab}
              aria-controls="workspace-details"
              onClick={() => setDetail(detail === tab ? null : tab)}
            >
              {tab === 'site' ? 'Edit site' : 'Details'}
            </button>
          ))}
        </nav>
      </header>
      <main className="workspace-body">
        <OwnerSummary openDetail={setDetail} stale={stale} />
        <div className="workspace-result">
          <div className="result-bar">
            <div>
              <span className="eyebrow">SITE WORKSPACE</span>
              <strong>
                {result.designs.find((d) => d.id === result.selectedDesignId)?.label ??
                  (cold ? 'Pick a sample site or draw a plot on the map' : 'Explore the site')}
              </strong>
            </div>
            <ModeSwitch className="workspace-mode" />
          </div>
          <section className="viewport workspace-viewport" aria-label="Map and 3D view">
            <div className="map-stage">
              <Suspense
                fallback={
                  <p className="empty map-loading" data-testid="map-loading">
                    Loading the Bangkok map…
                  </p>
                }
              >
                <MapView />
              </Suspense>
            </div>
            {!isTypeEvaluated(buildingType) && (
              <div className="workspace-alert notice" data-testid="type-notice">
                <strong>Partial check for {buildingTypeLabel(buildingType)}</strong>
                <p>Not evaluated for this type: unencoded rules stay Unknown, never passing.</p>
              </div>
            )}
          </section>
          <div
            className={stale ? 'is-stale switcher-wrap' : 'switcher-wrap'}
            data-testid="design-results"
            data-stale={stale}
          >
            <DesignSwitcher openDetail={setDetail} />
          </div>
        </div>
        <WorkspaceDetails tab={detail} onTab={setDetail} onClose={() => setDetail(null)} />
      </main>
      <footer className="workspace-footer">
        <span>
          Early-stage feasibility · not a permit approval ·{' '}
          <button type="button" className="footer-link" onClick={() => setDetail('how')}>
            How this works
          </button>
        </span>
        <span>
          Live calculations <span data-testid="revision">#{result.revision}</span> ·{' '}
          <span data-testid="engine-state">{result.engine}</span> · contract{' '}
          <span data-testid="contract-version">{result.contractVersion}</span>
        </span>
      </footer>
      {explored && <Suspense fallback={null}><Viewer3D /></Suspense>}
    </div>
  );
}
