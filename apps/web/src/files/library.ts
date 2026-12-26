import type { FileRef } from './backends';
import { createStore, del, entries, get, set, type UseStore } from 'idb-keyval';

/**
 * The local library: every file opened or created is kept in IndexedDB, including unsaved
 * edits (autosaved), so nothing is lost on reload, and so Safari, which can't save in place,
 * is still safe to use. Metadata and text are stored separately so listing is cheap.
 */
export interface LibraryMeta {
  id: string;
  name: string;
  /** For saving in place again later (Chromium only; needs permission again). */
  handle: FileRef | null;
  /** Edited since last saved to disk (or never saved). */
  modified: boolean;
  /** Never saved to disk. */
  isNew: boolean;
  activeIndex: number;
  gameCount: number;
  size: number;
  updatedAt: number;
}

let stores: { meta: UseStore; text: UseStore } | null = null;
const db = () =>
  (stores ??= {
    meta: createStore('holyoke-library-meta', 'meta'),
    text: createStore('holyoke-library-text', 'text'),
  });

export const library = {
  async list(): Promise<LibraryMeta[]> {
    const all = await entries<string, LibraryMeta>(db().meta);
    return all.map(([, m]) => m).toSorted((a, b) => b.updatedAt - a.updatedAt);
  },
  get: (id: string) => get<LibraryMeta>(id, db().meta),
  text: (id: string) => get<string>(id, db().text),
  async put(meta: LibraryMeta, text: string) {
    await set(meta.id, text, db().text);
    await set(meta.id, meta, db().meta);
  },
  async remove(id: string) {
    await del(id, db().meta);
    await del(id, db().text);
  },
};

/** A random UUID. `crypto.randomUUID` needs a secure context, which a LAN dev server isn't. */
export function newFileId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40; // version 4
  b[8] = (b[8]! & 0x3f) | 0x80; // variant 1
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const LAST_KEY = 'holyoke.lastFile';
export const lastFileId = () => localStorage.getItem(LAST_KEY);
let remembering = true;
export const setLastFileId = (id: string) => {
  if (remembering) localStorage.setItem(LAST_KEY, id);
};
/** Whether this window's file is the one to reopen next time (the desktop app has several). */
export const rememberLastFile = (on: boolean) => {
  remembering = on;
};
