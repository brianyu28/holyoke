import { notifications } from '@mantine/notifications';
import { positionFromFen, type GameDoc, type MoveNode, type NodeId } from '@holyoke/core';
import { beginBatch, endBatch, searchOnce } from './engine';
import { useEvals } from './evals';
import { forwardLine, gameStore } from './game';
import { addView, cleanLayout } from './layout';
import { useFile } from './file';
import { lookupIn, reviewIds, reviewKey, reviewLine, useReview } from './review';
import { useSettings, type ReviewDepth } from './settings';
import { useUi } from './ui';

const touch = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** Depth for the first pass over every position (phones go a bit shallower). */
const SCAN: Record<ReviewDepth, [desktop: number, touch: number]> = {
  fast: [14, 12],
  normal: [16, 13],
  deep: [20, 16],
};
/** Depth for the refine pass over the critical positions. */
const REFINE: Record<ReviewDepth, [desktop: number, touch: number]> = {
  fast: [20, 16],
  normal: [22, 18],
  deep: [24, 20],
};
const pick = ([desktop, phone]: [number, number]) => (touch() ? phone : desktop);
export const scanDepth = (d = useSettings.getState().reviewDepth) => pick(SCAN[d]);
export const refineDepth = (d = useSettings.getState().reviewDepth) => pick(REFINE[d]);

/** Moves whose loss is at least this get a second, deeper look (just under "inaccuracy"). */
const CRITICAL_LOSS = 0.07;
const REFINE_ROUNDS = 3;

let controller: AbortController | null = null;

const finished = (n: MoveNode) => positionFromFen(n.fen).isEnd();
/** Known at least this deep, from the engine or the game's own `[%eval]`? */
const deepEnough = (n: MoveNode, depth: number) =>
  (lookupIn(useEvals.getState().evals)(n)?.depth ?? 0) >= depth || finished(n);

/** The positions of a line: the one before its first move, then after each move. */
export function linePositions(doc: GameDoc, ids: readonly NodeId[]): MoveNode[] {
  const live = ids.filter((id) => doc.nodes[id]);
  const first = doc.nodes[live[0] ?? doc.rootId]!;
  const start = doc.nodes[first.parentId ?? doc.rootId]!;
  return [start, ...live.map((id) => doc.nodes[id]!)];
}

/** Positions the first pass still has to look at. */
export function scanTodo(doc: GameDoc, ids: readonly NodeId[]): MoveNode[] {
  const depth = scanDepth();
  return linePositions(doc, ids).filter((n) => !deepEnough(n, depth));
}

/**
 * Positions worth a deeper look: around moves that lost (or nearly lost) enough to be called
 * a mistake, worst first, that aren't that deep yet.
 */
export function refineTodo(doc: GameDoc, ids: readonly NodeId[]): MoveNode[] {
  const depth = refineDepth();
  const live = ids.filter((id) => doc.nodes[id]);
  const review = reviewLine(doc, live, lookupIn(useEvals.getState().evals));
  const out = new Map<string, MoveNode>();
  for (const m of review.moves
    .filter((x) => (x.loss ?? 0) >= CRITICAL_LOSS)
    .toSorted((a, b) => b.loss! - a.loss!)) {
    const node = doc.nodes[m.id]!;
    for (const n of [doc.nodes[node.parentId!]!, node]) {
      if (!deepEnough(n, depth)) out.set(n.fen, n);
    }
  }
  return [...out.values()];
}

async function run(
  nodes: MoveNode[],
  depth: number,
  phase: 'scan' | 'refine',
  signal: AbortSignal,
): Promise<boolean> {
  const review = useReview.getState();
  review.setProgress({ phase, done: 0, total: nodes.length });
  for (const [i, n] of nodes.entries()) {
    const a = await searchOnce(n.fen, depth, signal);
    if (!a) {
      if (signal.aborted) return false;
      throw new Error('The engine couldn’t start.');
    }
    review.setProgress({ done: i + 1 });
  }
  return true;
}

/**
 * Review a line: evaluate every position once (skipping ones already known that deep), then,
 * if refining is on, look again deeper around the critical moves, a few rounds, since a
 * deeper look can change which moves are mistakes. Results go to the shared evaluations.
 */
export async function analyzeLine(doc: GameDoc, ids: readonly NodeId[]) {
  if (controller) return; // already running
  controller = new AbortController();
  const { signal } = controller;
  const review = useReview.getState();
  review.setRequested(reviewKey(useFile.getState()), true);
  review.setProgress({ running: true });
  beginBatch();
  try {
    if (!(await run(scanTodo(doc, ids), scanDepth(), 'scan', signal))) return;
    if (!useSettings.getState().reviewRefine) return;
    for (let round = 0; round < REFINE_ROUNDS; round++) {
      // the game may have been edited meanwhile: use it as it is now
      const todo = refineTodo(gameStore.getState().doc, ids);
      if (!todo.length) break;
      if (!(await run(todo, refineDepth(), 'refine', signal))) return;
    }
  } catch (e) {
    notifications.show({
      color: 'red',
      title: 'The review stopped',
      message: e instanceof Error ? e.message : String(e),
    });
  } finally {
    controller = null;
    endBatch();
    review.setProgress({ running: false });
  }
}

export function cancelAnalysis() {
  controller?.abort();
}

/** Stop and hide the review of the game open now (its evaluations stay known). */
export function clearReview() {
  cancelAnalysis();
  useReview.getState().setRequested(reviewKey(useFile.getState()), false);
}

/** Show the review and analyze the current line. */
export function startReview() {
  const { doc, currentId, lastChild } = gameStore.getState();
  showReview();
  void analyzeLine(doc, reviewIds(doc, currentId, forwardLine(doc, lastChild, currentId)));
}

/**
 * Switch to the tab with the Review view. A layout without one gets it, at the top of the
 * tab with the move list (under the engine), so starting a review always shows it.
 */
export function showReview() {
  const settings = useSettings.getState();
  let tabs = cleanLayout(settings.panelLayout);
  let tab = tabs.findIndex((t) => t.views.some((v) => v.view === 'review'));
  if (tab < 0) {
    tab = Math.max(
      0,
      tabs.findIndex((t) => t.views.some((v) => v.view === 'moves')),
    );
    const engine = tabs[tab]!.views.findIndex((v) => v.view === 'engine');
    tabs = addView(tabs, tab, 'review', engine + 1);
    settings.set({ panelLayout: tabs });
  }
  useUi.getState().setPanelTab(tab);
}
