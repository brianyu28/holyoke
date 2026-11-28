import { describe, expect, it } from 'vitest';
import { parsePgn } from 'chessops/pgn';
import {
  entryFromDoc,
  loadPgnFile,
  newGame,
  openGame,
  parseGame,
  readHeaders,
  serializePgnFile,
  splitGames,
  updateGame,
  writeGame,
} from '../src';
import { FIXTURES, fixture, line, nodeAt, shape } from './helpers';

describe('splitGames', () => {
  it('splits multi-game files', () => {
    expect(splitGames(fixture('lichess-export.pgn'))).toHaveLength(2);
    expect(splitGames(fixture('setup.pgn'))).toHaveLength(3);
  });

  it('agrees with chessops on game count', () => {
    // (not edge-cases.pgn: chessops reads its leading `;` line as an extra empty game)
    for (const name of ['opening.pgn', 'lichess-export.pgn', 'setup.pgn', 'malformed.pgn']) {
      const text = fixture(name);
      expect(splitGames(text), name).toHaveLength(parsePgn(text).length);
    }
  });

  it('handles BOM, CRLF, ; and % comments, [ inside braces, and headerless games', () => {
    const games = splitGames(fixture('edge-cases.pgn'));
    expect(games).toHaveLength(3);
    expect(games[0]).toContain('[Event "Not a header"] inside braces');
    expect(games[1]).toBe('1. d4 d5 2. c4 1-0');
    expect(games[2]).toMatch(/^\[Event "After headerless"\]/);
    expect(games.join('')).not.toContain('\r');
  });

  it('ignores empty input', () => {
    expect(splitGames('')).toEqual([]);
    expect(splitGames('\n\n  \n')).toEqual([]);
  });
});

describe('readHeaders', () => {
  it('reads tags, unescaping quotes', () => {
    const [first] = splitGames(fixture('edge-cases.pgn'));
    expect(readHeaders(first!)).toEqual({ Event: 'Edge "quoted" event', Site: '?', Result: '*' });
  });

  it('stops at movetext', () => {
    expect(readHeaders('[A "1"]\n\n1. e4 { [B "2"] } *')).toEqual({ A: '1' });
  });
});

