import { create } from 'zustand';
import {
  edit,
  entryFromDoc,
  getHeader,
  loadPgnFile,
  newGame,
  openGame,
  parseGame,
  writeGame,
  type GameDoc,
} from '@holyoke/core';
import { makeRoom, showUnsaved } from '../files/actions';
import { useFile } from '../state/file';
import { gameStore } from '../state/game';
import * as lichess from './lichess';
import { lineEnd, liveKey, mainMoves, syncHeaders, syncLine, type LiveMove } from './sync';

/**
 * Following games as they're played on Lichess: a broadcast round (every board, as one file)
 * or one player's game. New moves join the move tree as its main line (see sync.ts), and the
 * board follows them when it's showing the latest move.
 */

export interface LiveGame {
  /** The game's moves, as last received. */
  moves: LiveMove[];
  /** The same moves as they're stored in the doc (UCIs in its form). */
  line: string[];
  /** When the latest move was played (ms, by this computer's clock), for the running clock. */
  lastMoveAt: number;
  ended: boolean;
  /** The clock of the side to move runs once this many moves are played. */
  clockFrom: number;
}

export interface LiveSource {
  kind: 'round' | 'game';
  name: string;
  url: string;
}

interface LiveState {
  source: LiveSource | null;
  /** The file the live games are in; opening another one stops following. */
  fileId: string | null;
  /** waiting: the connection dropped, and it's trying again. */
  status: 'connecting' | 'live' | 'waiting' | 'ended';
  games: Readonly<Record<string, LiveGame>>;
}

const IDLE: LiveState = { source: null, fileId: null, status: 'ended', games: {} };

export const useLive = create<LiveState>()(() => IDLE);

let session: AbortController | null = null;

export function stopLive() {
  session?.abort();
  session = null;
  useLive.setState(IDLE);
}

function start(source: LiveSource): AbortSignal {
  stopLive();
  session = new AbortController();
  useLive.setState({ source, fileId: useFile.getState().id, status: 'connecting', games: {} });
  return session.signal;
}

/** The live game shown on the board, if it is one. */
export function shownLiveGame(): LiveGame | undefined {
  const f = useFile.getState();
  const key = liveKey(f.games[f.activeIndex]?.headers);
  return key ? useLive.getState().games[key] : undefined;
}

/** Go to the latest move of the live game on the board. */
export function goToLive() {
  const live = shownLiveGame();
  const g = gameStore.getState();
  if (live) g.goTo(lineEnd(g.doc, live.line));
}

const fileName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim() + '.pgn';

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true });
  });

// --- Applying updates -----------------------------------------------------------------------

/** Set while this module changes the shown game, so its own change isn't taken for the user's. */
let applying = false;

interface Update {
  key: string;
  moves: LiveMove[];
  headers: readonly (readonly [string, string])[];
  ended: boolean;
  clockFrom: number;
  /** When the latest move was played, if known (else: now, if there's a new move). */
  lastMoveAt?: number;
  /** For a game that isn't in the file yet. */
  fresh?: () => GameDoc;
}

/** Bring a game in the file up to date with what Lichess sent. */
function update(u: Update) {
  const prev = useLive.getState().games[u.key];
  const f = useFile.getState();
  const index = f.games.findIndex((e) => liveKey(e.headers) === u.key);
  let line: string[] = [];
  const sync = (doc: GameDoc, previous: readonly string[]) =>
    edit(doc, 'Live moves', (d) => {
      line = syncLine(d, u.moves, previous);
      syncHeaders(d, u.headers);
    }).doc;

  if (index < 0) {
    if (!u.fresh) return;
    const doc = sync(u.fresh(), []);
    useFile.setState({
      games: [...f.games, entryFromDoc(doc)],
      modified: true,
      revision: f.revision + 1,
    });
  } else if (index === f.activeIndex) {
    const g = gameStore.getState();
    const previous = prev?.line ?? mainMoves(g.doc).map((m) => m.uci);
    const wasLive = g.currentId === lineEnd(g.doc, previous);
    const doc = sync(g.doc, previous);
    if (doc !== g.doc) {
      applying = true;
      try {
        gameStore.setState({ doc, currentId: doc.nodes[g.currentId] ? g.currentId : doc.rootId });
      } finally {
        applying = false;
      }
    }
    if (wasLive) gameStore.getState().goTo(lineEnd(doc, line));
  } else {
    const entry = openGame(f.games[index]!);
    const before = entry.doc!;
    const previous = prev?.line ?? mainMoves(before).map((m) => m.uci);
    const doc = sync(before, previous);
    if (doc !== before) {
      // a cursor left at the latest move keeps following it
      const end = lineEnd(before, previous);
      f.updateHidden(index, doc, (at) => (at === end ? lineEnd(doc, line) : at));
    }
  }

  const moved = !prev || line.length !== prev.line.length || line.at(-1) !== prev.line.at(-1);
  useLive.setState((s) => ({
    games: {
      ...s.games,
      [u.key]: {
        moves: u.moves,
        line,
        ended: u.ended,
        clockFrom: u.clockFrom,
        lastMoveAt: u.lastMoveAt ?? (moved || !prev ? Date.now() : prev.lastMoveAt),
      },
    },
  }));
}

