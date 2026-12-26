import { describe, expect, it, vi } from 'vitest';
import {
  UciEngine,
  formatScore,
  parseInfo,
  whitePov,
  winningChances,
  type Analysis,
  type Transport,
} from '../src';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('uci', () => {
  it('parses info lines with a pv', () => {
    expect(
      parseInfo(
        'info depth 20 seldepth 28 multipv 2 score cp -35 nodes 1000 nps 500 hashfull 3 time 2 pv e7e5 g1f3',
      ),
    ).toEqual({
      depth: 20,
      seldepth: 28,
      multipv: 2,
      score: { cp: -35 },
      nodes: 1000,
      nps: 500,
      time: 2,
      pv: ['e7e5', 'g1f3'],
    });
    expect(parseInfo('info depth 5 score mate -3 pv a2a3')).toMatchObject({
      multipv: 1,
      score: { mate: -3 },
    });
  });

  it('ignores lines without a pv, strings and bound scores', () => {
    expect(parseInfo('info depth 3 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfo('info string NNUE evaluation using nn.nnue')).toBeNull();
    expect(parseInfo('info depth 9 score cp 20 lowerbound nodes 9 pv e2e4')).toBeNull();
    expect(parseInfo('bestmove e2e4')).toBeNull();
  });

  it('turns scores to White’s point of view and formats them', () => {
    expect(whitePov({ cp: 35 }, BLACK)).toEqual({ cp: -35 });
    expect(whitePov({ mate: 2 }, BLACK)).toEqual({ mate: -2 });
    expect(whitePov({ cp: 35 }, START)).toEqual({ cp: 35 });
    expect(formatScore({ cp: 35 })).toBe('+0.35');
    expect(formatScore({ cp: -120 })).toBe('−1.20');
    expect(formatScore({ cp: 0 })).toBe('0.00');
    expect(formatScore({ mate: -2 })).toBe('#−2');
    expect(winningChances({ mate: 3 })).toBe(1);
    expect(winningChances({ cp: 0 })).toBe(0);
    expect(winningChances({ cp: 300 })).toBeGreaterThan(0.5);
  });
});

/** A pretend engine: records commands, and the test feeds it output. */
function fakeEngine() {
  const sent: string[] = [];
  let out: (line: string) => void = () => {};
  const transport: Transport = {
    send: (c) => void sent.push(c),
    listen: (onLine) => void (out = onLine),
    terminate: vi.fn<() => void>(),
  };
  const say = (...lines: string[]) => lines.forEach((l) => out(l));
  return { sent, say, transport };
}

async function readyEngine() {
  const f = fakeEngine();
  const engine = new UciEngine(f.transport, { threads: 2, hashMb: 16 });
  f.say('id name Stockfish 19', 'uciok', 'readyok');
  await engine.ready;
  return { ...f, engine };
}

describe('engine client', () => {
  it('starts up and sets options', async () => {
    const { engine, sent } = await readyEngine();
    expect(engine.name).toBe('Stockfish 19');
    expect(sent).toEqual([
      'uci',
      'setoption name Threads value 2',
      'setoption name Hash value 16',
      'isready',
    ]);
  });

  it('waits until ready before searching', async () => {
    const f = fakeEngine();
    const engine = new UciEngine(f.transport, { threads: 1, hashMb: 16 });
    engine.analyze(START, { multiPv: 1, depth: 10, onUpdate: () => {} });
    expect(f.sent).not.toContain('go depth 10');
    f.say('uciok', 'readyok');
    expect(f.sent.slice(-2)).toEqual([`position fen ${START}`, 'go depth 10']);
  });

  it('reports lines from White’s point of view, best first, then done', async () => {
    const { engine, say, sent } = await readyEngine();
    const updates: Analysis[] = [];
    engine.analyze(BLACK, { multiPv: 2, depth: 12, onUpdate: (a) => updates.push(a) });
    expect(sent).toContain('setoption name MultiPV value 2');
    say(
      'info depth 12 multipv 2 score cp -50 nodes 10 nps 5 pv d7d5',
      'info depth 12 multipv 1 score cp 20 nodes 20 nps 6 pv e7e5 g1f3',
    );
    const last = updates.at(-1)!;
    expect(last.lines.map((l) => l.pv[0])).toEqual(['e7e5', 'd7d5']);
    expect(last.lines[0]!.score).toEqual({ cp: -20 });
    expect(last).toMatchObject({ depth: 12, nodes: 20, nps: 6, done: false });
    say('bestmove e7e5 ponder g1f3');
    expect(updates.at(-1)!.done).toBe(true);
    expect(engine.searching).toBe(false);
  });

  it('changes threads between searches', async () => {
    const { engine, say, sent } = await readyEngine();
    engine.analyze(START, { multiPv: 1, depth: 5, onUpdate: () => {} });
    engine.setThreads(4);
    expect(sent.at(-1)).toBe('go depth 5'); // not while one is running
    engine.analyze(BLACK, { multiPv: 1, depth: 5, onUpdate: () => {} });
    say('bestmove e2e4');
    expect(sent.slice(-3)).toEqual([
      'setoption name Threads value 4',
      `position fen ${BLACK}`,
      'go depth 5',
    ]);
  });

  it('stops for a new position, ignores the old search, and keeps only the latest request', async () => {
    const { engine, say, sent } = await readyEngine();
    const first = vi.fn<(a: Analysis) => void>();
    const second = vi.fn<(a: Analysis) => void>();
    const third = vi.fn<(a: Analysis) => void>();
    engine.analyze(START, { multiPv: 1, onUpdate: first });
    expect(sent.at(-1)).toBe('go infinite');
    engine.analyze(BLACK, { multiPv: 1, onUpdate: second });
    engine.analyze(START, { multiPv: 1, depth: 5, onUpdate: third });
    expect(sent.filter((c) => c === 'stop')).toHaveLength(1);
    say('info depth 30 score cp 99 pv e2e4'); // late output from the stopped search
    say('bestmove e2e4');
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    expect(sent.slice(-2)).toEqual([`position fen ${START}`, 'go depth 5']);
    say('info depth 5 score cp 30 pv d2d4');
    expect(third).toHaveBeenCalledWith(expect.objectContaining({ depth: 5 }));
  });

  it('stops without reporting', async () => {
    const { engine, say, sent } = await readyEngine();
    const onUpdate = vi.fn<(a: Analysis) => void>();
    engine.analyze(START, { multiPv: 1, onUpdate });
    engine.stop();
    expect(sent.at(-1)).toBe('stop');
    say('bestmove e2e4');
    expect(onUpdate).not.toHaveBeenCalled();
    expect(engine.searching).toBe(false);
  });
});
