import { squareFile, squareRank } from 'chessops/util';
import type { Piece, Square } from './types';

export interface PieceMove {
  from: Square;
  to: Square;
}

const same = (a: Piece, b: Piece) => a.color === b.color && a.role === b.role;

/** Squared straight-line distance (so e2→e4 is nearer than d2→e4). */
const dist2 = (a: Square, b: Square) =>
  (squareFile(a) - squareFile(b)) ** 2 + (squareRank(a) - squareRank(b)) ** 2;

/**
 * Work out which pieces moved between two positions, for animation. Each newly occupied square
 * is matched to the nearest vacated square with the same piece (or, for promotions, a pawn of
 * the same color). Returns [] when more than `maxMoves` pieces moved (a jump, not a move).
 */
export function diffPieces(
  prev: ReadonlyMap<Square, Piece>,
  next: ReadonlyMap<Square, Piece>,
  maxMoves = 4,
): PieceMove[] {
  const vacated: [Square, Piece][] = [];
  const occupied: [Square, Piece][] = [];
  for (const [sq, p] of prev) {
    const n = next.get(sq);
    if (!n || !same(n, p)) vacated.push([sq, p]);
  }
  for (const [sq, p] of next) {
    const o = prev.get(sq);
    if (!o || !same(o, p)) occupied.push([sq, p]);
  }
  const moves: PieceMove[] = [];
  for (const [to, piece] of occupied) {
    const pick = (ok: (p: Piece) => boolean) => {
      let best = -1;
      vacated.forEach(([from, p], i) => {
        if (ok(p) && (best < 0 || dist2(from, to) < dist2(vacated[best]![0], to))) best = i;
      });
      return best;
    };
    let i = pick((p) => same(p, piece));
    if (i < 0) i = pick((p) => p.role === 'pawn' && p.color === piece.color); // promotion
    if (i < 0) continue;
    moves.push({ from: vacated[i]![0], to });
    vacated.splice(i, 1);
  }
  return moves.length > maxMoves ? [] : moves;
}
