import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';

// The shell paints first. The app, the rules engine and the workers load after it, so a slow phone or
// network shows the page straight away instead of a blank screen.
const root = createRoot(document.getElementById('root')!);
root.render(
  <div className="app">
    <header className="topbar">
      <div>
        <h1>PlotYield</h1>
        <p className="muted">What can you build on this plot? Bangkok Y.10 zoning, in 3D.</p>
        <p className="muted" data-testid="shell-loading">Loading the rules engine…</p>
      </div>
    </header>
  </div>,
);

void Promise.all([
  import('./App'),
  import('./state/store'),
  import('./state/generation'),
  import('./state/geometry'),
  import('./state/workerRunner'),
]).then(([{ App }, { useFeasibility }, generation, geometry, runners]) => {
  // Test hook: the e2e golden-fixture check loads a known site and design through the store, the same
  // actions the map and inputs use. It holds no secrets and grants nothing the page cannot already do.
  (window as unknown as { __feasibility: typeof useFeasibility }).__feasibility = useFeasibility;
  // Concept designs regenerate in a Web Worker whenever the site changes (not installed in unit tests),
  // and the envelope geometry is computed in a second one.
  // The maximum-yield search runs in its own worker, so the other designs update without waiting for it.
  generation.installGeneration(runners.workerRunner(), undefined, runners.workerRunner());
  geometry.installGeometry(runners.geometryWorkerRunner());
  // From here the heavy work (designs, envelope geometry) runs in workers and the store shows pending results.
  useFeasibility.getState().setAsyncEvaluation(true);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
