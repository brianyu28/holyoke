import type { GameDoc, MoveNode, NodeId } from './types';

const get = (doc: GameDoc, id: NodeId): MoveNode => {
  const n = doc.nodes[id];
  if (!n) throw new Error(`No node ${id}`);
  return n;
};

/** Ids from the first move to `id` (inclusive; excludes the root). */
export function pathTo(doc: GameDoc, id: NodeId): NodeId[] {
  const path: NodeId[] = [];
  for (let n = get(doc, id); n.parentId; n = get(doc, n.parentId)) path.push(n.id);
  return path.toReversed();
}

/** Ids following the main continuation after `id` (exclusive). */
export function continuation(doc: GameDoc, id: NodeId): NodeId[] {
  const out: NodeId[] = [];
  for (let n = get(doc, id); n.children[0]; n = get(doc, n.children[0])) out.push(n.children[0]);
  return out;
}

/** The game's main line, excluding the root. */
export const mainline = (doc: GameDoc): NodeId[] => continuation(doc, doc.rootId);

/** The last node reached by following main continuations from `id`. */
export function lineEnd(doc: GameDoc, id: NodeId): NodeId {
  return continuation(doc, id).at(-1) ?? id;
}

/** True if `id` is on the game's main line (or is the root). */
export function isMainline(doc: GameDoc, id: NodeId): boolean {
  for (let n = get(doc, id); n.parentId; n = get(doc, n.parentId)) {
    if (get(doc, n.parentId).children[0] !== n.id) return false;
  }
  return true;
}

/** Number of variations `id` is nested inside (0 = main line). */
export function variationDepth(doc: GameDoc, id: NodeId): number {
  let depth = 0;
  for (let n = get(doc, id); n.parentId; n = get(doc, n.parentId)) {
    if (get(doc, n.parentId).children[0] !== n.id) depth++;
  }
  return depth;
}

/** Nearest ancestor (exclusive) with more than one child, or the root. */
export function previousBranchPoint(doc: GameDoc, id: NodeId): NodeId {
  let n = get(doc, id);
  while (n.parentId) {
    n = get(doc, n.parentId);
    if (n.children.length > 1) return n.id;
  }
  return n.id;
}

/** Next node along the main continuation (exclusive) with more than one child, or the line end. */
export function nextBranchPoint(doc: GameDoc, id: NodeId): NodeId {
  let n = get(doc, id);
  while (n.children[0]) {
    n = get(doc, n.children[0]);
    if (n.children.length > 1) return n.id;
  }
  return n.id;
}

/** Whether a node is an ancestor of (or equal to) another. */
export function isAncestor(doc: GameDoc, ancestor: NodeId, id: NodeId): boolean {
  for (
    let n: MoveNode | undefined = get(doc, id);
    n;
    n = n.parentId ? doc.nodes[n.parentId] : undefined
  ) {
    if (n.id === ancestor) return true;
  }
  return false;
}

/** "12." for a white move, "12..." for a black move. */
export function moveNumber(node: Pick<MoveNode, 'ply'>): string {
  const before = node.ply - 1; // ply of the position the move was played from
  return `${Math.floor(before / 2) + 1}${before % 2 === 0 ? '.' : '...'}`;
}

/** Whether the move leading to `node` was played by white. */
export const isWhiteMove = (node: Pick<MoveNode, 'ply'>): boolean => (node.ply - 1) % 2 === 0;

/** Every node id in depth-first PGN order (root first). */
export function walk(doc: GameDoc, from: NodeId = doc.rootId): NodeId[] {
  const out: NodeId[] = [];
  const stack = [from];
  while (stack.length) {
    const id = stack.pop()!;
    out.push(id);
    stack.push(...[...get(doc, id).children].toReversed());
  }
  return out;
}

/**
 * A copy of the game with only the moves leading to `id`: annotations along the way are kept,
 * other variations and the moves after `id` are dropped.
 */
export function extractLine(doc: GameDoc, id: NodeId): GameDoc {
  const path = [doc.rootId, ...pathTo(doc, id)];
  const nodes: Record<NodeId, MoveNode> = {};
  path.forEach((nid, i) => {
    const next = path[i + 1];
    nodes[nid] = { ...structuredClone(get(doc, nid)), children: next ? [next] : [] };
  });
  return {
    headers: doc.headers.map(([k, v]): [string, string] => [k, v]),
    rootId: doc.rootId,
    nodes,
    nextId: doc.nextId,
  };
}
