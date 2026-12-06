import type { GenerationRunner } from './generation';
import type { GeometryRunner } from './geometry';

/** Generation runner: one module Web Worker, terminated when a run is superseded. */
export function workerRunner(): GenerationRunner {
  let worker: Worker | null = null;
  return {
    run(req, done) {
      const w = (worker ??= new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' }));
      w.onmessage = (e) => done(e.data);
      w.onerror = (e) => {
        done({ ok: false, message: e.message || 'worker error' });
        w.terminate();
        if (worker === w) worker = null;
      };
      w.postMessage(req);
      return () => {
        w.terminate();
        if (worker === w) worker = null;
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
