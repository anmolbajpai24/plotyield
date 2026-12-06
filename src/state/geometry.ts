import type { EnvelopeInput, EnvelopeResult } from '../engine/geom';
import { useFeasibility } from './store';

export type GeometryAnswer = EnvelopeResult | { ok: false; error: { message: string } };

/** Computes one envelope. Returns a function that abandons the run. */
export interface GeometryRunner {
  run(job: EnvelopeInput, done: (r: GeometryAnswer) => void): () => void;
}

/**
 * Sends the store's pending envelope job to the geometry runner, one at a time. When an answer comes
 * back while newer inputs are waiting, it is applied (marked pending: it trails the newest inputs) and
 * the newest job is sent next, so a drag shows the envelope following it without ever queueing work.
 */
export function installGeometry(runner: GeometryRunner) {
  const store = useFeasibility;
  let busy = false;
  const pump = () => {
    if (busy) return;
    const env = store.getState().result.envelope;
    if (!env?.pending || !env.job) return;
    const id = env.jobId;
    busy = true;
    runner.run(env.job, (answer) => {
      busy = false;
      store.getState().applyEnvelopeGeometry(id, answer);
      pump();
    });
  };
  return store.subscribe((s, prev) => {
    if (s.result.envelope !== prev.result.envelope) pump();
  });
}
