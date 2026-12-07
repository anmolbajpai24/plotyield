import type { DesignInput, InterpretationSelection, SiteInput } from '../contracts/engine';
import type { DesignView } from './designsView';
import { toSiteInput } from './engineAdapter';
import { useFeasibility } from './store';

export type GenerationResult =
  | { ok: true; stoppedEarly?: boolean; designs: DesignInput[]; notes: string[]; complete: boolean; unplaced: string[]; views?: DesignView[]; viewErrors?: string[] }
  | { ok: false; message: string };

/** What the generator needs: the complete site, and the user's interpretation choices for evaluating the designs. */
export interface GenerationRequest {
  site: SiteInput;
  selection: InterpretationSelection;
}

/** Runs the generator for one site. Returns a function that cancels the run. */
export interface GenerationRunner {
  run(req: GenerationRequest, done: (r: GenerationResult) => void): () => void;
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
  let held: GenerationResult | null = null;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    cancel?.();
    cancel = null;
    token++;
  };

  const finish = (r: GenerationResult) => {
    const s = store.getState();
    if (!r.ok) {
      s.setGeneration({ status: 'error', notes: [`The concept generator failed: ${r.message}`] });
      return;
    }
    // The worker evaluates the designs it generated; without it (tests) they are evaluated in place.
    if (r.views) s.applyGeneratedDesigns(r.designs, r.views, r.viewErrors ?? []);
    else s.setDesigns(r.designs);
    s.setGeneration({
      status: 'idle',
      stoppedEarly: r.stoppedEarly ?? false,
      runs: s.generation.runs + 1,
      notes: [
        ...r.notes,
        ...(r.complete ? [] : [`Not placed: ${r.unplaced.join('; ')}. Designs are incomplete.`]),
        ...(r.designs.length === 0 ? ['No concept design fits this site.'] : []),
      ],
    });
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
    cancel = runner.run({ site, selection: st.interpretationSelection }, (r) => {
      if (mine !== token) return;
      cancel = null;
      // A plot edit first regenerates provisionally from the previous map evidence while BMA layers
      // are rechecked. If that evidence is still loading, hold the finished result: publishing it as
      // final would claim freshness before the plot-dependent inputs are known.
      if (store.getState().plotContextPending) {
        held = r;
        return;
      }
      finish(r);
    });
  };

  const schedule = () => {
    if (!store.getState().autoGenerate) return;
    held = null;
    stop();
    const st = store.getState();
    if (st.designs.length > 0 || toSiteInput(st.site)) st.setGeneration({ status: 'updating' });
    timer = setTimeout(run, debounceMs);
  };

  const unsubscribe = store.subscribe((s, prev) => {
    if (s.site !== prev.site || s.interpretationSelection !== prev.interpretationSelection) {
      schedule();
      return;
    }
    // The evidence refresh ended without changing the inputs. A provisional result finished while
    // it was pending is now known to be for exactly this site and can be published.
    if (!s.plotContextPending && prev.plotContextPending && held) {
      const r = held;
      held = null;
      finish(r);
    }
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
