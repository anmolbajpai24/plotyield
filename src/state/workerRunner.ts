import type { GenerationRunner } from './generation';

/** Real runner: one module Web Worker, terminated when a run is superseded. */
export function workerRunner(): GenerationRunner {
  let worker: Worker | null = null;
  return {
    run(site, done) {
      const w = (worker ??= new Worker(new URL('./generator.worker.ts', import.meta.url), { type: 'module' }));
      w.onmessage = (e) => done(e.data);
      w.onerror = (e) => {
        done({ ok: false, message: e.message || 'worker error' });
        w.terminate();
        if (worker === w) worker = null;
      };
      w.postMessage({ site });
      return () => {
        w.terminate();
        if (worker === w) worker = null;
      };
    },
  };
}
