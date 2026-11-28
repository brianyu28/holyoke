import { describe, expect, it } from 'vitest';
import { mainline, parseGame, type GameDoc, type MoveNode } from '@holyoke/core';
import type { Score } from '@holyoke/engine';
import { moveAccuracy, reviewLine, lookupIn, type PositionEval } from '../src/state/review';

/** Evaluations by move (SAN of the move that led to the position; '' for the start). */
function lookupFrom(
  doc: GameDoc,
  byMove: Record<string, Score>,
  pvs: Record<string, string[]> = {},
) {
  return (node: MoveNode): PositionEval | undefined => {
    const key = node.parentId ? node.san : '';
    const score = byMove[key];
    return score && { score, depth: 18, pv: pvs[key] };
  };
}

describe('game review', () => {
  // 3... Nf6?? allows Qxf7#
  const { doc } = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
  const ids = mainline(doc);
  const evals: Record<string, Score> = {
    '': { cp: 30 },
    e4: { cp: 30 },
    e5: { cp: 30 },
    Qh5: { cp: 0 },
    Nc6: { cp: 0 },
    Bc4: { cp: -20 },
    Nf6: { mate: 1 },
  };

  it('judges moves by the drop in winning chances, and suggests the best move', () => {
    const r = reviewLine(doc, ids, lookupFrom(doc, evals, { Bc4: ['g7g6', 'h5f3'] }));
    const nf6 = r.moves[5]!;
    expect(nf6).toMatchObject({ judgment: 'blunder', best: ['g7g6', 'h5f3'] });
    expect(r.black).toMatchObject({ blunder: 1, mistake: 0, inaccuracy: 0 });
    expect(r.moves[6]).toMatchObject({ after: 1, judgment: undefined }); // mate: no loss
    expect(r.known).toBe(r.total); // the checkmate position needs no evaluation
    expect(r.black.accuracy!).toBeLessThan(r.white.accuracy!);
    expect(r.black.acpl!).toBeGreaterThan(100);
  });

  it('doesn’t flag the engine’s own choice', () => {
    const r = reviewLine(doc, ids, lookupFrom(doc, evals, { Bc4: ['g8f6'] }));
    expect(r.moves[5]!.judgment).toBeUndefined();
  });

  it('flags smaller drops as inaccuracies and mistakes', () => {
    const small = { ...evals, Bc4: { cp: 0 }, Nf6: { cp: 60 } };
    const medium = { ...evals, Bc4: { cp: 0 }, Nf6: { cp: 120 } };
    expect(reviewLine(doc, ids, lookupFrom(doc, small)).moves[5]!.judgment).toBe('inaccuracy');
    expect(reviewLine(doc, ids, lookupFrom(doc, medium)).moves[5]!.judgment).toBe('mistake');
  });

  it('counts what isn’t evaluated yet', () => {
    const r = reviewLine(doc, ids, lookupFrom(doc, { '': { cp: 30 }, e4: { cp: 30 } }));
    expect(r.known).toBe(3); // the start, after e4, and the final checkmate
    expect(r.moves[2]!.loss).toBeUndefined();
  });

  it('uses the game’s own [%eval]s', () => {
    const g = parseGame('1. e4 { [%eval 0.3] } e5 { [%eval 0.25] } *').doc;
    const r = reviewLine(g, mainline(g), lookupIn(new Map()));
    expect(r.moves.map((m) => m.after?.toFixed(3))).toEqual(['0.055', '0.046']);
    expect(r.known).toBe(2); // not the start position
  });

  it('scores accuracy like lichess', () => {
    expect(moveAccuracy(50, 60)).toBe(100);
    expect(moveAccuracy(50, 50)).toBeCloseTo(100, 0);
    expect(moveAccuracy(80, 20)).toBeLessThan(10);
  });
});

describe('shared evaluations', () => {
  it('keeps the deepest result per position', async () => {
    const { useEvals } = await import('../src/state/evals');
    const add = useEvals.getState().add;
    add('fen1', { score: { cp: 10 }, depth: 16 });
    add('fen1', { score: { cp: 50 }, depth: 12 });
    expect(useEvals.getState().evals.get('fen1')).toMatchObject({ depth: 16, score: { cp: 10 } });
    add('fen1', { score: { cp: 20 }, depth: 16, pv: ['e2e4'] }); // same depth, now with a line
    expect(useEvals.getState().evals.get('fen1')?.pv).toEqual(['e2e4']);
    add('fen1', { score: { cp: 30 }, depth: 22 });
    expect(useEvals.getState().evals.get('fen1')?.depth).toBe(22);
  });

  it('prefers the deeper of the engine and the game’s own [%eval]', () => {
    const g = parseGame('1. e4 { [%eval 0.30] } e5 { [%eval 0.20,24] } *').doc;
    const [e4, e5] = mainline(g).map((id) => g.nodes[id]!);
    const evals = new Map<string, PositionEval>([
      [e4!.fen, { score: { cp: 10 }, depth: 20, pv: ['e7e5'] }],
      [e5!.fen, { score: { cp: 10 }, depth: 20, pv: ['g1f3'] }],
    ]);
    const lookup = lookupIn(evals);
    // lichess's evals carry no depth: counted as 18, so the engine's 20 wins
    expect(lookup(e4!)).toMatchObject({ score: { cp: 10 }, depth: 20 });
    // an explicit depth 24 beats 20, but keeps the engine's best line
    expect(lookup(e5!)).toMatchObject({ score: { cp: 20 }, depth: 24, pv: ['g1f3'] });
  });
});

describe('review passes', () => {
  it('scans what isn’t known deep enough, then refines around the critical moves', async () => {
    const { useEvals } = await import('../src/state/evals');
    const { scanTodo, refineTodo, scanDepth, refineDepth } =
      await import('../src/state/reviewRunner');
    const { doc } = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
    const ids = mainline(doc);
    const fens = [doc.nodes[doc.rootId]!.fen, ...ids.map((id) => doc.nodes[id]!.fen)];
    expect(scanTodo(doc, ids)).toHaveLength(7); // all but the final checkmate
    const scores = [30, 30, 30, 0, 0, -20];
    fens
      .slice(0, 6)
      .forEach((fen, i) =>
        useEvals.getState().add(fen, { score: { cp: scores[i]! }, depth: scanDepth() }),
      );
    useEvals.getState().add(fens[6]!, { score: { mate: 1 }, depth: scanDepth() });
    expect(scanTodo(doc, ids)).toHaveLength(0);
    // the blunder (…Nf6) is critical: the positions before and after it get a deeper look
    const todo = refineTodo(doc, ids);
    expect(todo.map((n) => n.san)).toEqual(['Bc4', 'Nf6']);
    useEvals.getState().add(fens[5]!, { score: { cp: -20 }, depth: refineDepth(), pv: ['g7g6'] });
    useEvals.getState().add(fens[6]!, { score: { mate: 1 }, depth: refineDepth() });
    expect(refineTodo(doc, ids)).toHaveLength(0);
  });
});
