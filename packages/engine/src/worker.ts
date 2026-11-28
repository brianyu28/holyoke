import type { Transport } from './client';

/** Run a UCI engine compiled to WebAssembly (stockfish.js) in a Web Worker. */
export function workerTransport(url: string): Transport {
  const worker = new Worker(url);
  return {
    send: (command) => worker.postMessage(command),
    listen(onLine, onError) {
      worker.addEventListener('message', (e: MessageEvent<unknown>) => {
        if (typeof e.data === 'string') for (const l of e.data.split('\n')) if (l) onLine(l);
      });
      worker.addEventListener('error', (e) => onError(new Error(e.message || 'Engine failed')));
    },
    terminate: () => worker.terminate(),
  };
}
