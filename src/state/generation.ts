import type { DesignInput, InterpretationSelection, SiteInput } from '../contracts/engine';
import { keepTowerIfMoreHomes } from '../engine/designs/towerChoice';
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
  /** 'base': every design but the maximum-yield option; 'tower': that option alone; absent: all in one run. */
  part?: 'base' | 'tower';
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
 *
 * With a `towerRunner`, the maximum-yield option is searched in its own worker at the same time: the
 * other designs are published as soon as they are ready, the option shows "Calculating…" until its
 * result arrives, and it is added only when it gives more homes than the best other design.
 */
export function createGenerationController(runner: GenerationRunner, debounceMs = DEBOUNCE_MS, towerRunner?: GenerationRunner) {
  const store = useFeasibility;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancel: (() => void) | null = null;
  let cancelTower: (() => void) | null = null;
  let token = 0;
  /** This run's published base result and the tower result; the tower joins once both exist. */
  let base: Extract<GenerationResult, { ok: true }> | null = null;
  let tower: GenerationResult | null = null;

  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    cancel?.();
    cancel = null;
    cancelTower?.();
    cancelTower = null;
    base = null;
    tower = null;
    token++;
  };

  /** Adds the maximum-yield option when it gives more homes than the best other design; otherwise notes why not. */
  const mergeTower = () => {
    if (!base || !tower) return;
    const s = store.getState();
    const t = tower;
    tower = null;
    if (!t.ok) {
      s.setGeneration({ tower: 'idle', notes: [...s.generation.notes, `Maximum-yield option could not be computed: ${t.message}`] });
      return;
    }
    const kept = keepTowerIfMoreHomes([...base.designs, ...t.designs]);
    const extra = t.designs.filter((d) => kept.designs.includes(d));
    if (extra.length) {
      const designs = [...base.designs, ...extra];
      if (base.views && t.views) {
        const views = [...base.views, ...t.views.filter((v) => extra.some((d) => d.id === v.id))];
        s.applyGeneratedDesigns(designs, views, [...(base.viewErrors ?? []), ...(t.viewErrors ?? [])]);
      } else s.setDesigns(designs);
    }
    s.setGeneration({ tower: 'idle', notes: [...s.generation.notes, ...t.notes, ...(kept.note ? [kept.note] : [])] });
  };

  const run = () => {
    timer = null;
    const st = store.getState();
    const site = toSiteInput(st.site);
    if (!site) {
      // No complete site: any design on screen cannot be valid for it.
      if (st.designs.length > 0) st.setDesigns([]);
      st.setGeneration({ status: 'idle', tower: 'idle', notes: ['Concept designs need a plot, zone and fronting road.'] });
      return;
    }
    const mine = ++token;
    base = null;
    tower = null;
    st.setGeneration({ status: 'updating', ...(towerRunner ? { tower: 'calculating' as const } : {}) });
    if (towerRunner) {
      cancelTower = towerRunner.run({ site, selection: st.interpretationSelection, part: 'tower' }, (r) => {
        if (mine !== token) return;
        cancelTower = null;
        tower = r;
        mergeTower();
      });
    }
    cancel = runner.run({ site, selection: st.interpretationSelection, ...(towerRunner ? { part: 'base' as const } : {}) }, (r) => {
      if (mine !== token) return;
      cancel = null;
      const s = store.getState();
      if (!r.ok) {
        s.setGeneration({ status: 'error', tower: 'idle', notes: [`The concept generator failed: ${r.message}`] });
        cancelTower?.();
        cancelTower = null;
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
      if (towerRunner) {
        base = r;
        mergeTower(); // the tower may already be done
      }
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

export function installGeneration(runner: GenerationRunner, debounceMs?: number, towerRunner?: GenerationRunner) {
  installed?.dispose();
  installed = createGenerationController(runner, debounceMs, towerRunner);
  return installed;
}

export function regenerateNow() {
  installed?.runNow();
}