// The user's edits can't take the game's moves away: put them back (promoting a variation over
// the game's move, deleting it, or undoing past a move that arrived since). Their own moves stay.
gameStore.subscribe((s, prev) => {
  if (applying || s.doc === prev.doc) return;
  const f = useFile.getState();
  const key = liveKey(f.games[f.activeIndex]?.headers);
  const live = key && useLive.getState().games[key];
  if (!live) return;
  let line = live.line;
  const doc = edit(s.doc, 'Live moves', (d) => {
    line = syncLine(d, live.moves, live.line);
  }).doc;
  if (doc !== s.doc) {
    applying = true;
    try {
      gameStore.setState({ doc, currentId: doc.nodes[s.currentId] ? s.currentId : doc.rootId });
    } finally {
      applying = false;
    }
  }
  if (line !== live.line)
    useLive.setState({ games: { ...useLive.getState().games, [key]: { ...live, line } } });
});

// Switching to another game of the round: show its latest move, unless it was left elsewhere.
let shown: { file: string; index: number } | null = null;
gameStore.subscribe((s, prev) => {
  const f = useFile.getState();
  if (shown?.file === f.id && shown.index === f.activeIndex) return;
  shown = { file: f.id, index: f.activeIndex };
  if (s.doc === prev.doc || s.currentId !== s.doc.rootId) return;
  const live = shownLiveGame();
  if (live?.line.length) s.goTo(lineEnd(s.doc, live.line));
});

// Opening another file stops following.
useFile.subscribe((f) => {
  const { fileId } = useLive.getState();
  if (fileId && f.id !== fileId) stopLive();
});

// --- Broadcast rounds -----------------------------------------------------------------------

/**
 * Open a broadcast round as a new file, showing `gameId` (else the first game), and follow
 * every game in it. False if the user kept the open file instead.
 */
export async function followRound(r: lichess.RoundDetails, gameId?: string): Promise<boolean> {
  const pgn = await lichess.roundPgn(r.round.id);
  return showRound(r, pgn, gameId);
}

/** Open and follow a round whose games have been downloaded (`pgn`). */
export async function showRound(
  r: lichess.RoundDetails,
  pgn: string,
  gameId?: string,
): Promise<boolean> {
  const entries = loadPgnFile(pgn).games;
  if (!entries.length) throw new lichess.LiveError('This round has no games yet.');
  const index = Math.max(
    0,
    entries.findIndex((e) => liveKey(e.headers) === gameId),
  );
  const name = fileName(`${r.tour.name.replace(/\s*\|\s*/g, ' ')} - ${r.round.name}`);
  const room = await makeRoom({ kind: 'round', details: r, pgn, gameId });
  if (room !== 'here') return room === 'elsewhere';
  await showUnsaved(name, pgn, { activeIndex: index });
  gameStore.getState().toEnd();

  const now = Date.now();
  const since = new Map(
    r.games.filter((g) => g.thinkTime !== undefined).map((g) => [g.id, now - g.thinkTime! * 1000]),
  );
  const finished = r.round.finished;
  const signal = start({
    kind: 'round',
    name: `${r.tour.name} · ${r.round.name}`,
    url: r.round.url ?? r.tour.url,
  });
  if (finished) {
    useLive.setState({ status: 'ended' });
    return true;
  }
  void runRound(r.round.id, since, signal);
  return true;
}

async function runRound(roundId: string, since: Map<string, number>, signal: AbortSignal) {
  let delay = 1000;
  while (!signal.aborted) {
    try {
      await lichess.streamRound(
        roundId,
        (pgns) => {
          delay = 1000;
          useLive.setState({ status: 'live' });
          for (const pgn of pgns) roundGame(pgn, since);
        },
        signal,
        () => useLive.setState({ status: 'live' }),
      );
    } catch {
      // dropped: try again below
    }
    if (signal.aborted) return;
    const info = await lichess.round(roundId, signal).catch(() => null);
    if (signal.aborted) return;
    if (info?.round.finished) {
      useLive.setState({ status: 'ended' });
      return;
    }
    useLive.setState({ status: 'waiting' });
    await sleep(delay, signal);
    delay = Math.min(delay * 2, 30_000);
  }
}

/** Bring a game of the round up to date from its PGN (exported for tests). */
export function roundGame(pgn: string, since = new Map<string, number>()) {
  const { doc } = parseGame(pgn);
  const key = liveKey(Object.fromEntries(doc.headers));
  if (!key) return;
  const first = !useLive.getState().games[key];
  update({
    key,
    moves: mainMoves(doc),
    headers: doc.headers,
    ended: (getHeader(doc, 'Result') ?? '*') !== '*',
    clockFrom: 1,
    lastMoveAt: first ? since.get(key) : undefined,
    fresh: () => doc,
  });
}

