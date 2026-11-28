import { notifications } from '@mantine/notifications';
import { loadPgnFile, newGame, positionFromFen } from '@holyoke/core';
import { UNTITLED, useFile } from '../state/file';
import { flushAutosave } from './autosave';
import { backend, ensurePermission, readHandle, type OpenedFile } from './backends';
import { lastFileId, library } from './library';

function fail(title: string, e: unknown) {
  console.error(e);
  notifications.show({ color: 'red', title, message: e instanceof Error ? e.message : String(e) });
}

/** Commit any edit in progress (the comment editor saves on blur). */
function commitEdits() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** A library entry for this file, if it's already there with no unsaved changes. */
async function existingId(handle: FileSystemFileHandle | null): Promise<string | undefined> {
  if (!handle) return undefined;
  for (const m of await library.list()) {
    if (m.handle && !m.modified && (await m.handle.isSameEntry(handle))) return m.id;
  }
  return undefined;
}

/** Open files (the last one stays open; all of them are added to the library). */
export async function openFiles(files: OpenedFile[]) {
  try {
    for (const f of files) {
      await flushAutosave();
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
    await openFiles(await backend.open());
  } catch (e) {
    fail('Couldn’t open the file', e);
  }
}

export async function openRecent(id: string) {
  if (id === useFile.getState().id) return;
  try {
    await flushAutosave();
    const meta = await library.get(id);
    if (!meta) throw new Error('This file is no longer in the library.');
    // With no unsaved changes, read the file again in case it changed on disk.
    if (meta.handle && !meta.modified && (await ensurePermission(meta.handle, 'read'))) {
      const f = await readHandle(meta.handle).catch(() => null);
      if (f)
        return await useFile.getState().openText(f.name, f.text, { ...meta, handle: f.handle });
    }
    const text = await library.text(id);
    await useFile.getState().openText(meta.name, text ?? '', meta);
  } catch (e) {
    fail('Couldn’t open the file', e);
  }
}

export async function newFile() {
  await flushAutosave();
  useFile.getState().newFile();
}

export async function save() {
  commitEdits();
  const f = useFile.getState();
  if (!f.handle || !backend.inPlace) return saveAs();
  try {
    await backend.write(f.handle, f.serialize());
    f.markSaved(f.name, f.handle);
    notifications.show({ message: `Saved ${f.name}`, autoClose: 1500 });
  } catch (e) {
    fail('Couldn’t save the file', e);
  }
}

export async function saveAs() {
  commitEdits();
  const f = useFile.getState();
  try {
    const saved = await backend.saveAs(f.name, f.serialize());
    if (saved) useFile.getState().markSaved(saved.name, saved.handle);
  } catch (e) {
    fail('Couldn’t save the file', e);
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
      await flushAutosave();
      useFile.getState().newFile(newGame({ fen: trimmed }));
      return true;
    } catch {
      return false;
    }
  }
  const looksLikePgn = /^\s*\[\w+\s+"/m.test(trimmed) || /\b1\.\s*[a-hNBRQKO]/.test(trimmed);
  if (!looksLikePgn || loadPgnFile(trimmed).games.length === 0) return false;
  await flushAutosave();
  await useFile.getState().openText(UNTITLED, trimmed, { isNew: true });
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
