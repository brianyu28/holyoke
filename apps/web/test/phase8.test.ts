import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHeader, parseGame, entryFromDoc } from '@holyoke/core';
import { setupFen, setupFromFen, setupProblem } from '../src/state/setup';
import { importGames } from '../src/files/importOnline';
import { mergedDoc } from '../src/files/merge';
import { useFile } from '../src/state/file';
import { matchingGames } from '../src/state/gameSearch';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('position setup', () => {
  it('round-trips a FEN', () => {
    const fen = 'r3k2r/8/8/3pP3/8/8/8/R3K2R w Kq d6 0 23';
    expect(setupFen(setupFromFen(fen)!)).toBe(fen);
    expect(setupFromFen('nonsense')).toBeNull();
  });

  it('explains positions that can’t be played', () => {
    expect(setupProblem(START)).toBeNull();
    expect(setupProblem('8/8/8/8/8/8/8/8 w - - 0 1')).toMatch(/empty/);
    expect(setupProblem('8/8/8/8/8/8/8/4K3 w - - 0 1')).toMatch(/king/);
    expect(setupProblem('4k3/8/8/8/8/8/8/4KQ2 b - - 0 1')).toBeNull();
    expect(setupProblem('4k3/8/8/8/8/8/8/4R1K1 w - - 0 1')).toMatch(/not to move is in check/);
    expect(setupProblem('4k3/8/8/8/8/8/8/P3K3 w - - 0 1')).toMatch(/Pawns/);
  });
});

const game = (n: number, date: string) =>
  `[Event "G${n}"]\n[UTCDate "${date}"]\n[UTCTime "12:00:00"]\n[Result "*"]\n\n1. e4 *`;

describe('online import', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('streams games from lichess with the right query', async () => {
    // one JSON object per line, split mid-line across chunks
    const body = [
      { pgn: game(1, '2024.05.01'), lastMoveAt: Date.UTC(2024, 4, 3, 8, 30, 5) },
      { pgn: game(2, '2024.04.01') },
    ]
      .map((g) => JSON.stringify(g) + '\n')
      .join('');
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              const bytes = new TextEncoder().encode(body);
              c.enqueue(bytes.slice(0, 40));
              c.enqueue(bytes.slice(40));
              c.close();
            },
          }),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const progress: number[] = [];
    const text = await importGames({
      site: 'lichess',
      username: 'Someone',
      max: 2,
      ratedOnly: true,
      speeds: ['blitz', 'rapid'],
      onProgress: (n) => progress.push(n),
    });
    const url = new URL(fetch.mock.calls[0]![0] as string);
    expect(url.pathname).toBe('/api/games/user/Someone');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      max: '2',
      rated: 'true',
      perfType: 'blitz,rapid',
    });
    expect(url.searchParams.get('pgnInJson')).toBe('true');
    expect(text).toContain('G2');
    expect(progress.at(-1)).toBe(2);
    // when it ended, from lastMoveAt, among the headers
    expect(text).toContain('[Result "*"]\n[EndDate "2024.05.03"]\n[EndTime "08:30:05"]\n\n1. e4');
    expect(text.match(/EndDate/g)).toHaveLength(1);
  });

  it('takes the newest chess.com games, newest first, within the period', async () => {
    const months: Record<string, string> = {
      '2024/04': [game(1, '2024.04.02'), game(2, '2024.04.20')].join('\n\n'),
      '2024/05': [game(3, '2024.05.01'), game(4, '2024.05.30')].join('\n\n'),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(async (input) => {
        const url = String(input);
        if (url.endsWith('/archives')) {
          return Response.json({
            archives: Object.keys(months).map(
              (m) => `https://api.chess.com/pub/player/x/games/${m}`,
            ),
          });
        }
        return new Response(months[url.match(/(\d{4}\/\d{2})\/pgn$/)![1]!]!);
      }),
    );
    const text = await importGames({
      site: 'chesscom',
      username: 'x1',
      max: 3,
      since: new Date('2024-04-10T00:00:00Z'),
    });
    expect([...text.matchAll(/Event "(G\d)"/g)].map((m) => m[1])).toEqual(['G4', 'G3', 'G2']);
  });

  it('explains unknown players and bad usernames', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(async () => new Response('', { status: 404 })),
    );
    await expect(importGames({ site: 'lichess', username: 'nobody', max: 5 })).rejects.toThrow(
      /no player named “nobody”/,
    );
    await expect(importGames({ site: 'lichess', username: 'a b/c', max: 5 })).rejects.toThrow(
      /doesn’t look like a username/,
    );
  });
});

describe('merging and replacing games', () => {
  it('names a merged tree and keeps its start position', () => {
    const doc = parseGame(
      '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n[White "A"]\n\n1. e4 *',
    ).doc;
    const merged = mergedDoc(doc, 3);
    expect(getHeader(merged, 'Event')).toBe('Merged from 3 games');
    expect(getHeader(merged, 'White')).toBe('?');
    expect(getHeader(merged, 'FEN')).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  });

  it('removes games and inserts others where the current game is', async () => {
    await useFile
      .getState()
      .openText('t.pgn', ['A', 'B', 'C', 'D'].map((e) => `[Event "${e}"]\n\n*`).join('\n\n'));
    useFile.getState().selectGame(1);
    const x = entryFromDoc(parseGame('[Event "X"]\n\n*').doc);
    useFile.getState().replaceGames([1, 2], [x]);
    expect(useFile.getState().games.map((g) => g.headers.Event)).toEqual(['A', 'X', 'D']);
    expect(useFile.getState().activeIndex).toBe(1);
    expect(useFile.getState().modified).toBe(true);
    expect(matchingGames(useFile.getState().games, 'x')).toEqual([1]);
  });
});
