import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { commands, edit, getHeader, parseGame, type GameDoc } from '@holyoke/core';
import { lineEnd, liveKey, mainMoves, syncLine, type LiveMove } from '../src/live/sync';
import { gameIdFrom } from '../src/live/lichess';
import { gameHeaders, resultOf, roundGame, useLive } from '../src/live/live';
import { useFile } from '../src/state/file';
import { gameStore } from '../src/state/game';

const sans = (doc: GameDoc) => {
  const out: string[] = [];
  for (let n = doc.nodes[doc.rootId]!; n.children.length;) {
    n = doc.nodes[n.children[0]!]!;
    out.push(n.san);
  }
  return out;
};
const moves = (...ucis: string[]): LiveMove[] => ucis.map((uci) => ({ uci }));
const sync = (doc: GameDoc, m: LiveMove[], previous: string[] = []) => {
  let line: string[] = [];
  const next = edit(doc, 'live', (d) => {
    line = syncLine(d, m, previous);
  }).doc;
  return { doc: next, line };
};

describe('syncLine', () => {
  it('adds the game’s moves as the main line, with clocks', () => {
    const { doc, line } = sync(parseGame('*').doc, [
      { uci: 'e2e4', clock: 5400 },
      { uci: 'e7e5', clock: 5395 },
    ]);
    expect(sans(doc)).toEqual(['e4', 'e5']);
    expect(line).toEqual(['e2e4', 'e7e5']);
    expect(doc.nodes[lineEnd(doc, line)]!.clock).toBe(5395);
  });

  it('keeps the user’s variations, and puts the game’s move first', () => {
    // the user tried 2. Nc3 before White played 2. Nf3
    const start = parseGame('1. e4 e5 2. Nc3 *').doc;
    const { doc } = sync(start, moves('e2e4', 'e7e5', 'g1f3'), ['e2e4', 'e7e5']);
    expect(sans(doc)).toEqual(['e4', 'e5', 'Nf3']);
    const e5 = lineEnd(doc, ['e2e4', 'e7e5']);
    expect(doc.nodes[e5]!.children.map((c) => doc.nodes[c]!.san)).toEqual(['Nf3', 'Nc3']);
  });

  it('uses the user’s move when they guessed the game’s', () => {
    const start = parseGame('1. e4 e5 2. Nf3 { good } *').doc;
    const { doc } = sync(
      start,
      [...moves('e2e4', 'e7e5'), { uci: 'g1f3', clock: 60 }],
      ['e2e4', 'e7e5'],
    );
    const nf3 = doc.nodes[lineEnd(doc, ['e2e4', 'e7e5', 'g1f3'])]!;
    expect(nf3.comments).toEqual(['good']);
    expect(nf3.clock).toBe(60);
    expect(Object.keys(doc.nodes)).toHaveLength(4);
  });

  it('drops moves a broadcast took back, unless the user added to them', () => {
    const start = parseGame('1. e4 e5 2. Nf3 *').doc;
    const corrected = sync(start, moves('e2e4', 'e7e5', 'b1c3'), ['e2e4', 'e7e5', 'g1f3']).doc;
    expect(sans(corrected)).toEqual(['e4', 'e5', 'Nc3']);
    expect(Object.keys(corrected.nodes)).toHaveLength(4);

    const annotated = parseGame('1. e4 e5 2. Nf3 { a guess } *').doc;
    const kept = sync(annotated, moves('e2e4', 'e7e5', 'b1c3'), ['e2e4', 'e7e5', 'g1f3']).doc;
    expect(Object.keys(kept.nodes)).toHaveLength(5);
  });

  it('changes nothing when nothing changed', () => {
    const start = parseGame('1. e4 e5 ( 1... c5 ) *').doc;
    expect(sync(start, mainMoves(start), ['e2e4', 'e7e5']).doc).toBe(start);
  });

  it('stops at an illegal move', () => {
    const { doc, line } = sync(parseGame('*').doc, moves('e2e4', 'e2e4'));
    expect(line).toEqual(['e2e4']);
    expect(sans(doc)).toEqual(['e4']);
  });
});

