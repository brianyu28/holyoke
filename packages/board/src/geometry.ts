import { squareFile, squareRank } from 'chessops/util';
import type { Color, Square } from './types';

/** Board coordinates of a square's top-left corner, in squares (0–7), for an orientation. */
export function squareToXY(sq: Square, orientation: Color): [number, number] {
  const f = squareFile(sq);
  const r = squareRank(sq);
  return orientation === 'white' ? [f, 7 - r] : [7 - f, r];
}

/** The square at board coordinates (in squares), or null if off the board. */
export function xyToSquare(x: number, y: number, orientation: Color): Square | null {
  if (!(x >= 0 && y >= 0 && x < 8 && y < 8)) return null;
  const col = Math.floor(x);
  const row = Math.floor(y);
  return orientation === 'white' ? col + (7 - row) * 8 : 7 - col + row * 8;
}

export const isLightSquare = (sq: Square): boolean => (squareFile(sq) + squareRank(sq)) % 2 === 1;

export function squareDistance(a: Square, b: Square): number {
  return Math.max(Math.abs(squareFile(a) - squareFile(b)), Math.abs(squareRank(a) - squareRank(b)));
}

/** Whether a pawn moving to `to` promotes. */
export const isPromotionRank = (to: Square, color: Color): boolean =>
  squareRank(to) === (color === 'white' ? 7 : 0);
