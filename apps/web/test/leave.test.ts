import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { commands } from '@holyoke/core';
import type { DesktopFile } from '../src/files/backends';

// Where Save writes real files (the desktop app, Chromium): leaving a file with changes asks.
const DISK = '[Event "On disk"]\n[Result "*"]\n\n1. e4 e5 *\n';
const saveAs = vi.fn<() => Promise<{ name: string; handle: DesktopFile } | null>>();
vi.mock('../src/files/backends', async (original) => {
  const m = await original<typeof import('../src/files/backends')>();
  return {
    ...m,
    backend: { inPlace: true, open: async () => [], write: async () => {}, saveAs },
    ensurePermission: async () => true,
    readHandle: async (ref: DesktopFile) => ({ name: ref.name, text: DISK, handle: ref }),
  };
});

const { useFile } = await import('../src/state/file');
const { gameStore } = await import('../src/state/game');
const { library } = await import('../src/files/library');
const { flushAutosave, startAutosave } = await import('../src/files/autosave');
const { leaveFile, newFile } = await import('../src/files/actions');
const { useUi } = await import('../src/state/ui');

const file = useFile.getState;
const handle: DesktopFile = { kind: 'desktop', path: '/games/disk.pgn', name: 'disk.pgn' };
const play = (uci: string) =>
  gameStore.getState().apply(
    'Add move',
    (d) => commands.addMainMove(d, gameStore.getState().currentId, uci),
    (id) => id,
  );

/** Answer the next "Save changes?" with `choice`; resolves to the name it asked about. */
function answer(choice: 'save' | 'discard' | 'cancel') {
  return new Promise<string>((resolve) => {
    const stop = useUi.subscribe((s) => {
      if (!s.savePrompt) return;
      stop();
      resolve(s.savePrompt.name);
      s.savePrompt.resolve(choice);
    });
  });
}

beforeAll(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  const target = new EventTarget();
  vi.stubGlobal('addEventListener', target.addEventListener.bind(target));
  vi.stubGlobal('removeEventListener', target.removeEventListener.bind(target));
  vi.stubGlobal('document', target);
  startAutosave();
});

describe('leaving a file', () => {
  it('doesn’t ask about a file without changes, and keeps a saved one in Recent files', async () => {
    await file().openText('disk.pgn', DISK, { handle });
    await flushAutosave();
    const id = file().id;
    expect(await leaveFile()).toBe(true);
    expect(useUi.getState().savePrompt).toBeNull();
    expect(await library.get(id)).toMatchObject({ modified: false });
  });

  it('drops a new file left blank (a move played and undone) without asking', async () => {
    await newFile();
    const id = file().id;
    play('e2e4');
    gameStore.getState().undo();
    await flushAutosave();
    expect(file().modified).toBe(true);
    expect(await leaveFile()).toBe(true);
    expect(useUi.getState().savePrompt).toBeNull();
    expect(await library.get(id)).toBeUndefined();
  });

  it('Cancel stays on the file', async () => {
    await file().openText('disk.pgn', DISK, { handle });
    const id = file().id;
    play('g1f3');
    const asked = answer('cancel');
    await newFile();
    expect(await asked).toBe('disk.pgn');
    expect(file()).toMatchObject({ id, modified: true });
  });

  it('Don’t save puts a saved file back the way it is on disk', async () => {
    await file().openText('disk.pgn', DISK, { handle });
    const id = file().id;
    play('g1f3');
    await flushAutosave();
    expect(await library.text(id)).toContain('Nf3');
    const asked = answer('discard');
    await newFile();
    await asked;
    expect(file().id).not.toBe(id);
    expect(await library.get(id)).toMatchObject({ modified: false });
    expect(await library.text(id)).toBe(DISK);
  });

  it('Don’t save forgets a file that was never saved', async () => {
    useFile.getState().newFile();
    const id = file().id;
    play('e2e4');
    await flushAutosave();
    expect(await library.get(id)).toBeDefined();
    const asked = answer('discard');
    await newFile();
    expect(await asked).toBe('Untitled.pgn');
    expect(await library.get(id)).toBeUndefined();
  });

  it('Save saves first (and a cancelled Save As stays)', async () => {
    useFile.getState().newFile();
    const id = file().id;
    play('d2d4');
    saveAs.mockResolvedValueOnce(null);
    let asked = answer('save');
    await newFile();
    await asked;
    expect(file()).toMatchObject({ id, modified: true });

    saveAs.mockResolvedValueOnce({ name: 'mine.pgn', handle });
    asked = answer('save');
    await newFile();
    await asked;
    expect(file().id).not.toBe(id);
    expect(await library.get(id)).toMatchObject({ name: 'mine.pgn', modified: false });
  });

  it('quietly forgets a new file that was never changed', async () => {
    await file().openText('Sample.pgn', DISK, { isNew: true });
    await flushAutosave();
    const id = file().id;
    expect(await library.get(id)).toBeDefined();
    expect(await leaveFile()).toBe(true);
    expect(useUi.getState().savePrompt).toBeNull();
    expect(await library.get(id)).toBeUndefined();
  });
});
