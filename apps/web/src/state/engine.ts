import { create } from 'zustand';
import { UciEngine, sidecarTransport, workerTransport, type Analysis } from '@holyoke/engine';
import { isDesktop } from '../desktop';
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
  /** Native (desktop app) or WebAssembly, threaded or not. */
  kind: 'native' | 'threaded' | 'single' | null;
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
  kind: null,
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
/** How many engines share the processor: the desktop app can have one running per window. */
let sharing = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
const cache = new Map<string, Analysis>();

/** Engines to try, best first: native (desktop app), WebAssembly threaded, single-threaded. */
type EngineKind = 'native' | 'threaded' | 'single';
const failed = new Set<EngineKind>();
const START_TIMEOUT_MS = 20_000;

function engineKind(): EngineKind {
  if (isDesktop && !failed.has('native')) return 'native';
  const isolated = typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated;
  return isolated && !failed.has('threaded') ? 'threaded' : 'single';
}

function threadsFor(kind: EngineKind): number {
  if (kind === 'single') return 1;
  const spare = (navigator.hardwareConcurrency || 2) - 1;
  const most = touch() ? 2 : kind === 'native' ? 32 : 8;
  return Math.max(1, Math.min(Math.floor(spare / sharing), most));
}

/** Split the processor between this many engines. */
export function shareProcessor(engines: number) {
  sharing = Math.max(1, engines);
  const { kind, threads } = useEngine.getState();
  if (!engine || !kind || threadsFor(kind) === threads) return;
  useEngine.setState({ threads: threadsFor(kind) });
  engine.setThreads(threadsFor(kind));
  // (a search that's running keeps its threads: start it again)
  if (useEngine.getState().status === 'thinking') schedule(0);
}

/** Call `listener` when this window's engine starts or stops being used. */
export function onEngineUse(listener: (inUse: boolean) => void) {
  let last = false;
  const check = () => {
    const visible = document.visibilityState !== 'hidden';
    const inUse = batches > 0 || (useEngine.getState().enabled && visible);
    if (inUse !== last) listener((last = inUse));
  };
  useEngine.subscribe(check);
  batchListeners.add(check);
  document.addEventListener('visibilitychange', check);
}

/** End the engine's process, before its window closes. */
export async function quitEngine() {
  clearTimeout(timer);
  batches++; // (nothing starts it again)
  const e = engine;
  engine = null;
  await e?.dispose();
}

/**
 * In the desktop app, the native Stockfish bundled with it. Otherwise WebAssembly:
 * multi-threaded when the page is cross-origin isolated (SharedArrayBuffer), else one thread.
 * If one won't start (some embedded browsers can't run the threaded build), the next is tried.
 */
function createEngine(): UciEngine {
  const kind = engineKind();
  const threads = threadsFor(kind);
  const transport =
    kind === 'native'
      ? sidecarTransport('binaries/stockfish')
      : workerTransport(
          `${import.meta.env.BASE_URL}engine/${kind === 'threaded' ? 'stockfish-19-lite.js' : 'stockfish-19-lite-single.js'}`,
        );
  const e = new UciEngine(transport, {
    threads,
    hashMb: kind === 'native' ? 256 : touch() ? 32 : 128,
  });
  useEngine.setState({ threads, kind });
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
      if (kind !== 'single') {
        console.warn(`The ${kind} engine failed; trying another`, err);
        failed.add(kind);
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
const batchListeners = new Set<() => void>();

/** Lend the engine to a batch of searches: live analysis pauses until `endBatch`. */
export function beginBatch() {
  batches++;
  clearTimeout(timer);
  engine?.stop();
  for (const l of batchListeners) l();
}

export function endBatch() {
  batches = Math.max(0, batches - 1);
  for (const l of batchListeners) l();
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
