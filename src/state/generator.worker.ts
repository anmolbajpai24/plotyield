import { generateConcepts } from '../engine/designs/generate';
import { rules } from '../engine';
import type { GenerationRequest, GenerationResult } from './generation';
import { effectiveSelection, evaluateDesigns } from './engineAdapter';

// Runs the concept generator off the main thread so the map and inputs stay responsive.
self.onmessage = (e: MessageEvent<GenerationRequest>) => {
  let out: GenerationResult;
  try {
    const c = generateConcepts(e.data.site, rules, effectiveSelection(e.data.selection));
    const ev = evaluateDesigns(e.data.site, c.designs, e.data.selection);
    out = { ok: true, designs: c.designs, notes: c.notes, complete: c.complete, unplaced: c.unplaced, views: ev.views, viewErrors: ev.errors };
  } catch (err) {
    out = { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(out);
};
