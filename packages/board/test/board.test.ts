import { describe, expect, it } from 'vitest';
import { parseBoardFen } from 'chessops/fen';
import { parseSquare } from 'chessops/util';
import { diffPieces } from '../src/animation';
import { isPromotionRank, squareToXY, xyToSquare } from '../src/geometry';
import type { Piece, Square } from '../src/types';

const sq = (name: string) => parseSquare(name)!;
const board = (fen: string) => {
  const m = new Map<Square, Piece>();
  for (const [s, p] of parseBoardFen(fen).unwrap()) m.set(s, p);
  return m;
};
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

describe('geometry', () => {
  it('maps squares to coordinates and back for both orientations', () => {
    expect(squareToXY(sq('a1'), 'white')).toEqual([0, 7]);
    expect(squareToXY(sq('h8'), 'white')).toEqual([7, 0]);
    expect(squareToXY(sq('a1'), 'black')).toEqual([7, 0]);
    for (const o of ['white', 'black'] as const) {
      for (let s = 0; s < 64; s++) {
        const [x, y] = squareToXY(s, o);
        expect(xyToSquare(x + 0.5, y + 0.5, o)).toBe(s);
      }
    }
    expect(xyToSquare(-0.1, 3, 'white')).toBeNull();
    expect(xyToSquare(3, 8, 'white')).toBeNull();
  });

  it('knows promotion ranks', () => {
    expect(isPromotionRank(sq('e8'), 'white')).toBe(true);
    expect(isPromotionRank(sq('e1'), 'black')).toBe(true);
    expect(isPromotionRank(sq('e7'), 'white')).toBe(false);
  });
});

describe('diffPieces', () => {
  it('finds a simple move', () => {
    expect(
      diffPieces(board(START), board('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR')),
    ).toEqual([{ from: sq('e2'), to: sq('e4') }]);
  });

  it('finds both pieces in castling', () => {
    const moves = diffPieces(board('4k3/8/8/8/8/8/8/4K2R'), board('4k3/8/8/8/8/8/8/5RK1'));
    expect(moves).toContainEqual({ from: sq('e1'), to: sq('g1') });
    expect(moves).toContainEqual({ from: sq('h1'), to: sq('f1') });
  });

  it('animates a capture and a promotion from the pawn', () => {
    expect(diffPieces(board('4k3/8/8/3p4/4P3/8/8/4K3'), board('4k3/8/8/3P4/8/8/8/4K3'))).toEqual([
      { from: sq('e4'), to: sq('d5') },
    ]);
    expect(diffPieces(board('4k3/P7/8/8/8/8/8/4K3'), board('Q3k3/8/8/8/8/8/8/4K3'))).toEqual([
      { from: sq('a7'), to: sq('a8') },
    ]);
  });

  it('matches the nearest same piece', () => {
    // two white knights; the one on g1 moves to f3
    const moves = diffPieces(board('4k3/8/8/8/8/8/8/1N2K1N1'), board('4k3/8/8/8/8/5N2/8/1N2K3'));
    expect(moves).toEqual([{ from: sq('g1'), to: sq('f3') }]);
  });

  it('skips jumps where many pieces change', () => {
    expect(diffPieces(board(START), board('8/8/8/8/8/8/8/8'))).toEqual([]);
    expect(diffPieces(board('8/8/8/8/8/8/8/8'), board(START))).toEqual([]);
  });
});

describe('diffPieces tie-breaks', () => {
  it('prefers the pawn on the same file', () => {
    // after 1. e4 and a jump that also removed the d-pawn
    const moves = diffPieces(board(START), board('rnbqkbnr/pppppppp/8/8/4P3/8/PPP2PPP/RNBQKBNR'));
    expect(moves).toEqual([{ from: sq('e2'), to: sq('e4') }]);
  });
});
