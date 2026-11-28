import { create } from 'zustand';
import { UciEngine, workerTransport, type Analysis } from '@holyoke/engine';
import { positionFromFen } from '@holyoke/core';
import { gameStore } from './game';
import { evalOfLine, useEvals } from './evals';
import { useSettings } from './settings';

/** Where the search stops unless "infinite" is on: deep enough to trust, kind to batteries. */
const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
export const depthLimit = () => (touch() ? 20 : 24);

const DEBOUNCE_MS = 120; // wait while the user scrolls through moves
const THROTTLE_MS = 150; // engine output is shown at most this often
const CACHE_SIZE = 500;

export type EngineStatus =
  | 'off'
  | 'loading'
  | 'thinking'
  | 'done' // reached the depth limit
  | 'paused' // page hidden
  | 'gameover'
  | 'error';

interface EngineState {
  enabled: boolean;
  status: EngineStatus;
  /** Analysis of the current position (possibly from the cache), or null. */
  analysis: Analysis | null;
  /** "Checkmate", "Stalemate", or an error message. */
  message: string | null;
  engineName: string;
  threads: number;
  toggle: () => void;
  setEnabled: (on: boolean) => void;
}

export const useEngine = create<EngineState>()((set, get) => ({
  enabled: false,
  status: 'off',
  analysis: null,
  message: null,
  engineName: '',
  threads: 0,
  toggle: () => get().setEnabled(!get().enabled),
  setEnabled: (on) => {
    if (on === get().enabled) return;
    set({ enabled: on });
    if (on) schedule(0);
    else {
      clearTimeout(timer);
      engine?.stop();
      set({ status: 'off', analysis: null, message: null });
    }
  },
}));

let engine: UciEngine | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const cache = new Map<string, Analysis>();

let threadedFailed = false;
const START_TIMEOUT_MS = 20_000;

/**
 * Multi-threaded when the page is cross-origin isolated (SharedArrayBuffer), else one thread.
 * If the threaded build won't start (some embedded browsers), fall back to the single-threaded
 * one.
 */
function createEngine(): UciEngine {
  const threaded =
    !threadedFailed && typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated;
  const cores = navigator.hardwareConcurrency || 2;
  const threads = threaded ? Math.max(1, Math.min(cores - 1, touch() ? 2 : 8)) : 1;
  const file = threaded ? 'stockfish-19-lite.js' : 'stockfish-19-lite-single.js';
  const e = new UciEngine(workerTransport(`${import.meta.env.BASE_URL}engine/${file}`), {
    threads,
    hashMb: touch() ? 32 : 128,
  });
  useEngine.setState({ threads });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const started = Promise.race([
    e.ready,
    new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('it took too long to load')), START_TIMEOUT_MS);
    }),
  ]);
  started.then(
    () => {
      clearTimeout(timeout);
      useEngine.setState({ engineName: e.name.replace(/\s+lite.*$/i, '') });
    },
    (err: unknown) => {
      clearTimeout(timeout);
      e.dispose();
      if (engine === e) engine = null;
      if (threaded) {
        console.warn('Multi-threaded engine failed; using one thread', err);
        threadedFailed = true;
        schedule(0);
        return;
      }
      useEngine.setState({
        status: 'error',
        message: `The engine couldn’t start: ${err instanceof Error ? err.message : String(err)}`,
      });
    },
  );
  return e;
}

const cacheKey = (fen: string, lines: number) => `${lines}|${fen}`;

function remember(key: string, a: Analysis) {
  const old = cache.get(key);
  if (old && old.depth > a.depth && !a.done) return;
  cache.delete(key);
  cache.set(key, a);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
}

function schedule(delay = DEBOUNCE_MS) {
  clearTimeout(timer);
  timer = setTimeout(analyzeCurrent, delay);
}

