/**
 * Lichess's public live data: tournament broadcasts (relayed from the venues' electronic
 * boards) and players' games as they're played. No account needed; Lichess asks for one open
 * stream at a time per client, which is all the app uses.
 */

const BASE = 'https://lichess.org';

export class LiveError extends Error {}

async function get(path: string, accept: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(BASE + path, { headers: { Accept: accept }, signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LiveError('Couldn’t reach Lichess. Are you online?');
  }
  if (res.status === 429)
    throw new LiveError('Lichess is limiting requests. Try again in a minute.');
  if (!res.ok) throw new LiveError(`Lichess answered with an error (${res.status}).`);
  return res;
}

const json = async <T>(path: string, signal?: AbortSignal) =>
  (await (await get(path, 'application/json', signal)).json()) as T;

// --- Broadcasts -----------------------------------------------------------------------------

export interface BroadcastTour {
  id: string;
  name: string;
  slug: string;
  info?: { format?: string; tc?: string; location?: string; players?: string };
  /** Lichess's ranking of the event, 5 for the most important. */
  tier?: number;
  /** First and last day, in ms. */
  dates?: number[];
  url: string;
}

export interface BroadcastRound {
  id: string;
  name: string;
  slug: string;
  startsAt?: number;
  startsAfterPrevious?: boolean;
  finishedAt?: number;
  finished?: boolean;
  /** Being played now. */
  ongoing?: boolean;
  url?: string;
}

/** An event in a list, with its current (or next, or last) round. */
export interface BroadcastEntry {
  tour: BroadcastTour;
  round?: BroadcastRound;
  group?: string;
}

export interface BroadcastLists {
  /** Running now or soon, each with its current or next round. */
  active: BroadcastEntry[];
  upcoming: BroadcastEntry[];
  /** Recently finished. */
  past: BroadcastEntry[];
}

export async function topBroadcasts(signal?: AbortSignal): Promise<BroadcastLists> {
  const d = await json<{
    active?: BroadcastEntry[];
    upcoming?: BroadcastEntry[];
    past?: { currentPageResults?: BroadcastEntry[] };
  }>('/api/broadcast/top', signal);
  return {
    active: d.active ?? [],
    upcoming: d.upcoming ?? [],
    past: d.past?.currentPageResults ?? [],
  };
}

export async function searchBroadcasts(q: string, signal?: AbortSignal) {
  const d = await json<{ currentPageResults?: BroadcastEntry[] }>(
    `/api/broadcast/search?${new URLSearchParams({ q })}`,
    signal,
  );
  return d.currentPageResults ?? [];
}

export interface BroadcastDetails {
  tour: BroadcastTour;
  rounds: BroadcastRound[];
  defaultRoundId?: string;
  /** The event's other sections (e.g. Open and Women), when it has them. */
  group?: { name: string; tours: { id: string; name: string; live?: boolean }[] };
}

export const broadcast = (tourId: string, signal?: AbortSignal) =>
  json<BroadcastDetails>(`/api/broadcast/${encodeURIComponent(tourId)}`, signal);

export interface RoundPlayer {
  name?: string;
  title?: string;
  rating?: number;
  fed?: string;
  /** Time left, in centiseconds. */
  clock?: number;
}

export interface RoundGame {
  id: string;
  name?: string;
  fen?: string;
  players?: RoundPlayer[];
  lastMove?: string;
  /** Seconds since the last move, while the game is on. */
  thinkTime?: number;
  /** "*" while being played, else the result. */
  status?: string;
}

export interface RoundDetails {
  round: BroadcastRound;
  tour: BroadcastTour;
  games: RoundGame[];
}

export const round = (roundId: string, signal?: AbortSignal) =>
  json<RoundDetails>(`/api/broadcast/-/-/${encodeURIComponent(roundId)}`, signal);

/** Every game of a round so far, as PGN with `[%clk]` clocks. */
export const roundPgn = async (roundId: string, signal?: AbortSignal) =>
  (
    await get(
      `/api/broadcast/round/${encodeURIComponent(roundId)}.pgn`,
      'application/x-chess-pgn',
      signal,
    )
  ).text();

/**
 * Stream a round: first every game, then a game's whole PGN again each time it changes.
 * Resolves when Lichess closes the stream.
 */
export async function streamRound(
  roundId: string,
  onGames: (pgns: string[]) => void,
  signal: AbortSignal,
  onOpen?: () => void,
): Promise<void> {
  const res = await get(
    `/api/stream/broadcast/round/${encodeURIComponent(roundId)}.pgn`,
    'application/x-chess-pgn',
    signal,
  );
  onOpen?.();
  // games are separated by two blank lines
  await readChunks(res, signal, (text) => {
    const parts = text.split(/\n\n\n+/);
    const rest = parts.pop()!;
    const games = parts.map((p) => p.trim()).filter(Boolean);
    if (games.length) onGames(games);
    return rest;
  });
}

// --- Players' games -------------------------------------------------------------------------

export interface LichessPlayer {
  user?: { name: string; title?: string };
  rating?: number;
  aiLevel?: number;
}

export interface LichessGame {
  id: string;
  rated?: boolean;
  variant?: string | { key: string; name?: string };
  speed?: string;
  createdAt?: number;
  lastMoveAt?: number;
  status?: string | { name: string };
  players: { white: LichessPlayer; black: LichessPlayer };
  winner?: 'white' | 'black';
  /** Seconds. */
  clock?: { initial: number; increment: number };
  initialFen?: string;
}

const name = (v: string | { name: string } | undefined) => (typeof v === 'string' ? v : v?.name);
export const variantOf = (g: LichessGame) =>
  typeof g.variant === 'string' ? g.variant : (g.variant?.key ?? 'standard');
export const statusOf = (g: LichessGame) => name(g.status) ?? 'started';
export const isOngoing = (g: LichessGame) => ['created', 'started'].includes(statusOf(g));

/** A player's game in progress, else their last game. Null if they've never played. */
export async function currentGame(username: string, signal?: AbortSignal) {
  const res = await fetch(
    `${BASE}/api/user/${encodeURIComponent(username)}/current-game?moves=false`,
    { headers: { Accept: 'application/json' }, signal },
  ).catch((e: unknown) => {
    if (signal?.aborted) throw e;
    throw new LiveError('Couldn’t reach Lichess. Are you online?');
  });
  if (res.status === 404) return null;
  if (res.status === 429)
    throw new LiveError('Lichess is limiting requests. Try again in a minute.');
  if (!res.ok) throw new LiveError(`Lichess answered with an error (${res.status}).`);
  return (await res.json()) as LichessGame;
}

export const exportGame = (id: string, signal?: AbortSignal) =>
  json<LichessGame>(`/game/export/${encodeURIComponent(id)}?moves=false`, signal);

/** A position in a game's stream: the move that led to it, and both clocks (seconds). */
export interface StreamPosition {
  fen: string;
  /** UCI; absent for the starting position. */
  lm?: string;
  wc?: number;
  bc?: number;
}

/**
 * Stream a game: first its details (a `LichessGame`), then every position so far, then each
 * new one as it's played, then the details again when it ends. Resolves when it closes.
 */
export async function streamGame(
  id: string,
  onLines: (lines: (LichessGame | StreamPosition)[]) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await get(
    `/api/stream/game/${encodeURIComponent(id)}`,
    'application/x-ndjson',
    signal,
  );
  await readChunks(res, signal, (text) => {
    const lines = text.split('\n');
    const rest = lines.pop()!;
    const parsed = lines.filter((l) => l.trim()).map((l) => JSON.parse(l) as LichessGame);
    if (parsed.length) onLines(parsed);
    return rest;
  });
}

/** Feed a streamed body to `take` as it arrives; `take` returns the unfinished remainder. */
async function readChunks(res: Response, signal: AbortSignal, take: (text: string) => string) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  const stop = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', stop);
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer = take(buffer + value.replaceAll('\r\n', '\n'));
    }
    if (buffer.trim()) take(buffer + '\n\n\n');
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

/** A game's 8-letter id, from a Lichess game URL (with or without the player's suffix). */
export function gameIdFrom(text: string): string | undefined {
  const m =
    /^(?:https?:\/\/)?(?:www\.)?lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:[/?#]|$)/.exec(
      text.trim(),
    );
  return m?.[1];
}
