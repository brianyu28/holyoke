import { notifications } from '@mantine/notifications';
import { loadPgnFile, newGame, positionFromFen } from '@holyoke/core';
import { isDesktop } from '../desktop';
import { isBlankFile } from '../state/blank';
import { UNTITLED, useFile } from '../state/file';
import { gameStore } from '../state/game';
import { askToSave } from '../state/ui';
import { afterWrites, cancelAutosave, flushAutosave } from './autosave';
import {
  backend,
  ensurePermission,
  readHandle,
  sameFile,
  type FileRef,
  type OpenedFile,
} from './backends';
import { lastFileId, library, newFileId } from './library';
import {
  claimFile,
  openWindow,
  pathOf,
  reportWindow,
  type FileKey,
  type OpenRequest,
  type TextOptions,
} from './windows';

export function fail(title: string, e: unknown) {
  console.error(e);
  notifications.show({ color: 'red', title, message: e instanceof Error ? e.message : String(e) });
}

/** Commit any edit in progress (the comment editor saves on blur). */
function commitEdits() {
  if (typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

/** A library entry for this file, if it's already there with no unsaved changes. */
async function existingId(handle: FileRef | null): Promise<string | undefined> {
  if (!handle) return undefined;
  for (const m of await library.list()) {
    if (m.handle && !m.modified && (await sameFile(m.handle, handle))) return m.id;
  }
  return undefined;
}

/**
 * Get ready to replace the open file with another. Returns false to stay on it.
 *
 * Where Save writes a real file (the desktop app, Chromium), the rules are:
 * - With unsaved changes, ask: Save, Don't save, or Cancel.
 *   "Don't save" forgets a file that was never saved (it won't be in Recent files), and puts a
 *   saved file back the way it is on disk.
 * - A new file that was never changed (or is blank) is just forgotten.
 * - A saved file without changes stays in Recent files.
 *
 * Elsewhere (Safari, Firefox), there's nowhere to save but the browser, so every file is kept
 * in Recent files with its changes, as before.
 */
export async function leaveFile(): Promise<boolean> {
  commitEdits();
  const f = useFile.getState();
  if (isBlankFile(f, gameStore.getState().doc)) {
    // nothing in it (e.g. a move played and undone): not worth asking about, or keeping
    cancelAutosave();
    await afterWrites(() => library.remove(f.id));
    return true;
  }
  if (!backend.inPlace) {
    await flushAutosave();
    return true;
  }
  if (f.modified) {
    const choice = await askToSave(f.name);
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      if (!(await save())) return false;
      await flushAutosave();
      return true;
    }
  }
  if (!f.isNew && !f.modified) {
    await flushAutosave();
    return true;
  }
  cancelAutosave();
  const { id, handle } = f;
  await afterWrites(() => (f.isNew || !handle ? library.remove(id) : revertInLibrary(id, handle)));
  return true;
}

/** Put a file's library copy back to what's on disk (its edits discarded). */
async function revertInLibrary(id: string, handle: FileRef) {
  const meta = await library.get(id);
  if (!meta) return;
  try {
    if (await ensurePermission(handle, 'read')) {
      const disk = await readHandle(handle);
      await library.put({ ...meta, modified: false, updatedAt: Date.now() }, disk.text);
      return;
    }
  } catch (e) {
    console.error('Couldn’t read the file again', e);
  }
  // Can't read it now: mark it unchanged, so opening it from Recent files reads it from disk.
  await library.put({ ...meta, modified: false }, (await library.text(id)) ?? '');
}

/**
 * Get ready to open something (`file`, if it's a file that may be open already):
 *
 * - `here`: go ahead and open it, in place of the open file.
 * - `elsewhere`: it's open in another window. The desktop app opens things in a window of
 *   their own (which gets `request`), unless this one is blank.
 * - `stay`: the user kept the open file (see leaveFile), or it didn't work.
 */
export async function makeRoom(
  request: OpenRequest,
  file: FileKey = {},
): Promise<'here' | 'elsewhere' | 'stay'> {
  if (!isDesktop) return (await leaveFile()) ? 'here' : 'stay';
  commitEdits();
  try {
    if (!isBlankFile(useFile.getState(), gameStore.getState().doc)) {
      await openWindow(request, file);
      return 'elsewhere';
    }
    if (!(await claimFile(file, true))) return 'elsewhere';
  } catch (e) {
    fail('Couldn’t open a window', e);
    return 'stay';
  }
  return (await leaveFile()) ? 'here' : 'stay';
}

/** Opening more files than this at once only adds the rest to Recent files. */
const MAX_WINDOWS = 8;

/** Open files in windows of their own (the first in this one, if it's blank). */
async function openInWindows(files: OpenedFile[]) {
  try {
    for (const f of files.slice(0, MAX_WINDOWS)) {
      const path = pathOf(f.handle);
      const request: OpenRequest = path
        ? { kind: 'path', path }
        : { kind: 'text', name: f.name, text: f.text };
      const room = await makeRoom(request, { path });
      if (room === 'stay') return;
      if (room === 'here') {
        const id = await existingId(f.handle);
        await useFile.getState().openText(f.name, f.text, { id, handle: f.handle });
      }
    }
    const rest = files.slice(MAX_WINDOWS);
    if (!rest.length) return;
    for (const { name, text, handle } of rest) {
      const id = (await existingId(handle)) ?? newFileId();
      const gameCount = loadPgnFile(text).games.length;
      const meta = { id, name, handle, gameCount, size: text.length, updatedAt: Date.now() };
      await library.put({ ...meta, modified: false, isNew: false, activeIndex: 0 }, text);
    }
    notifications.show({
      message: `Opened ${MAX_WINDOWS} of ${files.length} files. Find the rest in Recent files.`,
    });
  } catch (e) {
    if (isDesktop) void reportWindow(); // (it may have claimed the file)
    fail('Couldn’t open the file', e);
  }
}

/** Open files (the last one stays open; all of them are added to the library). */
export async function openFiles(files: OpenedFile[]) {
  if (isDesktop) return openInWindows(files);
  if (!files.length || !(await leaveFile())) return;
  try {
    for (const [i, f] of files.entries()) {
      if (i > 0) await flushAutosave();
      await useFile.getState().openText(f.name, f.text, {
        id: await existingId(f.handle),
        handle: f.handle,
      });
    }
    if (files.length > 1) {
      notifications.show({
        message: `Opened ${files.length} files. Find them all in Recent files.`,
      });
    }
  } catch (e) {
    fail('Couldn’t open the file', e);
  }
}

export async function openDialog() {
  try {
    // (ask about the open file after picking, so cancelling the picker changes nothing)
    await openFiles(await backend.open());
  } catch (e) {
    fail('Couldn’t open the file', e);
  }
}

export async function openRecent(id: string) {
  if (id === useFile.getState().id) return;
  const gone = 'This file is no longer in the library.';
  // (a new window needs its path, and shouldn't open for nothing)
  const known = isDesktop ? await library.get(id) : undefined;
  if (isDesktop && !known) return fail('Couldn’t open the file', new Error(gone));
  const path = pathOf(known?.handle);
  if ((await makeRoom({ kind: 'recent', id }, { id, path })) !== 'here') return;
  try {
    const meta = await library.get(id);
    if (!meta) throw new Error(gone);
    // With no unsaved changes, read the file again in case it changed on disk.
    if (meta.handle && !meta.modified && (await ensurePermission(meta.handle, 'read'))) {
      const f = await readHandle(meta.handle).catch(() => null);
      if (f)
        return await useFile.getState().openText(f.name, f.text, { ...meta, handle: f.handle });
    }
    const text = await library.text(id);
    await useFile.getState().openText(meta.name, text ?? '', meta);
  } catch (e) {
    if (isDesktop) void reportWindow(); // (it may have claimed the file)
    fail('Couldn’t open the file', e);
  }
}

export async function newFile() {
  if ((await makeRoom({ kind: 'new' })) === 'here') useFile.getState().newFile();
}

/** Save in place (or ask where, for a new file). Returns whether it was saved. */
export async function save(): Promise<boolean> {
  commitEdits();
  const f = useFile.getState();
  if (!f.handle || !backend.inPlace) return saveAs();
  try {
    await backend.write(f.handle, f.serialize());
    f.markSaved(f.name, f.handle);
    notifications.show({ message: `Saved ${f.name}`, autoClose: 1500 });
    return true;
  } catch (e) {
    fail('Couldn’t save the file', e);
    return false;
  }
}

/** Save under a new name. Returns whether it was saved (not cancelled). */
export async function saveAs(): Promise<boolean> {
  commitEdits();
  const f = useFile.getState();
  try {
    const saved = await backend.saveAs(f.name, f.serialize());
    if (saved) useFile.getState().markSaved(saved.name, saved.handle);
    return !!saved;
  } catch (e) {
    fail('Couldn’t save the file', e);
    return false;
  }
}

/**
 * Open text that isn't on disk yet (pasted, imported, merged): a new file, not yet saved.
 * Returns false if the user kept the open file instead.
 */
export async function openUnsaved(
  name: string,
  text: string,
  { activeIndex, orientation }: TextOptions = {},
): Promise<boolean> {
  const room = await makeRoom({ kind: 'text', name, text, activeIndex, orientation });
  if (room === 'here') await showUnsaved(name, text, { activeIndex, orientation });
  return room !== 'stay';
}

/** Show text that isn't on disk yet in this window (after makeRoom). */
export async function showUnsaved(name: string, text: string, options: TextOptions = {}) {
  const { activeIndex, orientation } = options;
  await useFile.getState().openText(name, text, { activeIndex, isNew: true, modified: true });
  if (orientation) gameStore.setState({ orientation });
}

/** Start a new file from a position. */
export async function newFromFen(fen: string) {
  if ((await makeRoom({ kind: 'new', fen })) === 'here') {
    useFile.getState().newFile(newGame({ fen }));
  }
}

/**
 * Open pasted text: a FEN starts a new game from that position, PGN opens as a new file.
 * Returns false when the text is neither.
 */
export async function openPasted(text: string): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (!trimmed.includes('\n') && /^[1-8pnbrqkPNBRQK/]+ [wb]\b/.test(trimmed)) {
    try {
      positionFromFen(trimmed);
    } catch {
      return false;
    }
    await newFromFen(trimmed);
    return true;
  }
  const looksLikePgn = /^\s*\[\w+\s+"/m.test(trimmed) || /\b1\.\s*[a-hNBRQKO]/.test(trimmed);
  if (!looksLikePgn || loadPgnFile(trimmed).games.length === 0) return false;
  await openUnsaved(UNTITLED, trimmed);
  return true;
}

/** Reopen the file from last time; if there isn't one, call `fallback`. */
export async function restoreSession(fallback: () => void | Promise<void>) {
  const id = lastFileId();
  try {
    const [meta, text] = id ? await Promise.all([library.get(id), library.text(id)]) : [];
    if (meta && text !== undefined) return await useFile.getState().openText(meta.name, text, meta);
  } catch (e) {
    console.error('Couldn’t restore the last file', e);
  }
  await fallback();
}
