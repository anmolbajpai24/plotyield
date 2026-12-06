import { computeEnvelope, type EnvelopeInput } from '../engine/geom';

// Computes the allowed envelope off the main thread.
self.onmessage = (e: MessageEvent<{ id: number; input: EnvelopeInput }>) => {
  let result;
  try {
    result = computeEnvelope(e.data.input);
  } catch (err) {
    result = { ok: false as const, error: { message: err instanceof Error ? err.message : String(err) } };
  }
  self.postMessage({ id: e.data.id, result });
};