describe('parseGame', () => {
  it('builds the opening tree with variations and annotations', () => {
    const { doc, errors } = parseGame(fixture('opening.pgn'));
    expect(errors).toEqual([]);
    expect(line(doc)).toMatch(/^e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4\+/);
    expect(doc.nodes[doc.rootId]!.comments).toEqual([
      'The Italian Game: quick development aimed at f7.',
    ]);

    const bc4 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4');
    expect(bc4.nags).toEqual([1]);
    expect(bc4.comments).toEqual(['Eyeing f7.']);
    expect(bc4.shapes).toHaveLength(3);

    const nc6 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6');
    expect(nc6.children.map((c) => doc.nodes[c]!.san)).toEqual(['Bc4', 'Bb5', 'd4']);
    expect(nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bb5').startingComments).toEqual([
      'The other main try:',
    ]);

    const c3 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3');
    expect(c3.comments).toEqual(['Preparing d4.', 'A second comment.']);
    expect(nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5').ply).toBe(8);
  });

  it('reads clocks, evals and emt', () => {
    const file = loadPgnFile(fixture('lichess-export.pgn'));
    const g1 = openGame(file.games[0]!).doc!;
    const e4 = nodeAt(g1, 'e4');
    expect(e4.clock).toBe(180);
    expect(e4.eval).toEqual({ pawns: 0.25 });
    expect(e4.comments).toEqual([]);
    const nf6 = nodeAt(g1, 'e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6');
    expect(nf6.nags).toEqual([4]);
    expect(nf6.eval).toEqual({ mate: 1 });
    const g2 = openGame(file.games[1]!).doc!;
    const g4 = nodeAt(
      g2,
      ...'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O O-O-O Nbd7 g4'.split(
        ' ',
      ),
    );
    expect(g4.emt).toBe(4);
  });

  it('supports SetUp/FEN, black to move first, and Chess960', () => {
    const [kp, black, c960] = loadPgnFile(fixture('setup.pgn')).games.map((g) => openGame(g));
    expect(kp!.errors).toEqual([]);
    expect(line(kp!.doc!)).toBe('Kd2 Kd4 e3+ Ke4');
    expect(nodeAt(kp!.doc!, 'Kd2', 'Ke4', 'Kc3').san).toBe('Kc3');

    expect(black!.errors).toEqual([]);
    const root = black!.doc!.nodes[black!.doc!.rootId]!;
    expect(root.ply).toBe(1);
    expect(writeGame(black!.doc!)).toContain('1... e5 2. Nf3 *');

    expect(c960!.errors).toEqual([]);
    expect(line(c960!.doc!)).toBe('e4 e5');
  });

  it('keeps unknown comment commands', () => {
    const { doc } = parseGame('1. e4 { Hi [%foo bar] [%clk 0:01:00] } *');
    const e4 = nodeAt(doc, 'e4');
    expect(e4.comments).toEqual(['Hi']);
    expect(e4.rawCommands).toEqual(['[%foo bar]']);
    expect(e4.clock).toBe(60);
    expect(writeGame(doc)).toContain('{ Hi [%clk 0:01:00] [%foo bar] }');
  });

  it('turns suffix annotations into NAGs', () => {
    const [first] = loadPgnFile(fixture('edge-cases.pgn')).games;
    const doc = openGame(first!).doc!;
    expect(nodeAt(doc, 'e4').nags).toEqual([5]);
    expect(nodeAt(doc, 'e4', 'e5', 'Nf3').nags).toEqual([1]);
    expect(nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6').comments).toEqual(['first', 'second']);
  });

  it('cuts off illegal lines and reports them', () => {
    const [bad, badFen] = loadPgnFile(fixture('malformed.pgn')).games.map((g) => openGame(g));
    expect(bad!.errors).toEqual(['Illegal move 2... Qxe4; the line stops there.']);
    expect(line(bad!.doc!)).toBe('e4 e5 Nf3 Nc6 Bb5');
    expect(nodeAt(bad!.doc!, 'e4', 'e5', 'Nf3').children).toHaveLength(1);

    expect(badFen!.errors[0]).toMatch(/Invalid starting position/);
    expect(badFen!.doc!.nodes[badFen!.doc!.rootId]!.children).toEqual([]);
  });

  it('survives a very long game without recursion limits', () => {
    // 2000 plies of knight shuffles
    const moves = Array.from({ length: 500 }, () => 'Nf3 Nf6 Ng1 Ng8').join(' ');
    const { doc, errors } = parseGame(moves);
    expect(errors).toEqual([]);
    expect(line(doc).split(' ')).toHaveLength(2000);
    expect(parseGame(writeGame(doc)).doc.nextId).toBe(2001);
  });
});

describe('round trip', () => {
  for (const name of FIXTURES) {
    it(`${name}: writing and re-reading gives the same tree`, () => {
      for (const entry of loadPgnFile(fixture(name)).games) {
        const { doc } = openGame(entry);
        const again = parseGame(writeGame(doc!)).doc;
        expect(shape(again)).toEqual(shape(doc!));
      }
    });

    it(`${name}: writing is idempotent`, () => {
      for (const entry of loadPgnFile(fixture(name)).games) {
        const once = writeGame(openGame(entry).doc!);
        expect(writeGame(parseGame(once).doc)).toBe(once);
      }
    });

    it(`${name}: an untouched file is written back from its raw text`, () => {
      const text = fixture(name);
      const out = serializePgnFile(loadPgnFile(text));
      expect(out).toBe(splitGames(text).join('\n\n') + '\n');
      // opening games for viewing doesn't make them dirty
      const opened = loadPgnFile(text);
      opened.games = opened.games.map(openGame);
      expect(serializePgnFile(opened)).toBe(out);
    });
  }
});

describe('serializePgnFile', () => {
  it('rewrites only edited games', () => {
    const file = loadPgnFile(fixture('lichess-export.pgn'));
    const g2 = openGame(file.games[1]!);
    const doc = {
      ...g2.doc!,
      headers: g2.doc!.headers.map(([k, v]): [string, string] => [k, k === 'White' ? 'dave' : v]),
    };
    file.games[1] = updateGame(g2, doc);
    const out = serializePgnFile(file);
    const [a, b] = splitGames(out);
    expect(a).toBe(file.games[0]!.raw);
    expect(b).toContain('[White "dave"]');
    expect(file.games[1]!.headers.White).toBe('dave');
  });

  it('writes new games', () => {
    const file = { games: [entryFromDoc(newGame())] };
    expect(serializePgnFile(file)).toBe(
      '[Event "?"]\n[Site "?"]\n[Date "????.??.??"]\n[Round "?"]\n[White "?"]\n[Black "?"]\n[Result "*"]\n\n*\n',
    );
  });

  it('newGame with a FEN adds SetUp/FEN', () => {
    const doc = newGame({ fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', headers: [['White', 'Me']] });
    expect(doc.headers).toContainEqual(['SetUp', '1']);
    expect(doc.headers).toContainEqual(['White', 'Me']);
    expect(parseGame(writeGame(doc)).errors).toEqual([]);
  });
});
