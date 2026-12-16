import type { GameEntry } from '@holyoke/core';

/**
 * Facts about a downloaded game for the recent games list (whose games are the player's
 * own): when it ended, how fast it was, how it went for them, and filtering by those.
 */

type Headers = Record<string, string>;

export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';
export type Outcome = 'win' | 'loss' | 'draw' | 'ongoing';

export const SPEED_LABELS: Record<Speed, string> = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  classical: 'Classical',
  daily: 'Daily',
};

const utc = (date: string | undefined, time: string | undefined): Date | undefined => {
  if (!date || date.includes('?')) return undefined;
  const d = new Date(`${date.replaceAll('.', '-')}T${time ?? '12:00:00'}Z`);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/**
 * When the game ended: chess.com sends EndDate/EndTime; otherwise (lichess) only the start
 * is known, from UTCDate/UTCTime or Date. For a daily game that can be weeks apart.
 */
export function gameEnd(h: Headers): Date | undefined {
  return utc(h.EndDate, h.EndTime) ?? utc(h.UTCDate ?? h.Date, h.UTCTime);
}

/** By the estimated duration (lichess's rule: base + 40 × increment): "180+2" is blitz. */
export function speedOf(tc: string | undefined): Speed | undefined {
  if (!tc || tc === '-' || tc === '?') return undefined;
  if (tc.includes('/')) return 'daily';
  const [base, inc] = tc.split('+').map(Number);
  if (base === undefined || Number.isNaN(base)) return undefined;
  const seconds = base + 40 * (inc ?? 0);
  return seconds < 180
    ? 'bullet'
    : seconds < 480
      ? 'blitz'
      : seconds < 1500
        ? 'rapid'
        : 'classical';
}

export const playsWhite = (h: Headers, me: string) => h.White?.toLowerCase() === me.toLowerCase();

export function outcomeFor(h: Headers, me: string): Outcome {
  const r = h.Result;
  if (r === '1/2-1/2') return 'draw';
  if (r !== '1-0' && r !== '0-1') return 'ongoing';
  return (r === '1-0') === playsWhite(h, me) ? 'win' : 'loss';
}

export interface RecentFilter {
  /** Opponent or opening, any part of it. */
  text: string;
  speed: Speed | 'any';
  color: 'white' | 'black' | 'any';
  outcome: Outcome | 'any';
  /** Ended within this many days. */
  days: number | 'any';
}

export const NO_FILTER: RecentFilter = {
  text: '',
  speed: 'any',
  color: 'any',
  outcome: 'any',
  days: 'any',
};

export const isFiltered = (f: RecentFilter) =>
  f.text.trim() !== '' ||
  f.speed !== 'any' ||
  f.color !== 'any' ||
  f.outcome !== 'any' ||
  f.days !== 'any';

export function matches(entry: GameEntry, f: RecentFilter, me: string, now = Date.now()): boolean {
  const h = entry.headers;
  const white = playsWhite(h, me);
  if (f.color !== 'any' && white !== (f.color === 'white')) return false;
  if (f.speed !== 'any' && speedOf(h.TimeControl) !== f.speed) return false;
  if (f.outcome !== 'any' && outcomeFor(h, me) !== f.outcome) return false;
  if (f.days !== 'any') {
    const end = gameEnd(h);
    if (!end || now - end.getTime() > f.days * 86_400_000) return false;
  }
  const text = f.text.trim().toLowerCase();
  if (text) {
    const opponent = (white ? h.Black : h.White) ?? '';
    const haystack = `${opponent} ${h.Opening ?? ''} ${h.ECOUrl ?? ''}`.toLowerCase();
    if (!haystack.includes(text)) return false;
  }
  return true;
}
