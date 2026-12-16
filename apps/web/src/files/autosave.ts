import { serializePgnFile } from '@holyoke/core';
import { useFile, type FileState } from '../state/file';
import { library, setLastFileId } from './library';

const DELAY_MS = 800;
let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

/** A new, untouched, empty file isn't worth keeping (it would clutter Recent files). */
const pristine = (f: FileState) =>
  f.isNew && !f.modified && f.games.length === 1 && f.games[0]!.raw === null;

function write(f: FileState): Promise<void> {
  if (pristine(f)) return writing;
  setLastFileId(f.id);
  const text = serializePgnFile({ games: [...f.games] });
  const meta = {
    id: f.id,
    name: f.name,
    handle: f.handle,
    modified: f.modified,
    isNew: f.isNew,
    activeIndex: f.activeIndex,
    gameCount: f.games.length,
    size: text.length,
    updatedAt: Date.now(),
  };
  writing = writing
    .then(() => library.put(meta, text))
    .catch((e: unknown) => console.error('Autosave failed', e));
  return writing;
}

/** Drop a pending write of the open file (it's being discarded). */
export function cancelAutosave() {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Change the library after any writes in progress, so a late write can't undo the change. */
export function afterWrites(change: () => Promise<void>): Promise<void> {
  writing = writing
    .then(change)
    .catch((e: unknown) => console.error('Couldn’t update the library', e));
  return writing;
}

/** Write the open file to the library now. */
export function flushAutosave(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  return write(useFile.getState());
}

/** Keep the library copy of the open file up to date. */
export function startAutosave() {
  const unsubscribe = useFile.subscribe((s, prev) => {
    if (s.revision === prev.revision) return;
    if (s.id !== prev.id) {
      // Another file was opened: finish saving the previous one, then save this one.
      if (timer) void write(prev);
      void flushAutosave();
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void flushAutosave(), DELAY_MS);
  });
  const onHide = () => {
    if (timer) void flushAutosave();
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (!timer) return;
    void flushAutosave();
    e.preventDefault(); // the write may not finish before the page goes away
  };
  addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onHide);
  addEventListener('beforeunload', onBeforeUnload);
  return () => {
    unsubscribe();
    removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onHide);
    removeEventListener('beforeunload', onBeforeUnload);
  };
}