describe('ids', () => {
  it('finds a game’s id in its URL', () => {
    expect(liveKey({ GameURL: 'https://lichess.org/broadcast/x/round-4/jgBMnj7C/jyhc7KRf' })).toBe(
      'jyhc7KRf',
    );
    expect(liveKey({ Site: 'https://lichess.org/eyp8CsOx' })).toBe('eyp8CsOx');
    expect(liveKey({ Site: 'https://www.chess.com/game/live/123' })).toBeUndefined();
    expect(gameIdFrom('https://lichess.org/eyp8CsOxAbcd')).toBe('eyp8CsOx');
    expect(gameIdFrom('lichess.org/eyp8CsOx/black')).toBe('eyp8CsOx');
    expect(gameIdFrom('lichess.org/broadcast/x/y')).toBeUndefined();
    expect(gameIdFrom('magnus12')).toBeUndefined();
  });

  it('writes headers for a Lichess game', () => {
    const g = {
      id: 'eyp8CsOx',
      rated: true,
      speed: 'blitz',
      createdAt: Date.UTC(2026, 11, 15),
      status: 'started',
      players: {
        white: { user: { name: 'www68', title: 'IM' }, rating: 2577 },
        black: { user: { name: 'Friend' }, rating: 2559 },
      },
      clock: { initial: 180, increment: 2 },
    };
    expect(Object.fromEntries(gameHeaders(g))).toMatchObject({
      Event: 'Rated blitz game',
      Site: 'https://lichess.org/eyp8CsOx',
      Date: '2026.12.15',
      White: 'www68',
      WhiteTitle: 'IM',
      BlackElo: '2559',
      TimeControl: '180+2',
      Result: '*',
    });
    expect(resultOf({ ...g, status: 'mate', winner: 'black' })).toBe('0-1');
    expect(resultOf({ ...g, status: 'stalemate' })).toBe('1/2-1/2');
    expect(resultOf({ ...g, status: 'aborted' })).toBe('*');
  });
});

const board = (id: string, white: string, movetext: string, result = '*') =>
  `[Event "Round 1"]\n[Site "https://lichess.org/broadcast/t/round-1/r1/${id}"]\n` +
  `[White "${white}"]\n[Black "B"]\n[Result "${result}"]\n` +
  `[GameURL "https://lichess.org/broadcast/t/round-1/r1/${id}"]\n\n${movetext} ${result}`;

describe('following a round', () => {
  beforeEach(async () => {
    const text = [board('aaaaaaaa', 'A', '1. e4 e5'), board('bbbbbbbb', 'C', '1. d4')].join('\n\n');
    await useFile.getState().openText('Round.pgn', text, { isNew: true });
    useLive.setState({
      source: { kind: 'round', name: 'R', url: '' },
      fileId: useFile.getState().id,
      status: 'live',
      games: {},
    });
    gameStore.getState().toEnd();
  });

  const shown = () => gameStore.getState();

  it('plays new moves on the board when it’s showing the latest one', () => {
    roundGame(board('aaaaaaaa', 'A', '1. e4 e5 2. Nf3 {[%clk 1:29:00]}'));
    expect(sans(shown().doc)).toEqual(['e4', 'e5', 'Nf3']);
    expect(shown().doc.nodes[shown().currentId]!.san).toBe('Nf3');
    expect(useLive.getState().games.aaaaaaaa!.line).toHaveLength(3);
  });

  it('stays put in a variation, which is kept', () => {
    shown().back();
    shown().playMove('c7c5'); // 1... c5, a variation
    roundGame(board('aaaaaaaa', 'A', '1. e4 e5 2. Nf3'));
    expect(sans(shown().doc)).toEqual(['e4', 'e5', 'Nf3']);
    expect(shown().doc.nodes[shown().currentId]!.san).toBe('c5');
    // and undoing the user's move doesn't take the game's moves with it
    shown().undo();
    expect(sans(shown().doc)).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('puts the game’s moves back if the user deletes them', () => {
    roundGame(board('aaaaaaaa', 'A', '1. e4 e5 2. Nf3'));
    const nf3 = shown().currentId;
    shown().apply('Delete', (d) => commands.deleteNode(d, nf3));
    expect(sans(shown().doc)).toEqual(['e4', 'e5', 'Nf3']);
  });

  it('keeps the other games of the round up to date', () => {
    roundGame(board('bbbbbbbb', 'C', '1. d4 d5', '*'));
    roundGame(board('bbbbbbbb', 'C', '1. d4 d5 2. c4', '1-0'));
    const other = useFile.getState().games[1]!;
    expect(sans(other.doc!)).toEqual(['d4', 'd5', 'c4']);
    expect(getHeader(other.doc!, 'Result')).toBe('1-0');
    expect(useLive.getState().games.bbbbbbbb!.ended).toBe(true);
    // shown later at its latest move
    useFile.getState().selectGame(1);
    expect(shown().doc.nodes[shown().currentId]!.san).toBe('c4');
  });

  it('adds a game that joins the round', () => {
    roundGame(board('cccccccc', 'E', '1. c4'));
    expect(useFile.getState().games).toHaveLength(3);
  });
});
