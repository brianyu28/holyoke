import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import type { GameDoc } from './types';

enablePatches();

export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inverse: Patch[];
  /** Caller data restored with the entry, e.g. the cursor before and after the edit. */
  meta?: Readonly<Record<string, unknown>>;
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export interface HistoryStep {
  doc: GameDoc;
  history: History;
  /** The entry that was undone or redone. */
  entry: HistoryEntry;
}

export const emptyHistory = (): History => ({ past: [], future: [] });

export interface EditResult<R> {
  doc: GameDoc;
  result: R;
  /** Null when the recipe changed nothing. */
  entry: HistoryEntry | null;
}

/**
 * Run edit commands on an immutable doc. Returns the new doc (structurally shared with the old
 * one), the recipe's return value, and the patches needed to undo/redo it.
 */
export function edit<R>(doc: GameDoc, label: string, recipe: (draft: GameDoc) => R): EditResult<R> {
  let result!: R;
  const [next, patches, inverse] = produceWithPatches(doc, (draft: Draft<GameDoc>) => {
    result = recipe(draft as GameDoc);
  });
  return {
    doc: next,
    result,
    entry: patches.length ? { label, patches, inverse } : null,
  };
}

const LIMIT = 500;

export function record(history: History, entry: HistoryEntry | null): History {
  if (!entry) return history;
  return { past: [...history.past, entry].slice(-LIMIT), future: [] };
}

export function undo(doc: GameDoc, history: History): HistoryStep | null {
  const entry = history.past.at(-1);
  if (!entry) return null;
  return {
    entry,
    doc: applyPatches(doc, entry.inverse),
    history: { past: history.past.slice(0, -1), future: [entry, ...history.future] },
  };
}

export function redo(doc: GameDoc, history: History): HistoryStep | null {
  const entry = history.future[0];
  if (!entry) return null;
  return {
    entry,
    doc: applyPatches(doc, entry.patches),
    history: { past: [...history.past, entry], future: history.future.slice(1) },
  };
}
