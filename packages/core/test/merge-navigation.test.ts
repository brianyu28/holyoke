import { describe, expect, it } from 'vitest';
import {
  continuation,
  extractLine,
  isAncestor,
  isMainline,
  isWhiteMove,
  lineEnd,
  mainline,
  mergeGames,
  mergeInto,
  moveNumber,
  nextBranchPoint,
  parseGame,
  pathTo,
  previousBranchPoint,
  sortNags,
  nagGlyph,
  toStandardUci,
  positionFromFen,
  variationDepth,
  walk,
  writeGame,
} from '../src';
import { fixture, line, movetext, nodeAt } from './helpers';

describe('mergeGames', () => {
  it('merges games into one tree, first game as main line', () => {
    const games = [
      '1. e4 e5 2. Nf3 { a } Nc6 *',
      '1. e4 c5 2. Nf3 d6 *',
      '1. e4 e5 2. Nf3 $1 { c } Nf6 *',
      '1. d4 d5 *',
    ].map((g) => parseGame(g).doc);
    const { trees } = mergeGames(games);
    expect(trees).toHaveLength(1);
    const [tree] = trees;
    expect(tree!.stats).toEqual({ games: 4, nodesAdded: 6, annotationsCombined: 1 });
    expect(movetext(writeGame(tree!.doc))).toBe(
      '1. e4 ( 1. d4 d5 ) 1... e5 ( 1... c5 2. Nf3 d6 ) 2. Nf3 $1 { a } { c } 2... Nc6 ( 2... Nf6 ) *',
    );
    // inputs untouched
    expect(line(games[0]!)).toBe('e4 e5 Nf3 Nc6');
  });

  it('groups games by starting position', () => {
    const kp = parseGame(fixture('setup.pgn')).doc;
    const { trees } = mergeGames([parseGame('1. e4 *').doc, kp, parseGame('1. d4 *').doc]);
    expect(trees.map((t) => t.sourceIndexes)).toEqual([[0, 2], [1]]);
  });

  it('keeps the first game’s NAG within an exclusive group, unions shapes', () => {
    const a = parseGame('1. e4! { [%cal Ge2e4] } *').doc;
    const b = parseGame('1. e4? $146 { [%cal Re2e4,Gd2d4] } *').doc;
    mergeInto(a, b);
    const e4 = nodeAt(a, 'e4');
    expect(e4.nags).toEqual([1, 146]);
    expect(e4.shapes).toEqual([
      { color: 'green', from: 12, to: 28 },
      { color: 'green', from: 11, to: 27 },
    ]);
  });

  it('refuses different starting positions', () => {
    expect(() => mergeInto(parseGame('*').doc, parseGame(fixture('setup.pgn')).doc)).toThrow(
      'different positions',
    );
  });

  it('a merged repertoire round-trips', () => {
    const merged = mergeGames([
      parseGame(fixture('opening.pgn')).doc,
      parseGame(fixture('lichess-export.pgn')).doc,
    ]).trees[0]!.doc;
    expect(writeGame(parseGame(writeGame(merged)).doc)).toBe(writeGame(merged));
    expect(nodeAt(merged, 'e4', 'e5', 'Qh5').san).toBe('Qh5');
  });
});

describe('navigation', () => {
  const doc = parseGame(fixture('opening.pgn')).doc;
  const n = (...sans: string[]) => nodeAt(doc, ...sans).id;

  it('paths and lines', () => {
    const a6 = n('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6');
    expect(pathTo(doc, a6).map((id) => doc.nodes[id]!.san)).toEqual([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
      'Bb5',
      'a6',
    ]);
    expect(continuation(doc, a6).map((id) => doc.nodes[id]!.san)).toEqual(['Ba4', 'Nf6']);
    expect(doc.nodes[lineEnd(doc, a6)]!.san).toBe('Nf6');
    expect(mainline(doc)).toHaveLength(24);
    expect(pathTo(doc, doc.rootId)).toEqual([]);
  });

  it('main line membership and depth', () => {
    expect(isMainline(doc, n('e4', 'e5', 'Nf3', 'Nc6', 'Bc4'))).toBe(true);
    expect(isMainline(doc, n('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'))).toBe(false);
    expect(variationDepth(doc, n('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O'))).toBe(2);
    expect(isAncestor(doc, n('e4'), n('e4', 'e5', 'Nf3'))).toBe(true);
    expect(isAncestor(doc, n('e4', 'e5', 'Nf3'), n('e4'))).toBe(false);
  });

  it('branch points', () => {
    const bc5 = n('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
    expect(doc.nodes[previousBranchPoint(doc, bc5)]!.san).toBe('Bc4');
    expect(doc.nodes[nextBranchPoint(doc, doc.rootId)]!.san).toBe('Nc6');
    expect(nextBranchPoint(doc, bc5)).toBe(lineEnd(doc, bc5));
    expect(previousBranchPoint(doc, n('e4'))).toBe(doc.rootId);
  });

  it('move numbers', () => {
    expect(moveNumber(nodeAt(doc, 'e4'))).toBe('1.');
    expect(moveNumber(nodeAt(doc, 'e4', 'e5'))).toBe('1...');
    expect(isWhiteMove(nodeAt(doc, 'e4', 'e5', 'Nf3'))).toBe(true);
    const kp = parseGame(fixture('setup.pgn').split('\n\n[Event "Black')[0]!).doc;
    expect(moveNumber(nodeAt(kp, 'Kd2', 'Kd4'))).toBe('1...');
  });

  it('walk visits every node in PGN order', () => {
    const order = walk(doc);
    expect(order).toHaveLength(Object.keys(doc.nodes).length);
    expect(order[0]).toBe(doc.rootId);
    const sans = order.map((id) => doc.nodes[id]!.san);
    expect(sans.indexOf('Bc5')).toBeLessThan(sans.indexOf('Bb5'));
  });
});

describe('extractLine', () => {
  it('keeps the path and its annotations, drops everything else', () => {
    const doc = parseGame(fixture('opening.pgn')).doc;
    const a6 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6');
    const extracted = extractLine(doc, a6.id);
    expect(movetext(writeGame(extracted))).toBe(
      '{ The Italian Game: quick development aimed at f7. } 1. e4 e5 2. Nf3 Nc6 ' +
        '{ The other main try: } 3. Bb5 { The Ruy Lopez. } a6 *',
    );
    expect(Object.keys(doc.nodes).length).toBeGreaterThan(Object.keys(extracted.nodes).length);
    expect(nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6').children).toHaveLength(3); // source untouched
  });
});

describe('game comment on the root', () => {
  it('reads and writes text and shapes before the first move', () => {
    const doc = parseGame('{ Start here. [%cal Ge2e4] } 1. e4 *').doc;
    const root = doc.nodes[doc.rootId]!;
    expect(root.comments).toEqual(['Start here.']);
    expect(root.shapes).toEqual([{ color: 'green', from: 12, to: 28 }]);
    expect(movetext(writeGame(doc))).toBe('{ Start here. [%cal Ge2e4] } 1. e4 *');
  });
});

describe('misc', () => {
  it('NAG helpers', () => {
    expect(sortNags([146, 16, 2])).toEqual([2, 16, 146]);
    expect(nagGlyph(1)).toBe('!');
    expect(nagGlyph(250)).toBe('$250');
  });

  it('toStandardUci converts chessops castling', () => {
    const pos = positionFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(toStandardUci(pos, 'e1h1')).toBe('e1g1');
    expect(toStandardUci(pos, 'e1a1')).toBe('e1c1');
    expect(toStandardUci(pos, 'a1a8')).toBe('a1a8');
  });
});
