import { parseInfo, whitePov, type Score } from './uci';

/** A way to talk UCI to an engine: a Web Worker here, a native process in the desktop app. */
export interface Transport {
  send(command: string): void;
  /** Called with each line the engine prints. */
  listen(onLine: (line: string) => void, onError: (error: Error) => void): void;
  /** End the engine. Resolves once it has ended, where that takes time. */
  terminate(): void | Promise<void>;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  /** From White's point of view. */
  score: Score;
  /** Moves in UCI notation. */
  pv: string[];
}

export interface Analysis {
  fen: string;
  /** Depth of the first line. */
  depth: number;
  nodes: number;
  nps: number;
  /** Best first, one per MultiPV slot. */
  lines: EngineLine[];
  /** The search finished (reached its depth), rather than being stopped. */
  done: boolean;
}

export interface AnalyzeOptions {
  multiPv: number;
  /** Stop at this depth; undefined searches until stopped. */
  depth?: number;
  onUpdate: (analysis: Analysis) => void;
}

export interface EngineOptions {
  threads: number;
  hashMb: number;
}

interface Search extends AnalyzeOptions {
  fen: string;
  analysis: Analysis;
}

/**
 * A UCI engine that analyses one position at a time. Asking for a new position while a search
 * is running stops it, waits for the engine to confirm (`bestmove`), then starts the new one;
 * output from stopped searches is ignored, and requests made in between collapse into the
 * latest one, so scrolling quickly through a game doesn't pile up work.
 */
export class UciEngine {
  /** Engine name from `id name`, once ready. */
  name = '';
  readonly ready: Promise<void>;

  private current: Search | null = null; // the running search
  private next: Search | null = null; // the one to start once the engine is free
  private stopping = false;
  private isReady = false;
  private multiPv = 1;
  private threads: number;
  private wantedThreads: number;
  private failed: Error | null = null;
  private onFail: (e: Error) => void = () => {};

  constructor(
    private readonly transport: Transport,
    options: EngineOptions,
  ) {
    this.threads = this.wantedThreads = options.threads;
    this.ready = new Promise((resolve, reject) => {
      this.onFail = reject;
      transport.listen(
        (line) => {
          if (line.startsWith('id name ')) this.name = line.slice(8);
          else if (line === 'uciok') {
            transport.send(`setoption name Threads value ${options.threads}`);
            transport.send(`setoption name Hash value ${options.hashMb}`);
            transport.send('isready');
          } else if (line === 'readyok' && !this.isReady) {
            this.isReady = true;
            resolve();
            this.startNext();
          } else this.onLine(line);
        },
        (e) => {
          this.failed = e;
          this.onFail(e);
        },
      );
    });
    this.ready.catch(() => {}); // callers who care await `ready`
    transport.send('uci');
  }

  /** Analyse a position, replacing any analysis in progress. */
  analyze(fen: string, options: AnalyzeOptions) {
    if (this.failed) throw this.failed;
    this.next = {
      ...options,
      fen,
      analysis: { fen, depth: 0, nodes: 0, nps: 0, lines: [], done: false },
    };
    if (this.current) this.sendStop();
    else this.startNext();
  }

  /** Use this many threads, from the next search on. */
  setThreads(threads: number) {
    this.wantedThreads = threads;
  }

  /** Stop analysing. */
  stop() {
    this.next = null;
    if (this.current) this.sendStop();
  }

  get searching(): boolean {
    return this.current !== null || this.next !== null;
  }

  /** End the engine. Resolves once it has ended. */
  async dispose(): Promise<void> {
    this.onFail(new Error('The engine was closed')); // (if it hadn't started yet)
    this.next = null;
    this.current = null;
    this.transport.send('quit');
    await this.transport.terminate();
  }

  private sendStop() {
    if (this.stopping) return;
    this.stopping = true;
    this.transport.send('stop');
  }

  private startNext() {
    const s = this.next;
    if (!s || !this.isReady || this.current) return;
    this.next = null;
    this.current = s;
    this.stopping = false;
    if (s.multiPv !== this.multiPv) {
      this.multiPv = s.multiPv;
      this.transport.send(`setoption name MultiPV value ${s.multiPv}`);
    }
    if (this.wantedThreads !== this.threads) {
      this.threads = this.wantedThreads;
      this.transport.send(`setoption name Threads value ${this.threads}`);
    }
    this.transport.send(`position fen ${s.fen}`);
    this.transport.send(s.depth ? `go depth ${s.depth}` : 'go infinite');
  }

  private onLine(line: string) {
    const s = this.current;
    if (!s) return;
    if (line.startsWith('bestmove')) {
      this.current = null;
      if (!this.stopping) s.onUpdate({ ...s.analysis, done: true });
      this.stopping = false;
      this.startNext();
      return;
    }
    if (this.stopping) return; // the rest of a stopped search
    const info = parseInfo(line);
    if (!info || info.multipv > s.multiPv) return;
    const a = s.analysis;
    const entry: EngineLine = {
      multipv: info.multipv,
      depth: info.depth,
      score: whitePov(info.score, s.fen),
      pv: info.pv,
    };
    const lines = a.lines.filter((l) => l.multipv !== info.multipv);
    lines.push(entry);
    lines.sort((x, y) => x.multipv - y.multipv);
    s.analysis = {
      ...a,
      lines,
      depth: info.multipv === 1 ? info.depth : a.depth,
      nodes: info.nodes ?? a.nodes,
      nps: info.nps ?? a.nps,
    };
    s.onUpdate(s.analysis);
  }
}
