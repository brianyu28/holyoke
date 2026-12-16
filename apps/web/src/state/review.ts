import { create } from 'zustand';
import { winningChances, type Score } from '@holyoke/engine';
import type { PositionEval } from './evals';
import {
  isWhiteMove,
  pathTo,
  positionFromFen,
  type Evaluation,
  type GameDoc,
  type MoveNode,
  type NodeId,
} from '@holyoke/core';

/**
 * Game review: evaluate every position of a line, then judge each move by how much it lowered
 * the mover's winning chances (lichess's thresholds), with an accuracy score per side.
 */

export type Judgment = 'inaccuracy' | 'mistake' | 'blunder';

/** Drops in winning chances (on lichess's −1…1 scale) that make a move each judgment. */
export const THRESHOLDS: readonly [Judgment, number][] = [
  ['blunder', 0.3],
  ['mistake', 0.2],
  ['inaccuracy', 0.1],
];

export const JUDGMENT_NAG: Record<Judgment, number> = { inaccuracy: 6, mistake: 2, blunder: 4 };
export const JUDGMENT_LABEL: Record<Judgment, string> = {
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

export type { PositionEval };

export type EvalLookup = (node: MoveNode) => PositionEval | undefined;

export interface MoveReview {
  id: NodeId;
  white: boolean;
  /** White's winning chances (−1…1) before and after the move, if known. */
  before?: number;
  after?: number;
  /** How much the move lowered the mover's winning chances (0 if it didn't). */
  loss?: number;
  judgment?: Judgment;
  /** 0–100, lichess-style. */
  accuracy?: number;
  /** Centipawns lost (capped), for average centipawn loss. */
  cpLoss?: number;
  /** The engine's best line from the position before, when the move wasn't its choice. */
  best?: string[];
}

export interface SideSummary {
  inaccuracy: number;
  mistake: number;
  blunder: number;
  /** Lichess-style accuracy, 0–100. */
  accuracy?: number;
  /** Average centipawn loss. */
  acpl?: number;
}

export interface LineReview {
  moves: MoveReview[];
  white: SideSummary;
  black: SideSummary;
  /** Positions with an evaluation, of all positions in the line. */
  known: number;
  total: number;
}

/** A score from a PGN `[%eval]`. */
export const scoreOfEvaluation = (e: Evaluation): Score =>
  'mate' in e ? { mate: e.mate } : { cp: Math.round(e.pawns * 100) };

/** White's winning chances in a finished position (mate, stalemate…), else undefined. */
function terminalChances(fen: string): number | undefined {
  const pos = positionFromFen(fen);
  if (!pos.isEnd()) return undefined;
  if (pos.isCheckmate()) return pos.turn === 'white' ? -1 : 1;
  return 0;
}

const cpOf = (s: Score) =>
  s.mate !== undefined ? (s.mate > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, s.cp));

/** Lichess's per-move accuracy from win percentages (0–100) before and after, mover's view. */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const a = 103.1668 * Math.exp(-0.04354 * (winBefore - winAfter)) - 3.1669;
  return Math.min(100, Math.max(0, a));
}

/** Combine move accuracies: the mean of the arithmetic and harmonic means (punishes blunders). */
function sideAccuracy(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const harmonic = values.length / values.reduce((a, b) => a + 1 / Math.max(b, 1), 0);
  return (mean + harmonic) / 2;
}

/**
 * Review the moves `ids` (consecutive, from the first move after the root or any point).
 * Evaluations come from `lookup` (engine results, or the game's own `[%eval]`s).
 */
