import { generateConcepts } from '../engine/designs/generate';
import { rules } from '../engine';
import type { SiteInput } from '../contracts/engine';
import type { GenerationResult } from './generation';

// Runs the concept generator off the main thread so the map and inputs stay responsive.
self.onmessage = (e: MessageEvent<{ site: SiteInput }>) => {
  let out: GenerationResult;
  try {
    const c = generateConcepts(e.data.site, rules);
    out = { ok: true, designs: c.designs, notes: c.notes, complete: c.complete, unplaced: c.unplaced };
  } catch (err) {
    out = { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(out);
};
