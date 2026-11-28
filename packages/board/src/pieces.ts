import type { Piece, Role } from './types';

const urls = import.meta.glob<string>('./pieces/*/*.svg', {
  query: '?url',
  import: 'default',
  eager: true,
});

export const ROLE_LETTER: Readonly<Record<Role, string>> = {
  pawn: 'P',
  knight: 'N',
  bishop: 'B',
  rook: 'R',
  queen: 'Q',
  king: 'K',
};

export interface PieceSetInfo {
  name: string;
  label: string;
}

export const PIECE_SETS: readonly PieceSetInfo[] = [
  { name: 'cburnett', label: 'Classic (cburnett)' },
  { name: 'merida', label: 'Merida' },
  { name: 'chessnut', label: 'Chessnut' },
  { name: 'mpchess', label: 'MPChess' },
];

export const DEFAULT_PIECE_SET = 'cburnett';

/** URL of a piece image, falling back to the default set. */
export function pieceUrl(set: string, piece: Piece): string {
  const file = `${piece.color[0]}${ROLE_LETTER[piece.role]}.svg`;
  return urls[`./pieces/${set}/${file}`] ?? urls[`./pieces/${DEFAULT_PIECE_SET}/${file}`]!;
}
