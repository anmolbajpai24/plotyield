import { useFeasibility } from './state/store';
import { InputsPanel } from './ui/InputsPanel';
import { Checklist } from './ui/Checklist';
import { Disclosures } from './ui/Disclosures';
import { EnvelopePanel } from './ui/EnvelopePanel';
import { AreasPanel } from './ui/AreasPanel';
import { DesignComparison } from './ui/DesignComparison';
import { SectionView } from './ui/SectionView';
import { DesignConditions } from './ui/DesignConditions';
import { lazy, Suspense, useEffect, useState } from 'react';
import { ModeSwitch, useWorkspaceMode } from './viewer3d/mode';

// The map (MapLibre) is the largest piece; the rest of the page does not wait for it.
const MapView = lazy(() => import('./map').then((m) => ({ default: m.MapView })));
import { isTypeEvaluated } from './state/engineAdapter';
import { buildingTypeLabel } from './ui/BuildingTypeField';

const Viewer3D = lazy(() => import('./viewer3d/Viewer3D'));

export function App() {
  const result = useFeasibility((s) => s.result);
  const buildingType = useFeasibility((s) => s.site.buildingType);
  // Designs from a previous site stay visible while regenerating, but greyed and never pass-styled.
  const stale = useFeasibility((s) => s.generation.status !== 'idle' && s.result.designs.length > 0);
  const selectedDesign = result.designs.find((d) => d.id === result.selectedDesignId) ?? null;
  const emptyMessage =
    result.engine === 'pending'
      ? `No rule results yet: the rules engine is not connected (contract ${result.contractVersion}).`
      : 'No rules apply to the current inputs.';
  // The 3D viewer loads the first time Explore 3D opens and then stays mounted, so switching back is instant.
  const mode = useWorkspaceMode();
  const [explored, setExplored] = useState(mode === 'explore');
  useEffect(() => { if (mode === 'explore') setExplored(true); }, [mode]);

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>Bangkok Y.10 Condo Feasibility</h1>
          <p className="muted">Zoning envelope and rule checklist for a condominium on a Y.10 plot.</p>
        </div>
        <ModeSwitch />
        <dl className="meta">
          <div><dt>Rules contract</dt><dd data-testid="contract-version">{result.contractVersion}</dd></div>
          <div><dt>Engine</dt><dd data-testid="engine-state">{result.engine}</dd></div>
          <div><dt>Recalculation</dt><dd data-testid="revision">#{result.revision}</dd></div>
        </dl>
      </header>
      <main className="layout">
        <InputsPanel />
        <div className="stage">
          <section className="panel viewport" aria-label="Map and 3D view">
            <Suspense fallback={<p className="empty" data-testid="map-loading">Loading the map…</p>}>
              <MapView />
            </Suspense>
          </section>
          {!isTypeEvaluated(buildingType) && (
            <section className="panel notice" aria-label="Partial check" data-testid="type-notice">
              <h2>Partial check for {buildingTypeLabel(buildingType)}</h2>
              <p>
                The rule set is written for condominiums. Rules not encoded for this type are marked “Not evaluated for this
                type” and stay Unknown; they are never shown as passing.
              </p>
            </section>
          )}
          {result.inputErrors.length > 0 && (
            <section className="panel notice" aria-label="Input problems" data-testid="input-errors">
              <h2>Before results can be computed</h2>
              <ul>{result.inputErrors.map((e) => <li key={e}>{e}</li>)}</ul>
            </section>
          )}
          <EnvelopePanel />
          <Disclosures items={result.disclosures} />
          <div className={stale ? 'is-stale' : undefined} data-testid="design-results" data-stale={stale}>
            <DesignComparison />
            <SectionView />
            <DesignConditions />
            <Checklist
              rows={result.checklist}
              emptyMessage={emptyMessage}
              title={selectedDesign ? `Rule checklist: ${selectedDesign.label}` : 'Rule checklist'}
            />
            <AreasPanel values={selectedDesign?.evaluation.areas ?? []} designLabel={selectedDesign?.label ?? null} />
          </div>
        </div>
      </main>
      {explored && (
        <Suspense fallback={null}>
          <Viewer3D />
        </Suspense>
      )}
    </div>
  );
}
