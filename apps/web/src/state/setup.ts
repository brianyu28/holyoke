import { Board } from 'chessops/board';
import { Chess } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { SquareSet } from 'chessops/squareSet';
import { parseSquare } from 'chessops/util';
import type { Color, Piece, Square } from 'chessops/types';

/** The position being set up in the editor. */
export interface SetupState {
  board: Board;
  turn: Color;
  /** Castling rights the user asked for (only valid ones are written). */
  castling: Record<CastleRight, boolean>;
  ep: Square | undefined;
  halfmoves: number;
  fullmoves: number;
}

export type CastleRight = 'K' | 'Q' | 'k' | 'q';
export const CASTLE_RIGHTS: readonly CastleRight[] = ['K', 'Q', 'k', 'q'];

/** King and rook squares each right needs (standard chess). */
const CASTLE_SQUARES: Record<CastleRight, { king: Square; rook: Square; color: Color }> = {
  K: { king: parseSquare('e1')!, rook: parseSquare('h1')!, color: 'white' },
  Q: { king: parseSquare('e1')!, rook: parseSquare('a1')!, color: 'white' },
  k: { king: parseSquare('e8')!, rook: parseSquare('h8')!, color: 'black' },
  q: { king: parseSquare('e8')!, rook: parseSquare('a8')!, color: 'black' },
};

const is = (p: Piece | undefined, color: Color, role: Piece['role']) =>
  p?.color === color && p.role === role;

/** Whether the king and rook are where a castling right needs them. */
export function canCastle(board: Board, right: CastleRight): boolean {
  const { king, rook, color } = CASTLE_SQUARES[right];
  return is(board.get(king), color, 'king') && is(board.get(rook), color, 'rook');
}

/**
 * Squares a pawn could be captured on en passant: the side to move's opponent has a pawn that
 * could just have advanced two squares past it.
 */
export function epCandidates(board: Board, turn: Color): Square[] {
  const out: Square[] = [];
  const them: Color = turn === 'white' ? 'black' : 'white';
  // White to move: a black pawn on rank 5 that came from rank 7 through rank 6.
  const [pawnRank, passRank, fromRank] = turn === 'white' ? [4, 5, 6] : [3, 2, 1];
  for (let file = 0; file < 8; file++) {
    const pawn = board.get(pawnRank * 8 + file);
    if (
      is(pawn, them, 'pawn') &&
      !board.get(passRank * 8 + file) &&
      !board.get(fromRank * 8 + file)
    ) {
      out.push(passRank * 8 + file);
    }
  }
  return out;
}

export function setupFromFen(fen: string): SetupState | null {
  const parsed = parseFen(fen.trim());
  if (parsed.isErr) return null;
  const s = parsed.value;
  const castling = Object.fromEntries(
    CASTLE_RIGHTS.map((r) => [r, s.castlingRights.has(CASTLE_SQUARES[r].rook)]),
  ) as SetupState['castling'];
  return {
    board: s.board,
    turn: s.turn,
    castling,
    ep: s.epSquare,
    halfmoves: s.halfmoves,
    fullmoves: s.fullmoves,
  };
}

export function setupFen(state: SetupState): string {
  let rights = SquareSet.empty();
  for (const r of CASTLE_RIGHTS) {
    if (state.castling[r] && canCastle(state.board, r))
      rights = rights.with(CASTLE_SQUARES[r].rook);
  }
  const ep = state.ep !== undefined && epCandidates(state.board, state.turn).includes(state.ep);
  return makeFen({
    board: state.board,
    pockets: undefined,
    turn: state.turn,
    castlingRights: rights,
    epSquare: ep ? state.ep : undefined,
    remainingChecks: undefined,
    halfmoves: state.halfmoves,
    fullmoves: Math.max(1, state.fullmoves),
  });
}

const PROBLEMS: Record<string, string> = {
  ERR_EMPTY: 'The board is empty.',
  ERR_KINGS: 'Each side needs exactly one king.',
  ERR_OPPOSITE_CHECK: 'The side not to move is in check.',
  ERR_IMPOSSIBLE_CHECK: 'This check couldn’t happen in a game.',
  ERR_PAWNS_ON_BACKRANK: 'Pawns can’t be on the first or last rank.',
  ERR_VARIANT: 'This position isn’t standard chess.',
};

/** Why the position can't be played, or null if it can. */
export function setupProblem(fen: string): string | null {
  const parsed = parseFen(fen);
  if (parsed.isErr) return 'That isn’t a valid FEN.';
  const pos = Chess.fromSetup(parsed.value);
  if (pos.isOk) return null;
  return PROBLEMS[pos.error.message] ?? 'This position can’t be played.';
}
