import { create } from 'zustand';
import {
  emptyHistory,
  entryFromDoc,
  loadPgnFile,
  newGame,
  openGame,
  serializeGame,
  serializePgnFile,
  updateGame,
  type GameDoc,
  type GameEntry,
  type NodeId,
} from '@holyoke/core';
import { gameStore, type GameSession } from './game';
import { newFileId } from '../files/library';
import type { FileRef } from '../files/backends';

/**
 * The open file: its games (parsed lazily), which one is shown, and where it lives. The shown
 * game's live tree is in the game store; edits there are copied back here as they happen.
 */
export interface FileState {
  /** Library id (see files/library.ts). */
  id: string;
  name: string;
  games: readonly GameEntry[];
  activeIndex: number;
  /** For saving in place (File System Access). */
  handle: FileRef | null;
  /** Edited since last saved to disk. */
  modified: boolean;
  /** Never saved to disk. */
  isNew: boolean;
  /** Bumped on every change worth autosaving. */
  revision: number;
  /** Shown while a large file is being read. */
  busy: string | null;
}

export interface OpenOptions {
  id?: string;
  handle?: FileRef | null;
  modified?: boolean;
  isNew?: boolean;
  activeIndex?: number;
}

interface FileActions {
  /** Replace the open file with this text. */
  openText: (name: string, text: string, options?: OpenOptions) => Promise<void>;
  /** Start a new file with one empty game (or the given doc). */
  newFile: (doc?: GameDoc) => void;
  selectGame: (index: number) => void;
  /** Add a new game (empty, or the given one) after the current one and show it. */
  addGame: (doc?: GameDoc) => void;
  duplicateGame: (index: number) => void;
  /** Remove some games and insert others where the current game is, then show the first. */
  replaceGames: (remove: readonly number[], insert: readonly GameEntry[]) => void;
  deleteGame: (index: number) => void;
  moveGame: (index: number, delta: number) => void;
  /**
   * Replace a game that isn't shown with a newer version of it (a live game's new moves),
   * keeping its undo history; `cursor` can move where it was left.
   */
  updateHidden: (
    index: number,
    doc: GameDoc,
    cursor?: (at: NodeId | undefined) => NodeId | undefined,
  ) => void;
  /** The file's PGN text. */
  serialize: () => string;
  /** Record a save to disk. */
  markSaved: (name: string, handle: FileRef | null) => void;
}

export type FileStore = FileState & FileActions;

export const UNTITLED = 'Untitled.pgn';

/** Undo history and cursor per game, so switching games and back keeps them. */
const sessions = new WeakMap<GameDoc, GameSession>();

/** Split a file into games, in a worker when it's large. */
async function indexText(text: string): Promise<GameEntry[]> {
  if (text.length < 1_000_000 || typeof Worker === 'undefined') return loadPgnFile(text).games;
  const worker = new Worker(new URL('../files/indexer.worker.ts', import.meta.url), {
    type: 'module',
  });
  try {
    return await new Promise<GameEntry[]>((resolve, reject) => {
      worker.addEventListener('message', (e: MessageEvent<GameEntry[]>) => resolve(e.data));
      worker.addEventListener('error', (e) => reject(new Error(e.message)));
      worker.postMessage(text);
    });
  } finally {
    worker.terminate();
  }
}

const emptyGame = () => entryFromDoc(newGame());

