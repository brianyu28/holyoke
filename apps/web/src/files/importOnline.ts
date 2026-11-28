import { splitGames } from '@holyoke/core';

/**
 * Download a player's games from lichess or chess.com, as PGN, newest first. Only ever runs
 * when the user asks for it.
 */
export type Site = 'lichess' | 'chesscom';

export const LICHESS_SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof LICHESS_SPEEDS)[number];

export interface ImportOptions {
  site: Site;
  username: string;
  /** At most this many games (the most recent). */
  max: number;
  /** Only games played since then. */
  since?: Date;
  /** lichess only. */
  ratedOnly?: boolean;
  /** lichess only; empty means all. */
  speeds?: readonly Speed[];
  signal?: AbortSignal;
  /** Games downloaded so far. */
  onProgress?: (games: number) => void;
}

export class ImportError extends Error {}

export function importGames(o: ImportOptions): Promise<string> {
  const username = o.username.trim();
  if (!/^[\w-]{2,30}$/.test(username)) {
    return Promise.reject(new ImportError('That doesn’t look like a username.'));
  }
  return o.site === 'lichess' ? fromLichess(o, username) : fromChessCom(o, username);
}

async function get(url: string, o: ImportOptions, accept: string, who: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: accept }, signal: o.signal });
  } catch (e) {
    if (o.signal?.aborted) throw e;
    throw new ImportError(`Couldn’t reach ${who}. Are you online?`);
  }
  if (res.status === 404)
    throw new ImportError(`${who} has no player named “${o.username.trim()}”.`);
  if (res.status === 429)
    throw new ImportError(`${who} is limiting requests. Try again in a minute.`);
  if (!res.ok) throw new ImportError(`${who} answered with an error (${res.status}).`);
  return res;
}

async function fromLichess(o: ImportOptions, username: string): Promise<string> {
  const q = new URLSearchParams({
    max: String(o.max),
    clocks: 'true',
    evals: 'true',
    opening: 'true',
  });
  if (o.since) q.set('since', String(o.since.getTime()));
  if (o.ratedOnly) q.set('rated', 'true');
  if (o.speeds?.length) q.set('perfType', o.speeds.join(','));
  const res = await get(
    `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${q}`,
    o,
    'application/x-chess-pgn',
    'Lichess',
  );
  // The games stream in; count them as they arrive.
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += value;
    o.onProgress?.(text.match(/^\[Event /gm)?.length ?? 0);
  }
  return text;
}

async function fromChessCom(o: ImportOptions, username: string): Promise<string> {
  const base = `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}`;
  const res = await get(`${base}/games/archives`, o, 'application/json', 'Chess.com');
  const { archives } = (await res.json()) as { archives: string[] };
  // monthly archives (…/games/2024/05), newest first, within the period
  const since = o.since && o.since.getFullYear() * 12 + o.since.getMonth();
  const months = archives
    .filter((url) => {
      const m = /\/(\d{4})\/(\d{2})$/.exec(url);
      return m && (since === undefined || Number(m[1]) * 12 + Number(m[2]) - 1 >= since);
    })
    .toReversed();
  const games: string[] = [];
  for (const url of months) {
    if (games.length >= o.max) break;
    const month = await (await get(`${url}/pgn`, o, 'application/x-chess-pgn', 'Chess.com')).text();
    const inMonth = splitGames(month)
      .filter((g) => !o.since || gameDate(g) >= o.since)
      .toReversed(); // archives list oldest first
    games.push(...inMonth.slice(0, o.max - games.length));
    o.onProgress?.(games.length);
  }
  return games.join('\n\n') + (games.length ? '\n' : '');
}

/** A game's UTC date and time from its headers (chess.com: UTCDate/UTCTime, else Date). */
function gameDate(pgn: string): Date {
  const tag = (name: string) => new RegExp(`\\[${name} "([^"]*)"\\]`).exec(pgn)?.[1];
  const date = (tag('UTCDate') ?? tag('Date') ?? '').replaceAll('.', '-');
  const time = tag('UTCTime') ?? '00:00:00';
  const d = new Date(`${date}T${time}Z`);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}
