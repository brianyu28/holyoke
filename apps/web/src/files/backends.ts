import { invoke, isDesktop } from '../desktop';
import { useFile } from '../state/file';
import { claimFile, reportWindow } from './windows';

/**
 * How files are opened and saved, depending on what the platform offers:
 *
 * - **File System Access** (Chrome, Edge, installed Chromium PWAs): real file handles, so
 *   Save writes the file in place.
 * - **Fallback** (Safari, Firefox, iOS): open with a file input; saving downloads a copy, or
 *   on touch devices opens the share sheet ("Save to Files" on iOS).
 *
 * - **Desktop** (the Tauri app): native open/save dialogs and files by path.
 */

/** A file on disk, from the desktop app. */
export interface DesktopFile {
  kind: 'desktop';
  path: string;
  name: string;
}

/** Where an opened file lives, for saving in place: a browser file handle, or a path. */
export type FileRef = FileSystemFileHandle | DesktopFile;

export const isDesktopFile = (ref: FileRef): ref is DesktopFile => ref.kind === 'desktop';

export interface OpenedFile {
  name: string;
  text: string;
  /** For saving in place, when the platform can. */
  handle: FileRef | null;
}

export interface SavedFile {
  name: string;
  handle: FileRef | null;
}

export interface FileBackend {
  /** Whether Save can write back to the opened file. */
  readonly inPlace: boolean;
  /** Ask the user for files to open. Resolves to [] when cancelled. */
  open(): Promise<OpenedFile[]>;
  /** Write to a file opened earlier (asking for permission if needed). */
  write(ref: FileRef, text: string): Promise<void>;
  /** Save under a new name. Resolves to null when cancelled. */
  saveAs(suggestedName: string, text: string): Promise<SavedFile | null>;
}

const PGN_TYPES: FilePickerAcceptType[] = [
  {
    description: 'PGN files',
    accept: { 'application/x-chess-pgn': ['.pgn'], 'text/plain': ['.txt'] },
  },
];

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Read a file again (its current contents on disk). */
export async function readHandle(ref: FileRef): Promise<OpenedFile> {
  if (isDesktopFile(ref)) return readDesktopFile(ref.path);
  const file = await ref.getFile();
  return { name: file.name, text: await file.text(), handle: ref };
}

/** Ask for permission on a stored handle. Must be called from a user gesture. */
export async function ensurePermission(
  ref: FileRef,
  mode: FileSystemPermissionMode,
): Promise<boolean> {
  if (isDesktopFile(ref)) return true; // (the desktop app reads and writes .pgn files freely)
  if ((await ref.queryPermission?.({ mode })) === 'granted') return true;
  return (await ref.requestPermission?.({ mode })) === 'granted';
}

/** Whether two refs are the same file. */
export async function sameFile(a: FileRef, b: FileRef): Promise<boolean> {
  if (isDesktopFile(a) || isDesktopFile(b)) {
    return isDesktopFile(a) && isDesktopFile(b) && a.path === b.path;
  }
  return a.isSameEntry(b);
}

export const fsAccessBackend: FileBackend = {
  inPlace: true,
  async open() {
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, types: PGN_TYPES });
      return await Promise.all(handles.map(readHandle));
    } catch (e) {
      if (isAbort(e)) return [];
      throw e;
    }
  },
  async write(ref, text) {
    if (isDesktopFile(ref)) throw new Error('Not a browser file');
    if (!(await ensurePermission(ref, 'readwrite'))) {
      throw new Error(`Permission to save ${ref.name} was denied.`);
    }
    const w = await ref.createWritable();
    await w.write(text);
    await w.close();
  },
  async saveAs(suggestedName, text) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName, types: PGN_TYPES });
      await fsAccessBackend.write(handle, text);
      return { name: handle.name, handle };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },
};

/** Read files chosen in an `<input type=file>`. */
export function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.pgn,.txt,application/x-chess-pgn,text/plain';
    input.addEventListener('change', () => resolve([...(input.files ?? [])]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

export const fallbackBackend: FileBackend = {
  inPlace: false,
  async open() {
    const files = await pickFiles();
    return Promise.all(
      files.map(async (f) => ({ name: f.name, text: await f.text(), handle: null })),
    );
  },
  write() {
    return Promise.reject(new Error('Saving in place is not supported here.'));
  },
  async saveAs(name, text) {
    const file = new File([text], name, { type: 'application/x-chess-pgn' });
    // On phones and tablets, the share sheet is the way to save to Files.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return { name, handle: null };
      } catch (e) {
        if (isAbort(e)) return null;
        // fall through to a download
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { name, handle: null };
  },
};

// ---- desktop ----

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const desktopFile = (path: string): DesktopFile => ({
  kind: 'desktop',
  path,
  name: baseName(path),
});

export async function readDesktopFile(path: string): Promise<OpenedFile> {
  const text = await invoke<string>('read_pgn', { path });
  return { name: baseName(path), text, handle: desktopFile(path) };
}

const DIALOG_FILTERS = [{ name: 'PGN files', extensions: ['pgn'] }];

export const desktopBackend: FileBackend = {
  inPlace: true,
  async open() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: true, directory: false, filters: DIALOG_FILTERS });
    const paths = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
    return Promise.all(paths.map(readDesktopFile));
  },
  async write(ref, text) {
    if (!isDesktopFile(ref)) throw new Error('Not a desktop file');
    await invoke('write_pgn', { path: ref.path, text });
  },
  async saveAs(suggestedName, text) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    let path = await save({ defaultPath: suggestedName, filters: DIALOG_FILTERS });
    if (!path) return null;
    if (!/\.(pgn|txt)$/i.test(path)) path += '.pgn';
    if (!(await claimFile({ id: useFile.getState().id, path }, false))) {
      throw new Error(`${baseName(path)} is open in another window. Close it there first.`);
    }
    try {
      await invoke('write_pgn', { path, text });
    } catch (e) {
      void reportWindow(); // (it's still the file it was)
      throw e;
    }
    return { name: baseName(path), handle: desktopFile(path) };
  },
};

export const backend: FileBackend = isDesktop
  ? desktopBackend
  : typeof window !== 'undefined' && 'showOpenFilePicker' in window
    ? fsAccessBackend
    : fallbackBackend;

/** Files dropped on the page, with handles where the browser provides them. */
export async function droppedFiles(dt: DataTransfer): Promise<OpenedFile[]> {
  const items = [...dt.items].filter((i) => i.kind === 'file');
  const out = await Promise.all(
    items.map(async (item): Promise<OpenedFile | null> => {
      const handle = await item.getAsFileSystemHandle?.().catch(() => null);
      if (handle?.kind === 'file') return readHandle(handle as FileSystemFileHandle);
      const file = item.getAsFile();
      return file ? { name: file.name, text: await file.text(), handle: null } : null;
    }),
  );
  return out.filter((f) => f !== null);
}
