import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { commands, getHeader } from '@holyoke/core';
import { useFile } from '../src/state/file';
import { gameStore } from '../src/state/game';
import { library } from '../src/files/library';

const PGN = `[Event "One"]
[White "Ann"]
[Black "Bob"]
[Result "1-0"]

1. e4 {  odd   spacing  } e5 1-0

[Event "Two"]
[White "Cy"]
[Black "Di"]
[Result "*"]

1. d4 d5 *

[Event "Three"]
[Result "*"]

1. c4 *
`;

const file = useFile.getState;
const game = gameStore.getState;
const open = () => file().openText('test.pgn', PGN);
const playMain = (uci: string) =>
  game().apply(
    'Add move',
    (d) => commands.addMainMove(d, game().currentId, uci),
    (id) => id,
  );

beforeAll(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  // page lifecycle events (autosave listens to them)
  const target = new EventTarget();
  vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
  vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target));
  vi.stubGlobal('document', target);
});

describe('file store', () => {
  it('opens a multi-game file and shows the first game', async () => {
    await open();
    expect(file().games).toHaveLength(3);
    expect(file().activeIndex).toBe(0);
    expect(file().modified).toBe(false);
    expect(getHeader(game().doc, 'Event')).toBe('One');
  });

  it('copies edits back into the file and keeps untouched games byte for byte', async () => {
    await open();
    file().selectGame(1);
    game().toEnd();
    playMain('c2c4');
    expect(file().modified).toBe(true);
    expect(file().games[1]!.dirty).toBe(true);
    const text = file().serialize();
    expect(text).toContain('{  odd   spacing  }'); // game one written from its raw text
    expect(text).toMatch(/1\. d4 d5 2\. c4 \*/);
  });

  it('keeps undo history and cursor per game', async () => {
    await open();
    game().toEnd();
    playMain('g1f3');
    const cursor = game().currentId;
    file().selectGame(2);
    expect(game().history.past).toHaveLength(0);
    file().selectGame(0);
    expect(game().history.past).toHaveLength(1);
    expect(game().currentId).toBe(cursor);
    game().undo();
    expect(file().serialize()).not.toContain('Nf3');
  });

  it('adds, duplicates, moves and deletes games', async () => {
    await open();
    file().addGame();
    expect(file().games).toHaveLength(4);
    expect(file().activeIndex).toBe(1);
    expect(file().modified).toBe(true);

    file().duplicateGame(0);
    expect(file().activeIndex).toBe(1);
    expect(file().games[1]!.headers.Event).toBe('One');

    file().moveGame(1, 2);
    expect(file().activeIndex).toBe(3);
    expect(file().games.map((g) => g.headers.Event)).toEqual(['One', '?', 'Two', 'One', 'Three']);

    file().deleteGame(3);
    expect(file().games.map((g) => g.headers.Event)).toEqual(['One', '?', 'Two', 'Three']);
    expect(file().activeIndex).toBe(3);
    expect(getHeader(game().doc, 'Event')).toBe('Three');

    file().deleteGame(0); // before the current game: the current game stays shown
    expect(file().activeIndex).toBe(2);
    expect(getHeader(game().doc, 'Event')).toBe('Three');
  });

  it('replaces the last game with an empty one when deleted', () => {
    file().newFile();
    file().deleteGame(0);
    expect(file().games).toHaveLength(1);
    expect(Object.keys(game().doc.nodes)).toHaveLength(1);
  });

  it('clears modified and dirty flags when saved', async () => {
    await open();
    playMain('d2d4');
    file().markSaved('saved.pgn', null);
    expect(file()).toMatchObject({ name: 'saved.pgn', modified: false, isNew: false });
    expect(file().games[0]!.dirty).toBe(false);
    expect(file().games[0]!.raw).toContain('1. d4');
  });
});

describe('library and autosave', () => {
  it('stores, lists and removes files', async () => {
    const meta = {
      id: 'a',
      name: 'a.pgn',
      handle: null,
      modified: false,
      isNew: false,
      activeIndex: 0,
      gameCount: 1,
      size: 2,
      updatedAt: 1,
    };
    await library.put(meta, '*\n');
    await library.put({ ...meta, id: 'b', updatedAt: 2 }, '*\n');
    expect((await library.list()).map((m) => m.id)).toEqual(['b', 'a']);
    expect(await library.text('a')).toBe('*\n');
    await library.remove('a');
    expect(await library.get('a')).toBeUndefined();
  });

  it('autosaves edits and restores the last file', async () => {
    const { startAutosave, flushAutosave } = await import('../src/files/autosave');
    const { restoreSession } = await import('../src/files/actions');
    const stop = startAutosave();
    await open();
    const id = file().id;
    file().selectGame(1);
    game().toEnd();
    playMain('e2e4');
    await flushAutosave();
    expect(await library.text(id)).toContain('1. d4 d5 2. e4');
    expect(await library.get(id)).toMatchObject({ modified: true, activeIndex: 1, gameCount: 3 });

    file().newFile(); // an untouched new file isn't stored, so the last file stays the same
    await flushAutosave();
    const fallback = vi.fn<() => void>();
    await restoreSession(fallback);
    expect(fallback).not.toHaveBeenCalled();
    expect(file()).toMatchObject({ id, activeIndex: 1, modified: true });
    expect(getHeader(game().doc, 'Event')).toBe('Two');
    stop();
  });
});

describe('pasting', () => {
  it('opens a FEN as a new game and PGN as a new file', async () => {
    const { openPasted } = await import('../src/files/actions');
    expect(await openPasted('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1')).toBe(true);
    expect(getHeader(game().doc, 'FEN')).toBe('8/8/8/4k3/8/8/4P3/4K3 w - - 0 1');
    expect(await openPasted('1. e4 e5 2. Nf3')).toBe(true);
    expect(file()).toMatchObject({ isNew: true, modified: true }); // not saved anywhere yet
    expect(file().serialize()).toContain('2. Nf3');
    expect(await openPasted('hello there')).toBe(false);
  });
});
