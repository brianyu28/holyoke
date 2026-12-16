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

export const newFileId = () => crypto.randomUUID();

const LAST_KEY = 'holyoke.lastFile';
export const lastFileId = () => localStorage.getItem(LAST_KEY);
export const setLastFileId = (id: string) => localStorage.setItem(LAST_KEY, id);
