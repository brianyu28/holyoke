import { describe, expect, it, vi } from 'vitest';

// A fake shell plugin: records what's written to the engine, and lets the test print lines.
const written: string[] = [];
const killed: string[] = [];
let stdout: (data: string) => void = () => {};
let onClose: () => void = () => {};
let resolveSpawn: () => void = () => {};
vi.mock('@tauri-apps/plugin-shell', () => ({
  Command: {
    sidecar: (program: string) => ({
      program,
      stdout: { on: (_: string, cb: (data: string) => void) => void (stdout = cb) },
      on: (event: string, cb: () => void) => {
        if (event === 'close') onClose = cb;
      },
      spawn: () =>
        new Promise((resolve) => {
          resolveSpawn = () =>
            resolve({
              write: async (d: string) => void written.push(d),
              kill: async () => void killed.push(program),
            });
        }),
    }),
  },
}));

const { sidecarTransport, UciEngine } = await import('../src');
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('native engine (desktop sidecar)', () => {
  it('queues commands until the process is up, then talks UCI line by line', async () => {
    const transport = sidecarTransport('binaries/stockfish');
    const engine = new UciEngine(transport, { threads: 4, hashMb: 256 });
    await tick();
    expect(written).toEqual([]); // not spawned yet
    resolveSpawn();
    await tick();
    await tick();
    expect(written).toEqual(['uci\n']);

    // output arrives in arbitrary chunks
    stdout('id name Stockfish 17\r\nuciok\n');
    await tick();
    expect(written.slice(1)).toEqual([
      'setoption name Threads value 4\n',
      'setoption name Hash value 256\n',
      'isready\n',
    ]);
    stdout('readyok');
    await engine.ready;
    expect(engine.name).toBe('Stockfish 17');
  });

  it('reports the engine stopping unexpectedly', async () => {
    const transport = sidecarTransport('binaries/stockfish');
    const onError = vi.fn<(e: Error) => void>();
    transport.listen(() => {}, onError);
    resolveSpawn();
    await tick();
    onClose();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'The engine stopped' }),
    );
    transport.terminate();
  });

  it('ends the process, also when it was still starting', async () => {
    killed.length = 0;
    const transport = sidecarTransport('binaries/stockfish');
    let ended = false;
    const done = Promise.resolve(transport.terminate()).then(() => (ended = true));
    await tick();
    expect(killed).toEqual([]);
    resolveSpawn();
    await tick();
    expect(killed).toEqual(['binaries/stockfish']);
    expect(ended).toBe(false); // (waits for it)
    onClose();
    await done;
  });
});
