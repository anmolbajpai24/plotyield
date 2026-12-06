import type { DesignInput, SiteInput } from '../contracts/engine';
import { toSiteInput } from './engineAdapter';
import { useFeasibility } from './store';

export type GenerationResult =
  | { ok: true; designs: DesignInput[]; notes: string[]; complete: boolean; unplaced: string[] }
  | { ok: false; message: string };

/** Runs the generator for one site. Returns a function that cancels the run. */
export interface GenerationRunner {
  run(site: SiteInput, done: (r: GenerationResult) => void): () => void;
}

export const DEBOUNCE_MS = 400;

/**
 * Keeps the concept designs in step with the site. Any change to the site (plot, roads, zone, datums,
 * overlays, building type) or the interpretation selection marks the designs as updating at once,
 * and regenerates them once edits have settled for DEBOUNCE_MS. A newer edit cancels the run in flight,
 * so a result for an old site is never applied.
 */
export function createGenerationController(runner: GenerationRunner, debounceMs = DEBOUNCE_MS) {
  const store = useFeasibility;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancel: (() => void) | null = null;
  let token = 0;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    cancel?.();
    cancel = null;
    token++;
  };

  const run = () => {
    timer = null;
    const st = store.getState();
    const site = toSiteInput(st.site);
    if (!site) {
      // No complete site: any design on screen cannot be valid for it.
      if (st.designs.length > 0) st.setDesigns([]);
      st.setGeneration({ status: 'idle', notes: ['Concept designs need a plot, zone and fronting road.'] });
      return;
    }
    const mine = ++token;
    st.setGeneration({ status: 'updating' });
    cancel = runner.run(site, (r) => {
      if (mine !== token) return;
      cancel = null;
      const s = store.getState();
      if (!r.ok) {
        s.setGeneration({ status: 'error', notes: [`The concept generator failed: ${r.message}`] });
        return;
      }
      s.setDesigns(r.designs);
      s.setGeneration({
        status: 'idle',
        runs: s.generation.runs + 1,
        notes: [
          ...r.notes,
          ...(r.complete ? [] : [`Not placed: ${r.unplaced.join('; ')}. Designs are incomplete.`]),
          ...(r.designs.length === 0 ? ['No concept design fits this site.'] : []),
        ],
      });
    });
  };

  const schedule = () => {
    if (!store.getState().autoGenerate) return;
    stop();
    const st = store.getState();
    if (st.designs.length > 0 || toSiteInput(st.site)) st.setGeneration({ status: 'updating' });
    timer = setTimeout(run, debounceMs);
  };

  const unsubscribe = store.subscribe((s, prev) => {
    if (s.site !== prev.site || s.interpretationSelection !== prev.interpretationSelection) schedule();
  });

  return {
    /** Regenerate now, without waiting for edits to settle. */
    runNow() {
      stop();
      run();
    },
    dispose() {
      stop();
      unsubscribe();
    },
  };
}

type Controller = ReturnType<typeof createGenerationController>;
let installed: Controller | null = null;

export function installGeneration(runner: GenerationRunner, debounceMs?: number) {
  installed?.dispose();
  installed = createGenerationController(runner, debounceMs);
  return installed;
}

export function regenerateNow() {
  installed?.runNow();
}
