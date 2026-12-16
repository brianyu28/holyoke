import { createStore, useStore } from 'zustand';
import {
  commands,
  edit,
  emptyHistory,
  nextBranchPoint,
  parseGame,
  pathTo,
  playUci,
  positionFromFen,
  previousBranchPoint,
  record,
  redo,
  undo,
  type GameDoc,
  type History,
  type NodeId,
} from '@holyoke/core';
import type { Color } from '@holyoke/board';
export interface GameState {
  doc: GameDoc;
  history: History;
  currentId: NodeId;
  /** Child last visited from each node, so → returns into the line you came from. */
  lastChild: Readonly<Record<NodeId, NodeId>>;
  orientation: Color;
}

/** What's kept per game when switching to another game in the file, to restore later. */
export type GameSession = Pick<GameState, 'history' | 'currentId' | 'lastChild'>;

export interface GameActions {
  /** Show a game, optionally restoring its undo history and cursor. */
  load: (doc: GameDoc, session?: GameSession) => void;
  /** The current game's session, for `load` later. */
  session: () => GameSession;
  goTo: (id: NodeId) => void;
  back: () => void;
  forward: () => void;
  toStart: () => void;
  toEnd: () => void;
  previousBranch: () => void;
  nextBranch: () => void;
  /** Switch to the previous/next sibling of the current move (another variation). */
  previousSibling: () => void;
  nextSibling: () => void;
  /** Play a move from the current position; a move not in the game becomes a new variation. */
  playMove: (uci: string) => 'moved' | 'illegal';
  /**
   * Run edit commands as one undoable step. `cursor` picks where the cursor goes afterwards
   * (default: stay, or the root if the current node was deleted).
   */
  apply: <R>(
    label: string,
    recipe: (doc: GameDoc) => R,
    cursor?: (result: R) => NodeId | null | undefined,
  ) => R;
  undo: () => void;
  redo: () => void;
  flip: () => void;
}

export type GameStore = GameState & GameActions;

/** The move → goes to from `id`: the one last visited, else the main continuation. */
export function nextChild(
  doc: GameDoc,
  lastChild: GameState['lastChild'],
  id: NodeId,
): NodeId | undefined {
  const node = doc.nodes[id]!;
  const remembered = lastChild[id];
  return remembered && node.children.includes(remembered) ? remembered : node.children[0];
}

/** The moves after `id` that → would step through, to the end of the line. */
export function forwardLine(doc: GameDoc, lastChild: GameState['lastChild'], id: NodeId): NodeId[] {
  const out: NodeId[] = [];
  for (let n = nextChild(doc, lastChild, id); n; n = nextChild(doc, lastChild, n)) out.push(n);
  return out;
}

/** Record `id`'s path in `lastChild` so → follows it again later. */
function remember(doc: GameDoc, lastChild: GameState['lastChild'], id: NodeId) {
  const next = { ...lastChild };
  for (const nid of pathTo(doc, id)) next[doc.nodes[nid]!.parentId!] = nid;
  return next;
}

export function createGameStore(initialDoc: GameDoc = parseGame('*').doc) {
  return createStore<GameStore>()((set, get) => {
    const goTo = (id: NodeId) => {
      const { doc, lastChild, currentId } = get();
      if (!doc.nodes[id] || id === currentId) return;
      set({ currentId: id, lastChild: remember(doc, lastChild, id) });
    };

    const sibling = (delta: number) => {
      const { doc, currentId } = get();
      const parentId = doc.nodes[currentId]!.parentId;
      if (!parentId) return;
      const sibs = doc.nodes[parentId]!.children;
      const next = sibs[sibs.indexOf(currentId) + delta];
      if (next) goTo(next);
    };

    return {
      doc: initialDoc,
      history: emptyHistory(),
      currentId: initialDoc.rootId,
      lastChild: {},
      orientation: 'white',

      load: (doc, session) =>
        set({
          doc,
          history: session?.history ?? emptyHistory(),
          currentId: session && doc.nodes[session.currentId] ? session.currentId : doc.rootId,
          lastChild: session?.lastChild ?? {},
        }),
      session: () => {
        const { history, currentId, lastChild } = get();
        return { history, currentId, lastChild };
      },

      goTo,
      back: () => {
        const parent = get().doc.nodes[get().currentId]!.parentId;
        if (parent) goTo(parent);
      },
      forward: () => {
        const { doc, currentId, lastChild } = get();
        const next = nextChild(doc, lastChild, currentId);
        if (next) goTo(next);
      },
      toStart: () => goTo(get().doc.rootId),
      toEnd: () => {
        const { doc, lastChild, currentId } = get();
        const line = forwardLine(doc, lastChild, currentId);
        if (line.length) goTo(line.at(-1)!);
      },
      previousBranch: () => goTo(previousBranchPoint(get().doc, get().currentId)),
      nextBranch: () => goTo(nextBranchPoint(get().doc, get().currentId)),
      previousSibling: () => sibling(-1),
      nextSibling: () => sibling(1),

      playMove: (uci) => {
        const { doc, currentId } = get();
        const node = doc.nodes[currentId]!;
        const played = playUci(positionFromFen(node.fen), uci); // normalizes castling
        if (!played) return 'illegal';
        const existing = node.children.find((c) => doc.nodes[c]!.uci === played.uci);
        if (existing) {
          goTo(existing);
          return 'moved';
        }
        get().apply(
          'Add move',
          (d) => commands.addMove(d, currentId, played.uci),
          (id) => id,
        );
        return 'moved';
      },

      apply: (label, recipe, cursorFor) => {
        const { doc, history, currentId, lastChild } = get();
        const r = edit(doc, label, recipe);
        const wanted = cursorFor?.(r.result);
        const cursor = wanted && r.doc.nodes[wanted] ? wanted : survivor(doc, r.doc, currentId);
        if (r.entry) r.entry.meta = { before: currentId, after: cursor };
        set({
          doc: r.doc,
          history: record(history, r.entry),
          currentId: cursor,
          lastChild: cursor === currentId ? lastChild : remember(r.doc, lastChild, cursor),
        });
        return r.result;
      },

      undo: () => {
        const step = undo(get().doc, get().history);
        if (!step) return;
        const before = step.entry.meta?.before as NodeId | undefined;
        set({
          doc: step.doc,
          history: step.history,
          currentId: before && step.doc.nodes[before] ? before : nearest(step.doc, get().currentId),
        });
      },

      redo: () => {
        const step = redo(get().doc, get().history);
        if (!step) return;
        const after = step.entry.meta?.after as NodeId | undefined;
        set({
          doc: step.doc,
          history: step.history,
          currentId: after && step.doc.nodes[after] ? after : nearest(step.doc, get().currentId),
        });
      },

      flip: () => set({ orientation: get().orientation === 'white' ? 'black' : 'white' }),
    };
  });
}

/** The cursor if it still exists, else the root. */
function nearest(doc: GameDoc, id: NodeId): NodeId {
  return doc.nodes[id] ? id : doc.rootId;
}

/** `id` or its nearest ancestor (looked up in `before`) that still exists in `after`. */
function survivor(before: GameDoc, after: GameDoc, id: NodeId): NodeId {
  for (let cur: NodeId | null = id; cur; cur = before.nodes[cur]?.parentId ?? null) {
    if (after.nodes[cur]) return cur;
  }
  return after.rootId;
}

/** The app's game store: the game being shown (see `file.ts` for the file it belongs to). */
export const gameStore = createGameStore();

export function useGame<T>(selector: (s: GameStore) => T): T {
  return useStore(gameStore, selector);
}
