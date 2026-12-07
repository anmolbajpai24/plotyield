import { generateConcepts, maximumYieldTowerPart } from '../engine/designs/generate';
import { rules } from '../engine';
// A longer budget than rules' default (2 s): the search must not stop early just because this machine is
// slow, which would make the showcase look different from one laptop to the next. Runs in a worker.
const GENERATION_BUDGET_MS = 6000;
import type { GenerationRequest, GenerationResult } from './generation';
import { effectiveSelection, evaluateDesigns } from './engineAdapter';

// Runs the concept generator off the main thread so the map and inputs stay responsive.
// part 'base': every design except the maximum-yield option; part 'tower': that option alone (its own
// worker, so the other designs never wait for it); no part: everything in one run.
self.onmessage = (e: MessageEvent<GenerationRequest>) => {
  let out: GenerationResult;
  try {
    if (e.data.part === 'tower') {
      const t = maximumYieldTowerPart(e.data.site, rules, effectiveSelection(e.data.selection));
      const ev = evaluateDesigns(e.data.site, t.designs, e.data.selection);
      out = { ok: true, stoppedEarly: false, designs: t.designs, notes: t.notes, complete: true, unplaced: [], views: ev.views, viewErrors: ev.errors };
    } else {
      const c = generateConcepts(e.data.site, rules, effectiveSelection(e.data.selection), GENERATION_BUDGET_MS,
        e.data.part === 'base' ? { maximumYieldTower: false } : {});
      const ev = evaluateDesigns(e.data.site, c.designs, e.data.selection);
      out = { ok: true, stoppedEarly: c.stoppedEarly, designs: c.designs, notes: c.notes, complete: c.complete, unplaced: c.unplaced, views: ev.views, viewErrors: ev.errors };
    }
  } catch (err) {
    out = { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(out);
};
