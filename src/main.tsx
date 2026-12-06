import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/app.css';
import { useFeasibility } from './state/store';
import { installGeneration } from './state/generation';
import { workerRunner } from './state/workerRunner';

// Test hook: the e2e golden-fixture check loads a known site and design through the store, the same
// actions the map and inputs use. It holds no secrets and grants nothing the page cannot already do.
(window as unknown as { __feasibility: typeof useFeasibility }).__feasibility = useFeasibility;

// Concept designs regenerate in a Web Worker whenever the site changes (not installed in unit tests).
installGeneration(workerRunner());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
