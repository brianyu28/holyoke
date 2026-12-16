import { chessgroundDests } from 'chessops/compat';
import { parseSquare, parseUci } from 'chessops/util';
import { positionFromFen, toStandardUci, type GameDoc, type NodeId } from '@holyoke/core';
import type { BoardShape, Color, Square } from '@holyoke/board';
import type { Analysis } from '@holyoke/engine';

export interface BoardView {
  fen: string;
  turnColor: Color;
  dests: Map<Square, Square[]>;
  lastMove?: [Square, Square];
  check?: Square;
  shapes: BoardShape[];
  autoShapes: BoardShape[];
}

/** Squares of a UCI move as shown on the board (castling as king-to-destination). */
export function moveSquares(parentFen: string, uci: string): [Square, Square] | undefined {
  const std = toStandardUci(positionFromFen(parentFen), uci);
  const m = parseUci(std);
  return m && 'from' in m ? [m.from, m.to] : undefined;
}

/** Everything the board needs to show the position at `id`. */
export function boardView(
  doc: GameDoc,
  id: NodeId,
  options: { variationArrows: boolean; nextChild?: NodeId },
): BoardView {
  const node = doc.nodes[id]!;
  const pos = positionFromFen(node.fen);

  const dests = new Map<Square, Square[]>();
  for (const [from, tos] of chessgroundDests(pos)) {
    dests.set(
      parseSquare(from)!,
      tos.map((t) => parseSquare(t)!),
    );
  }

  const parent = node.parentId ? doc.nodes[node.parentId] : undefined;
  const lastMove = parent ? moveSquares(parent.fen, node.uci) : undefined;
  const check = pos.isCheck() ? pos.board.kingOf(pos.turn) : undefined;

  const shapes: BoardShape[] = node.shapes.map((s) => ({ from: s.from, to: s.to, brush: s.color }));

  const autoShapes: BoardShape[] = [];
  if (options.variationArrows && node.children.length) {
    const next = options.nextChild ?? node.children[0];
    for (const cid of node.children) {
      const sq = moveSquares(node.fen, doc.nodes[cid]!.uci);
      if (!sq) continue;
      const isNext = cid === next;
      autoShapes.push({
        from: sq[0],
        to: sq[1],
        brush: isNext ? 'blue' : 'paleBlue',
        opacity: isNext ? 0.7 : 0.35,
      });
    }
    // draw the "next" arrow on top
    autoShapes.sort((a, b) => (a.brush === 'blue' ? 1 : 0) - (b.brush === 'blue' ? 1 : 0));
  }

  return {
    fen: node.fen,
    turnColor: pos.turn,
    dests,
    lastMove,
    check: check ?? undefined,
    shapes,
    autoShapes,
  };
}

/** Arrows for the engine's suggestions: the best move strong, the alternatives faint. */
export function engineArrows(analysis: Analysis | null, fen: string): BoardShape[] {
  if (!analysis || analysis.fen !== fen) return [];
  const out: BoardShape[] = [];
  analysis.lines.forEach((line, i) => {
    const sq = line.pv[0] && moveSquares(fen, line.pv[0]);
    if (sq && !out.some((s) => s.from === sq[0] && s.to === sq[1])) {
      out.push({
        from: sq[0],
        to: sq[1],
        brush: 'engine',
        dashed: true, // (the game's own moves are solid)
        opacity: i === 0 ? 0.85 : 0.4,
      });
    }
  });
  return out.toReversed(); // best on top
}
