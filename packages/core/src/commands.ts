/**
 * Edit commands. Each mutates the doc it's given, so call them inside `edit()` (history.ts),
 * which runs them on an Immer draft and records undo patches.
 */
import { createNode } from './game';
import { nagGroup } from './nag';
import { playUci, positionFromFen } from './position';
import type { Evaluation, GameDoc, MoveNode, NodeId, Shape } from './types';

function node(doc: GameDoc, id: NodeId): MoveNode {
  const n = doc.nodes[id];
  if (!n) throw new Error(`No node ${id}`);
  return n;
}

function siblings(doc: GameDoc, id: NodeId): NodeId[] {
  const n = node(doc, id);
  if (!n.parentId) throw new Error('The root has no siblings');
  return node(doc, n.parentId).children;
}

/**
 * Play a move after `at`. Follows an existing child with the same move; otherwise adds a new
 * child at the end (a new variation, or the main line if there were no moves).
 * Returns the child's id, or null if the move is illegal.
 */
export function addMove(doc: GameDoc, at: NodeId, uci: string): NodeId | null {
  const parent = node(doc, at);
  const played = playUci(positionFromFen(parent.fen), uci);
  if (!played) return null;
  const existing = parent.children.find((c) => node(doc, c).uci === played.uci);
  if (existing) return existing;
  return createNode(doc, { parentId: at, ...played, ply: parent.ply + 1 }).id;
}

/** Play a move and make it the main continuation at `at` (ChessBase "new main line"). */
export function addMainMove(doc: GameDoc, at: NodeId, uci: string): NodeId | null {
  const id = addMove(doc, at, uci);
  if (id) moveVariation(doc, id, 0);
  return id;
}

/** Replace everything after `at` with this move ("overwrite"). */
export function overwriteMove(doc: GameDoc, at: NodeId, uci: string): NodeId | null {
  const id = addMove(doc, at, uci);
  if (!id) return null;
  for (const c of node(doc, at).children.slice()) if (c !== id) deleteNode(doc, c);
  return id;
}

/** Play a sequence of moves (e.g. an engine line). Returns the last node, or null if any is illegal. */
export function addLine(doc: GameDoc, at: NodeId, ucis: readonly string[]): NodeId | null {
  let cur = at;
  for (const uci of ucis) {
    const next = addMove(doc, cur, uci);
    if (!next) return null;
    cur = next;
  }
  return cur;
}

/** Delete a node and everything after it. */
export function deleteNode(doc: GameDoc, id: NodeId): void {
  const n = node(doc, id);
  if (!n.parentId) throw new Error('Cannot delete the root');
  const sib = node(doc, n.parentId).children;
  sib.splice(sib.indexOf(id), 1);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    stack.push(...node(doc, cur).children);
    delete doc.nodes[cur];
  }
}

/** Delete every continuation after `id` ("delete from here", keeping this move). */
export function truncateAfter(doc: GameDoc, id: NodeId): void {
  for (const c of node(doc, id).children.slice()) deleteNode(doc, c);
}

/** Move a node to a new position among its siblings (0 = main continuation). */
export function moveVariation(doc: GameDoc, id: NodeId, index: number): void {
  const sib = siblings(doc, id);
  const from = sib.indexOf(id);
  const to = Math.max(0, Math.min(index, sib.length - 1));
  if (from === to) return;
  sib.splice(from, 1);
  sib.splice(to, 0, id);
}

/** Move a variation up one slot at the point where it branches off. */
export function promoteVariation(doc: GameDoc, id: NodeId): void {
  const branch = branchNode(doc, id);
  if (!branch) return;
  moveVariation(doc, branch, siblings(doc, branch).indexOf(branch) - 1);
}

/** Move a variation down one slot at the point where it branches off. */
export function demoteVariation(doc: GameDoc, id: NodeId): void {
  let cur = node(doc, id);
  // walk up to the nearest node that has a later sibling to swap with
  while (cur.parentId) {
    const sib = siblings(doc, cur.id);
    const i = sib.indexOf(cur.id);
    if (i < sib.length - 1) {
      moveVariation(doc, cur.id, i + 1);
      return;
    }
    cur = node(doc, cur.parentId);
  }
}

/** Make the whole path from the root to `id` the main line. */
export function makeMainline(doc: GameDoc, id: NodeId): void {
  for (let cur = node(doc, id); cur.parentId; cur = node(doc, cur.parentId)) {
    moveVariation(doc, cur.id, 0);
  }
}

/** The first node on the path to `id` that isn't its parent's main continuation. */
function branchNode(doc: GameDoc, id: NodeId): NodeId | null {
  for (let cur = node(doc, id); cur.parentId; cur = node(doc, cur.parentId)) {
    if (siblings(doc, cur.id).indexOf(cur.id) > 0) return cur.id;
  }
  return null;
}

export function setComments(doc: GameDoc, id: NodeId, comments: readonly string[]): void {
  node(doc, id).comments = comments.map((c) => c.trim()).filter(Boolean);
}

export function setStartingComments(doc: GameDoc, id: NodeId, comments: readonly string[]): void {
  node(doc, id).startingComments = comments.map((c) => c.trim()).filter(Boolean);
}

/** Set (or clear) a position's `[%eval]`. */
export function setEval(doc: GameDoc, id: NodeId, evaluation: Evaluation | undefined): void {
  const n = node(doc, id);
  if (evaluation) n.eval = evaluation;
  else delete n.eval;
}

/** Toggle a NAG. Setting one from an exclusive group (e.g. `!` vs `?`) replaces the other. */
export function toggleNag(doc: GameDoc, id: NodeId, nag: number): void {
  const n = node(doc, id);
  if (n.nags.includes(nag)) {
    n.nags = n.nags.filter((x) => x !== nag);
    return;
  }
  const group = nagGroup(nag);
  n.nags = [...n.nags.filter((x) => !group?.includes(x)), nag];
}

export function setNags(doc: GameDoc, id: NodeId, nags: readonly number[]): void {
  node(doc, id).nags = [...new Set(nags)];
}

export function setShapes(doc: GameDoc, id: NodeId, shapes: readonly Shape[]): void {
  node(doc, id).shapes = [...shapes];
}

/**
 * Toggle an arrow or circle the way lichess does: the same shape in the same color removes it,
 * the same squares in another color recolors it.
 */
export function toggleShape(doc: GameDoc, id: NodeId, shape: Shape): void {
  const n = node(doc, id);
  const i = n.shapes.findIndex((s) => s.from === shape.from && s.to === shape.to);
  if (i < 0) n.shapes.push({ ...shape });
  else if (n.shapes[i]!.color === shape.color) n.shapes.splice(i, 1);
  else n.shapes[i] = { ...shape };
}

/** Remove comments, NAGs, shapes and evals from one node, or from the whole game. */
export function clearAnnotations(doc: GameDoc, id?: NodeId): void {
  const targets = id ? [node(doc, id)] : Object.values(doc.nodes);
  for (const n of targets) {
    n.comments = [];
    n.startingComments = [];
    n.nags = [];
    n.shapes = [];
    delete n.eval;
  }
}

/** Set a header; `null` removes it. New headers are appended. */
export function setHeader(doc: GameDoc, name: string, value: string | null): void {
  const i = doc.headers.findIndex(([k]) => k === name);
  if (value === null) {
    if (i >= 0) doc.headers.splice(i, 1);
  } else if (i >= 0) doc.headers[i] = [name, value];
  else doc.headers.push([name, value]);
}