export function reviewLine(doc: GameDoc, ids: readonly NodeId[], lookup: EvalLookup): LineReview {
  const chances = (node: MoveNode) => {
    const t = terminalChances(node.fen);
    if (t !== undefined) return t;
    const e = lookup(node);
    return e && winningChances(e.score);
  };
  const cp = (node: MoveNode) => {
    const t = terminalChances(node.fen);
    if (t !== undefined) return t * 1000;
    const e = lookup(node);
    return e && cpOf(e.score);
  };

  const moves: MoveReview[] = [];
  const acc = { white: [] as number[], black: [] as number[] };
  const cpl = { white: [] as number[], black: [] as number[] };
  const empty = (): SideSummary => ({ inaccuracy: 0, mistake: 0, blunder: 0 });
  const white = empty();
  const black = empty();
  let known = 0;

  const first = doc.nodes[ids[0] ?? doc.rootId]!;
  const root = first.parentId ? doc.nodes[first.parentId]! : first;
  if (chances(root) !== undefined) known++;

  for (const id of ids) {
    const node = doc.nodes[id]!;
    const parent = doc.nodes[node.parentId!]!;
    const w = isWhiteMove(node);
    const side = w ? 'white' : 'black';
    const before = chances(parent);
    const after = chances(node);
    if (after !== undefined) known++;
    const r: MoveReview = { id, white: w, before, after };
    if (before !== undefined && after !== undefined) {
      const sign = w ? 1 : -1;
      r.loss = Math.max(0, sign * (before - after));
      r.accuracy = moveAccuracy(50 + 50 * sign * before, 50 + 50 * sign * after);
      acc[side].push(r.accuracy);
      const cb = cp(parent)!;
      const ca = cp(node)!;
      r.cpLoss = Math.max(0, sign * (cb - ca));
      cpl[side].push(r.cpLoss);
      const pv = lookup(parent)?.pv;
      const playedBest = pv?.[0] !== undefined && pv[0] === node.uci;
      if (!playedBest) {
        r.judgment = THRESHOLDS.find(([, t]) => r.loss! >= t)?.[0];
        if (r.judgment) {
          (w ? white : black)[r.judgment]++;
          if (pv?.length) r.best = pv;
        }
      }
    }
    moves.push(r);
  }
  white.accuracy = sideAccuracy(acc.white);
  black.accuracy = sideAccuracy(acc.black);
  const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined);
  white.acpl = avg(cpl.white);
  black.acpl = avg(cpl.black);
  return { moves, white, black, known, total: ids.length + 1 };
}

/** The line a review covers: the whole line through `id`, from the start to its end. */
export function reviewIds(doc: GameDoc, id: NodeId, forward: readonly NodeId[]): NodeId[] {
  return [...pathTo(doc, id), ...forward];
}

// ---- the review's progress ----

interface ReviewState {
  /**
   * Games (see `reviewKey`) whose review was asked for. Only those show it: the evaluations it
   * uses are shared with the live engine, so a game can have plenty without being reviewed.
   */
  requested: ReadonlySet<string>;
  running: boolean;
  /** 'scan': every position once; 'refine': the critical ones again, deeper. */
  phase: 'scan' | 'refine';
  done: number;
  total: number;
  setProgress: (p: Partial<Omit<ReviewState, 'setProgress'>>) => void;
  setRequested: (key: string, on: boolean) => void;
}

export const useReview = create<ReviewState>()((set, get) => ({
  requested: new Set(),
  setRequested: (key, on) => {
    const requested = new Set(get().requested);
    if (on) requested.add(key);
    else requested.delete(key);
    set({ requested });
  },
  running: false,
  phase: 'scan',
  done: 0,
  total: 0,
  setProgress: (p) => set(p),
}));

/** The game open now, for `requested`. */
export const reviewKey = (f: { id: string; activeIndex: number }) => `${f.id}:${f.activeIndex}`;

/**
 * Lichess's PGN exports carry its server analysis as `[%eval]` without a depth; it's about
 * this deep, so a deeper engine result replaces it and a shallower one doesn't.
 */
export const PGN_EVAL_DEPTH = 18;

/**
 * Evaluations for a review: the deeper of the shared engine results and the game's own
 * `[%eval]`, with the engine's best line (needed to suggest better moves) whenever it has one.
 */
export function lookupIn(evals: ReadonlyMap<string, PositionEval>): EvalLookup {
  return (node) => {
    const engine = evals.get(node.fen);
    if (!node.eval) return engine;
    const depth = node.eval.depth ?? PGN_EVAL_DEPTH;
    if (engine && engine.depth > depth) return engine;
    return { score: scoreOfEvaluation(node.eval), depth, pv: engine?.pv };
  };
}
