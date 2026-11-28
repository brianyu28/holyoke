/** Parsing Stockfish's UCI output. */

/** Centipawns, or moves to mate (negative: getting mated). */
export type Score = { cp: number; mate?: undefined } | { mate: number; cp?: undefined };

export interface Info {
  depth: number;
  seldepth?: number;
  multipv: number;
  /** From the point of view of the side to move, as UCI reports it. */
  score: Score;
  nodes?: number;
  nps?: number;
  time?: number;
  pv: string[];
}

/**
 * Parse an `info` line that carries a principal variation. Returns null for other lines
 * (`info string`, `currmove` progress) and for bound scores (`lowerbound`/`upperbound`), which
 * are provisional.
 */
export function parseInfo(line: string): Info | null {
  if (!line.startsWith('info ')) return null;
  const t = line.split(' ');
  const info: Partial<Info> = { multipv: 1 };
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    const v = Number(t[i + 1]);
    switch (k) {
      case 'string':
        return null;
      case 'depth':
      case 'seldepth':
      case 'multipv':
      case 'nodes':
      case 'nps':
      case 'time':
        info[k] = v;
        i++;
        break;
      case 'score': {
        const kind = t[i + 1];
        const n = Number(t[i + 2]);
        info.score = kind === 'mate' ? { mate: n } : { cp: n };
        i += 2;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') return null;
        break;
      }
      case 'pv':
        info.pv = t.slice(i + 1).filter(Boolean);
        i = t.length;
        break;
    }
  }
  if (info.depth === undefined || !info.score || !info.pv?.length) return null;
  return info as Info;
}

/** The side to move in a FEN. */
export const turnOf = (fen: string): 'white' | 'black' =>
  fen.split(' ')[1] === 'b' ? 'black' : 'white';

/** A score from the side to move's point of view, turned to White's. */
export function whitePov(score: Score, fen: string): Score {
  if (turnOf(fen) === 'white') return score;
  return score.mate !== undefined ? { mate: -score.mate } : { cp: -score.cp };
}

/** Score as shown to people: "+0.35", "−1.20", "#3", "#−2". */
export function formatScore(score: Score): string {
  if (score.mate !== undefined) return `#${score.mate < 0 ? '−' : ''}${Math.abs(score.mate)}`;
  const pawns = score.cp / 100;
  if (pawns === 0) return '0.00';
  return `${pawns > 0 ? '+' : '−'}${Math.abs(pawns).toFixed(2)}`;
}

/**
 * White's winning chances, from −1 (Black wins) to 1 (White wins), from a White-POV score
 * (lichess's formula). Used for the eval bar.
 */
export function winningChances(score: Score): number {
  if (score.mate !== undefined) return score.mate > 0 ? 1 : -1;
  const cp = Math.max(-1000, Math.min(1000, score.cp));
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
}
