import type { GameDoc, NodeId } from '@holyoke/core';

/** A node's place in the tree view's grid: `col` is the depth (moves from the start). */
export interface TreeCell {
  id: NodeId;
  col: number;
  row: number;
}

export interface TreeLayout {
  cells: Map<NodeId, TreeCell>;
  cols: number;
  rows: number;
}

/**
 * - `clear`: lines don't cross. Branches from later moves sit nearest their line and earlier
 *   ones further away, so the connector down to a variation only passes through empty space.
 *   Takes more rows.
 * - `compact`: variations in PGN order, each on the first row with room. Packs the tree
 *   tighter, but connectors can cross other lines.
 */
export type TreeLayoutMode = 'clear' | 'compact';

/**
 * Lay the game tree out on a grid, Sabaki-style: the main line on row 0, each variation on a
 * row below its parent. The connector to a variation leaves its parent, drops down halfway
 * between the parent's column and the next (x = col + 0.5), then joins the variation's first
 * move, so it never runs through a move.
 */
export function layoutTree(doc: GameDoc, mode: TreeLayoutMode = 'clear'): TreeLayout {
  const cells = new Map<NodeId, TreeCell>();
  const taken: [number, number][][] = []; // per row: occupied column ranges (fractional)
  const clear = mode === 'clear';
  let cols = 0;

  const free = (row: number, from: number, to: number) =>
    !(taken[row] ?? []).some(([a, b]) => a <= to && from <= b);
  // Would a connector dropping at x cut through a line in this row? (Running down the same
  // drop as a sibling variation is fine: that's a shared trunk, not a crossing.)
  const blocks = (row: number, x: number) => (taken[row] ?? []).some(([a, b]) => a < x && x <= b);

  // Lines to place: [first move, parent's row, parent's column]
  const stack: [NodeId, number, number][] = [[doc.rootId, -1, -1]];
  while (stack.length) {
    const [start, parentRow, parentCol] = stack.pop()!;
    const line: NodeId[] = [];
    for (let id: NodeId | undefined = start; id; id = doc.nodes[id]!.children[0]) line.push(id);
    const startCol = depth(doc, start);
    const endCol = startCol + line.length - 1;

    // Clear: a line claims its row from its connector's drop. Compact: from the parent's
    // column, which keeps a little distance between neighbouring lines.
    const from = clear && parentRow >= 0 ? parentCol + 0.5 : Math.max(parentCol, 0);
    let row = parentRow + 1;
    let open = true; // the drop so far crosses nothing
    while (!free(row, from, endCol)) {
      if (blocks(row, from)) open = false;
      row++;
    }
    // reserve the drop, so later lines don't run across it
    if (clear && open)
      for (let r = parentRow + 1; r < row; r++) (taken[r] ??= []).push([from, from]);
    (taken[row] ??= []).push([from, endCol]);
    cols = Math.max(cols, endCol + 1);
    line.forEach((id, i) => cells.set(id, { id, col: startCol + i, row }));

    const branches: [NodeId, number, number][] = [];
    line.forEach((id, i) => {
      for (const alt of doc.nodes[id]!.children.slice(1)) branches.push([alt, row, startCol + i]);
    });
    // Clear: branches from later moves first; compact: PGN order. (The sort is stable, so
    // variations of the same move stay in PGN order.)
    if (clear) branches.sort((a, b) => b[2] - a[2]);
    stack.push(...branches.toReversed());
  }
  return { cells, cols, rows: taken.length };
}

/** Moves from the start position (the root is 0). */
function depth(doc: GameDoc, id: NodeId): number {
  return doc.nodes[id]!.ply - doc.nodes[doc.rootId]!.ply;
}
