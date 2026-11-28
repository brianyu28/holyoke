import { playUci, positionFromFen } from '@holyoke/core';

export interface PvMove {
  san: string;
  uci: string;
  /** "12." before White's moves, and before the first move if it's Black's ("12…"). */
  number: string | null;
}

/** An engine line in SAN, with move numbers. Stops at an illegal move. */
export function pvMoves(fen: string, pv: readonly string[], max = 16): PvMove[] {
  const out: PvMove[] = [];
  let cur = fen;
  for (const uci of pv.slice(0, max)) {
    const pos = positionFromFen(cur);
    const played = playUci(pos, uci);
    if (!played) break;
    const n = pos.fullmoves;
    const white = pos.turn === 'white';
    out.push({
      san: played.san,
      uci: played.uci,
      number: white ? `${n}.` : out.length === 0 ? `${n}…` : null,
    });
    cur = played.fen;
  }
  return out;
}
