/**
 * How files are opened and saved, depending on what the platform offers:
 *
 * - **File System Access** (Chrome, Edge, installed Chromium PWAs): real file handles, so
 *   Save writes the file in place.
 * - **Fallback** (Safari, Firefox, iOS): open with a file input; saving downloads a copy, or
 *   on touch devices opens the share sheet ("Save to Files" on iOS).
 *
 * The desktop app gets a native backend in Phase 9.
 */

export interface OpenedFile {
  name: string;
  text: string;
  /** Handle for saving in place, when the platform has them. */
  handle: FileSystemFileHandle | null;
}

export interface SavedFile {
  name: string;
  handle: FileSystemFileHandle | null;
}

export interface FileBackend {
  /** Whether Save can write back to the opened file. */
  readonly inPlace: boolean;
  /** Ask the user for files to open. Resolves to [] when cancelled. */
  open(): Promise<OpenedFile[]>;
  /** Write to a file opened earlier (asking for permission if needed). */
  write(handle: FileSystemFileHandle, text: string): Promise<void>;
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

export async function readHandle(handle: FileSystemFileHandle): Promise<OpenedFile> {
  const file = await handle.getFile();
  return { name: file.name, text: await file.text(), handle };
}

/** Ask for permission on a stored handle. Must be called from a user gesture. */
export async function ensurePermission(
  handle: FileSystemFileHandle,
  mode: FileSystemPermissionMode,
): Promise<boolean> {
  if ((await handle.queryPermission?.({ mode })) === 'granted') return true;
  return (await handle.requestPermission?.({ mode })) === 'granted';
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
  async write(handle, text) {
    if (!(await ensurePermission(handle, 'readwrite'))) {
      throw new Error(`Permission to save ${handle.name} was denied.`);
    }
    const w = await handle.createWritable();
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

export const backend: FileBackend =
  typeof window !== 'undefined' && 'showOpenFilePicker' in window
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
