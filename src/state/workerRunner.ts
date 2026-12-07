import { rules } from '../engine';
import { lowerVariantPart } from '../engine/designs/generate';
import { evaluateDesigns } from './engineAdapter';
import type { GenerationRequest, GenerationResult } from './generation';
import type { GenerationRunner } from './generation';
import type { GeometryRunner } from './geometry';

type GenerationPart = 'base' | 'tower';

/**
 * Generation runner: the maximum-yield tower search is independent of the other concepts, so it
 * runs concurrently in a second module worker. Workers are reused after they finish; a superseded
 * run terminates both so stale CPU work does not compete with the newest edit.
 */
export function workerRunner(): GenerationRunner {
  const workers: Partial<Record<GenerationPart, Worker | null>> = { base: null, tower: null };

  const startPart = (req: GenerationRequest, part: GenerationPart, done: (r: GenerationResult) => void) => {
    let settled = false;
    const w = (workers[part] ??= new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' }));
    w.onmessage = (e) => {
      if (settled) return;
      settled = true;
      done(e.data);
    };
    w.onerror = (e) => {
      if (settled) return;
      settled = true;
      done({ ok: false, message: e.message || 'worker error' });
      w.terminate();
      if (workers[part] === w) workers[part] = null;
    };
    w.postMessage({ ...req, part });
    return () => {
      w.terminate();
      if (workers[part] === w) workers[part] = null;
    };
  };

  return {
    run(req, done) {
      let base: GenerationResult | null = null;
      let tower: GenerationResult | null = null;
      let finished = false;

      const merge = () => {
        if (finished || !base || !tower) return;
        finished = true;
        if (!base.ok) {
          done(base);
          return;
        }
        const towerPart: Extract<GenerationResult, { ok: true }> = tower.ok
          ? tower
          : { ok: true, designs: [], notes: [`Maximum-yield tower failed: ${tower.message}`], complete: true, unplaced: [], views: [], viewErrors: [] };
        const insertAt = base.designs[0]?.id === 'concept-C' ? 1 : 0;
        const designs = [...base.designs];
        designs.splice(insertAt, 0, ...towerPart.designs);
        let views = base.views;
        if (base.views && towerPart.views) {
          views = [...base.views];
          views.splice(Math.min(insertAt, views.length), 0, ...towerPart.views);
        }
        // The lower variant is a fallback across the whole design set, so it cannot be decided in
        // either independent worker. This final check is only rules evaluation/cloning (no search).
        const variantPart = lowerVariantPart(req.site, rules, designs, req.selection);
        const variantViews = variantPart.designs.length ? evaluateDesigns(req.site, variantPart.designs, req.selection) : { views: [], errors: [] };
        designs.push(...variantPart.designs);
        if (views) views.push(...variantViews.views);
        done({
          ok: true,
          stoppedEarly: base.stoppedEarly,
          designs,
          notes: [...base.notes, ...towerPart.notes, ...variantPart.notes],
          complete: base.complete,
          unplaced: base.unplaced,
          ...(views ? { views } : {}),
          viewErrors: [...(base.viewErrors ?? []), ...(towerPart.viewErrors ?? []), ...variantViews.errors],
        });
      };

      const cancelBase = startPart(req, 'base', (r) => { base = r; merge(); });
      const cancelTower = startPart(req, 'tower', (r) => { tower = r; merge(); });
      return () => {
        if (finished) return;
        finished = true;
        cancelBase();
        cancelTower();
      };
    },
  };
}

/** Envelope geometry runner: a long-lived worker, one job at a time. */
export function geometryWorkerRunner(): GeometryRunner {
  const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
  let current: ((r: Parameters<Parameters<GeometryRunner['run']>[1]>[0]) => void) | null = null;
  worker.onmessage = (e: MessageEvent<{ id: number; result: Parameters<Parameters<GeometryRunner['run']>[1]>[0] }>) => {
    const done = current;
    current = null;
    done?.(e.data.result);
  };
  worker.onerror = (e) => {
    const done = current;
    current = null;
    done?.({ ok: false, error: { message: e.message || 'geometry worker error' } });
  };
  let n = 0;
  return {
    run(job, done) {
      current = done;
      worker.postMessage({ id: ++n, input: job });
      return () => { current = null; };
    },
  };
}
