import { lazy, Suspense, useState } from 'react';
import './styles/workspace.css';
import { useFeasibility } from './state/store';
import { isTypeEvaluated } from './state/engineAdapter';
import { buildingTypeLabel } from './ui/BuildingTypeField';
import { SectionView } from './ui/SectionView';
import { OwnerSummary } from './ui/OwnerSummary';
import { DesignSwitcher } from './ui/DesignSwitcher';
import { WorkspaceDetails, type DetailTab } from './ui/WorkspaceDetails';

const MapView = lazy(() => import('./map').then((m) => ({ default: m.MapView })));

export function App() {
  const result = useFeasibility((s) => s.result);
  const buildingType = useFeasibility((s) => s.site.buildingType);
  const stale = useFeasibility((s) => s.generation.status !== 'idle' && s.result.designs.length > 0);
  const [detail, setDetail] = useState<DetailTab | null>(null);
  const [view, setView] = useState<'map' | 'section'>('map');
  return (
    <div className="app workspace">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            Y.10
          </span>
          <div>
            <h1>Bangkok Y.10 Condo Feasibility</h1>
            <p className="muted">A clearer view of your plot’s potential.</p>
          </div>
        </div>
        <nav className="workspace-nav" aria-label="Workspace details">
          {(['site', 'rules', 'sources', 'activity'] as const).map((tab) => (
            <button
              key={tab}
              className="nav-button"
              aria-expanded={detail === tab}
              aria-controls="workspace-details"
              onClick={() => setDetail(detail === tab ? null : tab)}
            >
              {tab === 'site'
                ? 'Edit site'
                : tab === 'rules'
                  ? 'Rules & limits'
                  : tab === 'sources'
                    ? 'Sources'
                    : 'Activity'}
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
                {result.designs.find((d) => d.id === result.selectedDesignId)?.label ?? 'Explore the site'}
              </strong>
            </div>
            <div className="view-switch" role="group" aria-label="Result view">
              <button aria-pressed={view === 'map'} onClick={() => setView('map')}>
                Map & massing
              </button>
              <button aria-pressed={view === 'section'} onClick={() => setView('section')}>
                Section
              </button>
            </div>
          </div>
          <section className="viewport workspace-viewport" aria-label="Map and 3D view">
            <div
              className={`map-stage${view === 'map' ? '' : ' map-stage--hidden'}`}
              aria-hidden={view !== 'map'}
            >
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
            <div className={stale ? 'section-stage is-stale' : 'section-stage'} hidden={view !== 'section'}>
              {result.designs.length ? (
                <SectionView />
              ) : (
                <div className="section-placeholder">
                  <span className="eyebrow">SECTION VIEW</span>
                  <h2>Your building, above and below ground.</h2>
                  <p>Choose a sample site or draw a plot to generate designs and see their section.</p>
                  <button className="button" onClick={() => setView('map')}>
                    Back to the map
                  </button>
                </div>
              )}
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
        <WorkspaceDetails
          tab={detail}
          onTab={setDetail}
          onClose={() => setDetail(null)}
          onLocate={() => {
            setView('map');
            setDetail(null);
          }}
        />
      </main>
      <footer className="workspace-footer">
        <span>Early-stage feasibility · not a permit approval</span>
        <span>
          Live calculations <span data-testid="revision">#{result.revision}</span> ·{' '}
          <span data-testid="engine-state">{result.engine}</span> · contract{' '}
          <span data-testid="contract-version">{result.contractVersion}</span>
        </span>
      </footer>
    </div>
  );
}
