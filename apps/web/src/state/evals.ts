import { create } from 'zustand';
import type { EngineLine, Score } from '@holyoke/engine';

/**
 * The best engine evaluation known for each position, shared by the live engine and game
 * review: whichever searched a position deepest wins. So letting the engine think about a
 * position improves the review, and a reviewed game shows evaluations instantly as you step
 * through it.
 */
export interface PositionEval {
  /** From White's point of view. */
  score: Score;
  depth: number;
  /** The engine's best line from here (UCI). */
  pv?: string[];
}

const MAX_POSITIONS = 5000;
const PV_LENGTH = 10;

interface EvalStore {
  evals: ReadonlyMap<string, PositionEval>;
  /** Keep `e` if it's deeper than what's known (or as deep, and has a line). */
  add: (fen: string, e: PositionEval) => void;
}

export const useEvals = create<EvalStore>()((set, get) => ({
  evals: new Map(),
  add: (fen, e) => {
    const old = get().evals.get(fen);
    if (old && (old.depth > e.depth || (old.depth === e.depth && (old.pv || !e.pv)))) return;
    const evals = new Map(get().evals);
    evals.delete(fen); // (re-insert: the map's order is least recently improved first)
    evals.set(fen, { ...e, pv: e.pv?.slice(0, PV_LENGTH) });
    if (evals.size > MAX_POSITIONS) evals.delete(evals.keys().next().value!);
    set({ evals });
  },
}));

/** An engine line as a position evaluation. */
export const evalOfLine = (l: EngineLine): PositionEval => ({
  score: l.score,
  depth: l.depth,
  pv: l.pv,
});