function analyzeCurrent() {
  const s = useEngine.getState();
  if (!s.enabled || batches > 0) return; // (a game review has the engine)
  if (document.visibilityState === 'hidden') {
    engine?.stop();
    useEngine.setState({ status: 'paused' });
    return;
  }
  const { doc, currentId } = gameStore.getState();
  const fen = doc.nodes[currentId]!.fen;
  const { engineLines, engineInfinite } = useSettings.getState();

  const pos = positionFromFen(fen);
  if (pos.isEnd()) {
    engine?.stop();
    useEngine.setState({
      status: 'gameover',
      analysis: null,
      message: pos.isCheckmate() ? 'Checkmate' : pos.isStalemate() ? 'Stalemate' : 'Draw',
    });
    return;
  }

  const key = cacheKey(fen, engineLines);
  const target = engineInfinite ? undefined : depthLimit();
  // What's known already: this view's own results, or the best line from the shared store
  // (e.g. from a game review), whichever is deeper.
  let cached = cache.get(key) ?? null;
  const shared = useEvals.getState().evals.get(fen);
  if (shared && shared.depth > (cached?.depth ?? 0) && (engineLines === 1 || !cached)) {
    cached = {
      fen,
      depth: shared.depth,
      nodes: 0,
      nps: 0,
      lines: [{ multipv: 1, depth: shared.depth, score: shared.score, pv: shared.pv ?? [] }],
      done: false,
    };
  }
  // Deep enough, with as many lines as asked for (or as there are moves)? Then no search.
  const moves = [...pos.allDests().values()].reduce((n, d) => n + d.size(), 0);
  const enough = cached && cached.lines.length >= Math.min(engineLines, moves);
  if (cached && enough && target && cached.depth >= target) {
    engine?.stop();
    useEngine.setState({ status: 'done', analysis: cached, message: null });
    return;
  }

  engine ??= createEngine();
  useEngine.setState({
    status: engine.name ? 'thinking' : 'loading',
    analysis: cached,
    message: null,
  });
  let shownAt = 0;
  engine.analyze(fen, {
    multiPv: engineLines,
    depth: target,
    onUpdate: (a) => {
      // Not worth showing until it's at least as deep as what we had.
      if (cached && a.depth < cached.depth && !a.done) return;
      remember(key, a);
      if (a.lines[0]) useEvals.getState().add(fen, evalOfLine(a.lines[0]));
      const now = performance.now();
      if (!a.done && now - shownAt < THROTTLE_MS) return;
      shownAt = now;
      useEngine.setState({ analysis: a, status: a.done ? 'done' : 'thinking' });
    },
  });
}

// ---- one-off searches (game review) ----

let batches = 0;

/** Lend the engine to a batch of searches: live analysis pauses until `endBatch`. */
export function beginBatch() {
  batches++;
  clearTimeout(timer);
  engine?.stop();
}

export function endBatch() {
  batches = Math.max(0, batches - 1);
  if (batches === 0 && useEngine.getState().enabled) schedule(0);
}

/**
 * Evaluate one position to a fixed depth (call between beginBatch and endBatch). Resolves to
 * null if aborted or the engine can't start. Results also go to the live engine's cache.
 */
export async function searchOnce(
  fen: string,
  depth: number,
  signal?: AbortSignal,
): Promise<Analysis | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    engine ??= createEngine();
    const e = engine;
    try {
      await e.ready;
    } catch {
      if (engine === e) engine = null; // createEngine may fall back to one thread; try again
      continue;
    }
    if (signal?.aborted) return null;
    return new Promise((resolve) => {
      const onAbort = () => {
        e.stop();
        resolve(null);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      e.analyze(fen, {
        multiPv: 1,
        depth,
        onUpdate: (a) => {
          if (!a.done) return;
          signal?.removeEventListener('abort', onAbort);
          remember(cacheKey(fen, 1), a);
          if (a.lines[0]) useEvals.getState().add(fen, evalOfLine(a.lines[0]));
          resolve(a);
        },
      });
    });
  }
  return null;
}

/** Follow the cursor and settings; pause while the page is hidden. Returns a cleanup. */
export function startEngineScheduler() {
  const unsubGame = gameStore.subscribe((s, prev) => {
    if (!useEngine.getState().enabled) return;
    if (
      s.currentId !== prev.currentId ||
      s.doc.nodes[s.currentId]?.fen !== prev.doc.nodes[prev.currentId]?.fen
    ) {
      schedule();
    }
  });
  const unsubSettings = useSettings.subscribe((s, prev) => {
    if (!useEngine.getState().enabled) return;
    if (s.engineLines !== prev.engineLines || s.engineInfinite !== prev.engineInfinite) schedule(0);
  });
  const onVisibility = () => {
    if (useEngine.getState().enabled) schedule(0);
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    unsubGame();
    unsubSettings();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
