import { Chess, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { makeUci, parseUci } from 'chessops/util';
import type { Move, NormalMove } from 'chessops/types';
import type { GameDoc, NodeId } from './types';

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function positionFromFen(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export function positionAt(doc: GameDoc, id: NodeId): Chess {
  const node = doc.nodes[id];
  if (!node) throw new Error(`No node ${id}`);
  return positionFromFen(node.fen);
}

export const fenOf = (pos: Chess): string => makeFen(pos.toSetup());

/** Ply of a position: 0 = white to play move 1. */
export const plyOf = (pos: Chess): number =>
  (pos.fullmoves - 1) * 2 + (pos.turn === 'white' ? 0 : 1);

export interface PlayedMove {
  san: string;
  /** chessops form (castling as king-takes-rook). */
  uci: string;
  fen: string;
}

/**
 * Validate and play a UCI move (standard `e1g1` or chessops `e1h1` castling, with or without
 * promotion suffix). Returns null if illegal.
 */
export function playUci(pos: Chess, uci: string): PlayedMove | null {
  const parsed = parseUci(uci);
  if (!parsed || !('from' in parsed)) return null; // drops are not supported
  return playMove(pos, parsed);
}

export function playMove(pos: Chess, move: Move): PlayedMove | null {
  const m = normalizeMove(pos, move) as NormalMove;
  if (!pos.isLegal(m)) return null;
  const san = makeSan(pos, m);
  const next = pos.clone();
  next.play(m);
  return { san, uci: makeUci(m), fen: fenOf(next) };
}

/** Convert chessops castling (e1h1) to standard UCI (e1g1) for engines. */
export function toStandardUci(pos: Chess, uci: string): string {
  const m = parseUci(uci);
  if (!m || !('from' in m)) return uci;
  const piece = pos.board.get(m.from);
  const target = pos.board.get(m.to);
  if (piece?.role === 'king' && target?.role === 'rook' && target.color === piece.color) {
    const rank = uci[1];
    return uci.slice(0, 2) + (m.to > m.from ? 'g' : 'c') + rank;
  }
  return uci;
}