// --- One player's game ----------------------------------------------------------------------

const VARIANTS = ['standard', 'fromPosition', 'chess960'];

/** PGN headers for a Lichess game. */
export function gameHeaders(g: lichess.LichessGame): [string, string][] {
  const { white, black } = g.players;
  const who = (p: lichess.LichessPlayer) =>
    p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous');
  const date = new Date(g.createdAt ?? Date.now()).toISOString().slice(0, 10).replaceAll('-', '.');
  const h: [string, string][] = [
    ['Event', `${g.rated ? 'Rated' : 'Casual'} ${g.speed ?? ''} game`.replace(/\s+/g, ' ')],
    ['Site', `https://lichess.org/${g.id}`],
    ['Date', date],
    ['White', who(white)],
    ['Black', who(black)],
    ['Result', resultOf(g)],
  ];
  if (white.rating) h.push(['WhiteElo', String(white.rating)]);
  if (black.rating) h.push(['BlackElo', String(black.rating)]);
  if (white.user?.title) h.push(['WhiteTitle', white.user.title]);
  if (black.user?.title) h.push(['BlackTitle', black.user.title]);
  h.push(['TimeControl', g.clock ? `${g.clock.initial}+${g.clock.increment}` : '-']);
  if (variantOf(g) === 'chess960') h.push(['Variant', 'Chess960']);
  return h;
}

const variantOf = lichess.variantOf;

export function resultOf(g: lichess.LichessGame): string {
  if (lichess.isOngoing(g)) return '*';
  if (g.winner) return g.winner === 'white' ? '1-0' : '0-1';
  return ['aborted', 'noStart', 'unknownFinish'].includes(lichess.statusOf(g)) ? '*' : '1/2-1/2';
}

/**
 * Open a Lichess game as a new file and follow it, from `pov`'s side of the board. False if
 * the user kept the open file instead.
 */
export async function followGame(
  g: lichess.LichessGame,
  pov?: 'white' | 'black',
): Promise<boolean> {
  const variant = variantOf(g);
  if (!VARIANTS.includes(variant)) {
    throw new lichess.LiveError(`Holyoke can’t show ${variant} games.`);
  }
  const fen = g.initialFen && g.initialFen !== 'startpos' ? g.initialFen : undefined;
  const headers = gameHeaders(g);
  const doc = newGame({ fen, headers });
  const name = fileName(`${headers[3]![1]} vs ${headers[4]![1]}`);
  const room = await makeRoom({ kind: 'game', game: g, pov });
  if (room !== 'here') return room === 'elsewhere';
  await showUnsaved(name, writeGame(doc), { orientation: pov });
  const signal = start({
    kind: 'game',
    name: name.replace(/\.pgn$/, ''),
    url: `https://lichess.org/${g.id}`,
  });
  void runGame(g, signal);
  return true;
}

async function runGame(game: lichess.LichessGame, signal: AbortSignal) {
  let info = game;
  let delay = 1000;
  while (!signal.aborted) {
    const moves: LiveMove[] = [];
    const openedAt = Date.now();
    const send = () => {
      const prev = useLive.getState().games[game.id];
      const ended = !lichess.isOngoing(info);
      // A reconnection replays the game from the start: wait until it's caught up.
      if (prev && moves.length < prev.line.length && !ended) return;
      update({
        key: game.id,
        moves: [...moves],
        headers: gameHeaders(info),
        ended,
        clockFrom: 2,
        // (the replay of moves already played isn't news)
        lastMoveAt:
          Date.now() - openedAt < 1500 ? (prev?.lastMoveAt ?? info.lastMoveAt) : undefined,
      });
      if (ended) useLive.setState({ status: 'ended' });
    };
    try {
      await lichess.streamGame(
        game.id,
        (lines) => {
          delay = 1000;
          useLive.setState({ status: 'live' });
          for (const l of lines) {
            if ('players' in l) info = { ...info, ...l };
            else if ('lm' in l && l.lm) {
              const whiteMoved = l.fen.split(' ')[1] === 'b';
              moves.push({ uci: l.lm, clock: whiteMoved ? l.wc : l.bc });
            }
          }
          send();
        },
        signal,
      );
    } catch {
      // dropped: try again below
    }
    if (signal.aborted) return;
    const latest = await lichess.exportGame(game.id, signal).catch(() => null);
    if (signal.aborted) return;
    if (latest && !lichess.isOngoing(latest)) {
      info = { ...info, ...latest };
      if (moves.length) send();
      useLive.setState({ status: 'ended' });
      return;
    }
    useLive.setState({ status: 'waiting' });
    await sleep(delay, signal);
    delay = Math.min(delay * 2, 30_000);
  }
}