export const useFile = create<FileStore>()((set, get) => {
  /** Show game `index` of `games`, parsing it if needed. */
  const show = (games: readonly GameEntry[], index: number, patch: Partial<FileState> = {}) => {
    const g = gameStore.getState();
    sessions.set(g.doc, g.session());
    let entry = games[index]!;
    if (!entry.doc) {
      entry = openGame(entry);
      games = games.with(index, entry);
    }
    set({ ...patch, games, activeIndex: index, revision: get().revision + 1 });
    gameStore.getState().load(entry.doc!, sessions.get(entry.doc!));
  };

  const edit = (games: readonly GameEntry[], index: number) =>
    show(games, index, { modified: true });

  return {
    id: newFileId(),
    name: UNTITLED,
    games: [{ ...entryFromDoc(gameStore.getState().doc), dirty: false }],
    activeIndex: 0,
    handle: null,
    modified: false,
    isNew: true,
    revision: 0,
    busy: null,

    openText: async (name, text, options = {}) => {
      const big = text.length >= 1_000_000;
      if (big) set({ busy: `Reading ${name}…` });
      try {
        let games = await indexText(text);
        if (games.length === 0) games = [emptyGame()];
        const index = Math.min(Math.max(options.activeIndex ?? 0, 0), games.length - 1);
        show(games, index, {
          id: options.id ?? newFileId(),
          name,
          handle: options.handle ?? null,
          modified: options.modified ?? false,
          isNew: options.isNew ?? false,
        });
      } finally {
        if (big) set({ busy: null });
      }
    },

    newFile: (doc) =>
      show([doc ? entryFromDoc(doc) : emptyGame()], 0, {
        id: newFileId(),
        name: UNTITLED,
        handle: null,
        modified: false,
        isNew: true,
      }),

    selectGame: (index) => {
      if (index !== get().activeIndex && get().games[index]) show(get().games, index);
    },

    addGame: (doc) => {
      const { games, activeIndex } = get();
      const entry = doc ? entryFromDoc(doc) : emptyGame();
      edit(games.toSpliced(activeIndex + 1, 0, entry), activeIndex + 1);
    },

    duplicateGame: (index) => {
      const { games } = get();
      const entry = openGame(games[index]!);
      const copy: GameEntry = { ...entry, doc: structuredClone(entry.doc), dirty: true, raw: null };
      edit(games.toSpliced(index + 1, 0, copy), index + 1);
    },

    replaceGames: (remove, insert) => {
      const { games, activeIndex } = get();
      const gone = new Set(remove);
      const kept = games.filter((_, i) => !gone.has(i));
      // right after the current game, or where it was if it's removed
      const before = games.slice(0, activeIndex).filter((_, i) => !gone.has(i)).length;
      const at = gone.has(activeIndex) ? before : before + 1;
      const next = kept.toSpliced(at, 0, ...insert);
      edit(next.length ? next : [emptyGame()], Math.min(at, Math.max(next.length - 1, 0)));
    },

    deleteGame: (index) => {
      const { games, activeIndex } = get();
      const rest = games.toSpliced(index, 1);
      if (rest.length === 0) return edit([emptyGame()], 0);
      const next = index < activeIndex ? activeIndex - 1 : Math.min(activeIndex, rest.length - 1);
      if (index === activeIndex) return edit(rest, next);
      set({ games: rest, activeIndex: next, modified: true, revision: get().revision + 1 });
    },

    moveGame: (index, delta) => {
      const { games, activeIndex } = get();
      const to = index + delta;
      if (to < 0 || to >= games.length) return;
      const moved = games.toSpliced(index, 1).toSpliced(to, 0, games[index]!);
      const active = activeIndex === index ? to : activeIndex === to ? index : activeIndex;
      set({ games: moved, activeIndex: active, modified: true, revision: get().revision + 1 });
    },

    updateHidden: (index, doc, cursor) => {
      const { games, activeIndex, revision } = get();
      const entry = games[index];
      if (!entry || index === activeIndex) return;
      const session = entry.doc && sessions.get(entry.doc);
      const at = cursor?.(session?.currentId);
      if (session || at) {
        sessions.set(doc, {
          history: session?.history ?? emptyHistory(),
          lastChild: session?.lastChild ?? {},
          currentId: at ?? session!.currentId,
        });
      }
      set({
        games: games.with(index, updateGame(entry, doc)),
        modified: true,
        revision: revision + 1,
      });
    },

    serialize: () => serializePgnFile({ games: [...get().games] }),

    markSaved: (name, handle) => {
      // Saved games become the new "original" text, so later saves only re-write new edits.
      const games = get().games.map((g) =>
        g.dirty && g.doc ? { ...g, raw: serializeGame(g), dirty: false } : g,
      );
      set({ name, handle, games, modified: false, isNew: false, revision: get().revision + 1 });
    },
  };
});

// Copy edits made in the game store back into the file.
gameStore.subscribe((s, prev) => {
  if (s.doc === prev.doc) return;
  const f = useFile.getState();
  const entry = f.games[f.activeIndex];
  if (!entry || entry.doc === s.doc) return; // a game being shown, not edited
  useFile.setState({
    games: f.games.with(f.activeIndex, updateGame(entry, s.doc)),
    modified: true,
    revision: f.revision + 1,
  });
});
