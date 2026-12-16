import type { GameDoc } from '@holyoke/core';
import type { FileState } from './file';

/** A header value that says nothing ("?", "????.??.??", "*"…). */
const UNKNOWN = /^(\?|\*|\?{4}\.\?{2}\.\?{2}|-)?$/;

/** No moves, comment or drawing, and no headers worth keeping (players, a set-up position…). */
export function isBlankGame(doc: GameDoc): boolean {
  const root = doc.nodes[doc.rootId]!;
  return (
    root.children.length === 0 &&
    !root.comments.length &&
    !root.shapes.length &&
    doc.headers.every(([, v]) => UNKNOWN.test(v.trim()))
  );
}

/** A new file with nothing in it (as at first launch): shows the welcome screen; not worth keeping. */
export const isBlankFile = (f: Pick<FileState, 'isNew' | 'handle' | 'games'>, doc: GameDoc) =>
  f.isNew && !f.handle && f.games.length === 1 && isBlankGame(doc);
