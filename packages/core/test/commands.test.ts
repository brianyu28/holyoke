import { describe, expect, it } from 'vitest';
import {
  commands as c,
  edit,
  emptyHistory,
  newGame,
  parseGame,
  record,
  redo,
  undo,
  writeGame,
  type GameDoc,
} from '../src';
import { fixture, line, movetext, nodeAt } from './helpers';

const opening = () => parseGame(fixture('opening.pgn')).doc;
const ids = (doc: GameDoc, ...sans: string[]) => nodeAt(doc, ...sans).id;

describe('moves', () => {
  it('addMove follows existing moves and adds variations at the end', () => {
    const doc = parseGame('1. e4 e5 *').doc;
    const before = Object.keys(doc.nodes).length;
    expect(c.addMove(doc, doc.rootId, 'e2e4')).toBe(ids(doc, 'e4'));
    const d4 = c.addMove(doc, doc.rootId, 'd2d4')!;
    expect(doc.nodes[doc.rootId]!.children).toEqual([ids(doc, 'e4'), d4]);
    expect(c.addMove(doc, doc.rootId, 'e2e5')).toBeNull();
    expect(Object.keys(doc.nodes)).toHaveLength(before + 1);
  });

  it('accepts both castling notations and promotions', () => {
    const doc = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 *').doc;
    const end = ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
    const castle = c.addMove(doc, end, 'e1g1')!;
    expect(doc.nodes[castle]!.san).toBe('O-O');
    expect(c.addMove(doc, end, 'e1h1')).toBe(castle);

    const p = newGame({ fen: '8/4P3/8/8/8/8/k7/4K3 w - - 0 1' });
    expect(p.nodes[c.addMove(p, p.rootId, 'e7e8n')!]!.san).toBe('e8=N');
    expect(c.addMove(p, p.rootId, 'e7e8')).toBeNull(); // promotion piece required
  });

  it('addMainMove and overwriteMove', () => {
    const doc = parseGame('1. e4 e5 2. Nf3 *').doc;
    const d4 = c.addMainMove(doc, doc.rootId, 'd2d4')!;
    expect(doc.nodes[doc.rootId]!.children[0]).toBe(d4);
    expect(writeGame(doc)).toContain('1. d4 ( 1. e4 e5 2. Nf3 ) *');
    c.overwriteMove(doc, doc.rootId, 'c2c4');
    expect(movetext(writeGame(doc))).toBe('1. c4 *');
  });

  it('addLine plays a sequence and fails on an illegal move', () => {
    const doc = newGame();
    const end = c.addLine(doc, doc.rootId, ['e2e4', 'c7c5', 'g1f3'])!;
    expect(line(doc)).toBe('e4 c5 Nf3');
    expect(doc.nodes[end]!.san).toBe('Nf3');
    expect(c.addLine(doc, doc.rootId, ['d2d4', 'd2d4'])).toBeNull();
  });
});

describe('deleting', () => {
  it('deleteNode removes the subtree', () => {
    const doc = opening();
    const total = Object.keys(doc.nodes).length;
    const bb5 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bb5');
    c.deleteNode(doc, bb5.id);
    expect(writeGame(doc)).not.toContain('Bb5');
    expect(Object.keys(doc.nodes).length).toBe(total - 7); // Bb5 a6 Ba4 Nf6 + Nf6 O-O Nxe4
    expect(() => c.deleteNode(doc, doc.rootId)).toThrow('Cannot delete the root');
  });

  it('truncateAfter keeps the move and drops what follows', () => {
    const doc = opening();
    c.truncateAfter(doc, ids(doc, 'e4', 'e5'));
    expect(movetext(writeGame(doc))).toMatch(/1\. e4 e5 \*$/);
  });
});

describe('variation order (= PGN order)', () => {
  it('makeMainline promotes the whole path', () => {
    const doc = opening();
    c.makeMainline(doc, ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O'));
    expect(line(doc)).toBe('e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4');
    expect(movetext(writeGame(doc))).toContain(
      '1. e4 e5 2. Nf3 Nc6 { The other main try: } 3. Bb5 { The Ruy Lopez. }',
    );
  });

  it('promoteVariation moves up one slot where the line branches', () => {
    const doc = opening();
    const d4 = ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4');
    c.promoteVariation(doc, d4); // from a deep node: acts at the branch point (3. d4)
    const nc6 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6');
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['Bc4', 'd4', 'Bb5']);
    c.promoteVariation(doc, d4);
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['d4', 'Bc4', 'Bb5']);
    c.promoteVariation(doc, d4); // already main line: no-op
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['d4', 'Bc4', 'Bb5']);
    expect(movetext(writeGame(doc))).toContain('3. d4 ( 3. Bc4 $1');
  });

  it('demoteVariation and moveVariation', () => {
    const doc = opening();
    const nc6 = nodeAt(doc, 'e4', 'e5', 'Nf3', 'Nc6');
    c.demoteVariation(doc, ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4'));
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['Bb5', 'Bc4', 'd4']);
    c.moveVariation(doc, ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'd4'), 0);
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['d4', 'Bb5', 'Bc4']);
    c.moveVariation(doc, ids(doc, 'e4', 'e5', 'Nf3', 'Nc6', 'd4'), 99);
    expect(nc6.children.map((x) => doc.nodes[x]!.san)).toEqual(['Bb5', 'Bc4', 'd4']);
  });
});

describe('annotations', () => {
  it('toggleNag keeps exclusive groups exclusive', () => {
    const doc = parseGame('1. e4 *').doc;
    const e4 = ids(doc, 'e4');
    c.toggleNag(doc, e4, 1);
    c.toggleNag(doc, e4, 16);
    c.toggleNag(doc, e4, 146);
    c.toggleNag(doc, e4, 2); // replaces !
    expect(doc.nodes[e4]!.nags).toEqual([16, 146, 2]);
    c.toggleNag(doc, e4, 2);
    expect(doc.nodes[e4]!.nags).toEqual([16, 146]);
    expect(writeGame(doc)).toContain('1. e4 $16 $146 *');
  });

  it('toggleShape adds, recolors and removes like lichess', () => {
    const doc = parseGame('1. e4 *').doc;
    const e4 = ids(doc, 'e4');
    c.toggleShape(doc, e4, { color: 'green', from: 12, to: 28 });
    c.toggleShape(doc, e4, { color: 'red', from: 12, to: 28 });
    expect(doc.nodes[e4]!.shapes).toEqual([{ color: 'red', from: 12, to: 28 }]);
    expect(writeGame(doc)).toContain('[%cal Re2e4]');
    c.toggleShape(doc, e4, { color: 'red', from: 12, to: 28 });
    expect(doc.nodes[e4]!.shapes).toEqual([]);
  });

  it('comments, headers and clearing', () => {
    const doc = parseGame(fixture('opening.pgn')).doc;
    const e4 = ids(doc, 'e4');
    c.setComments(doc, e4, ['  King pawn. ', '']);
    c.setStartingComments(doc, e4, ['Start:']);
    c.setComments(doc, doc.rootId, []);
    c.setHeader(doc, 'White', 'Me');
    c.setHeader(doc, 'Annotator', null);
    c.setHeader(doc, 'Opening', 'Italian');
    expect(writeGame(doc)).toMatch(
      /\[White "Me"\][\s\S]*\[Opening "Italian"\]\n\n\{ Start: \} 1\. e4 \{ King pawn\. \}/,
    );
    expect(writeGame(doc)).not.toContain('Annotator');
    c.clearAnnotations(doc);
    const text = writeGame(doc);
    expect(text).not.toMatch(/[{$]/);
  });
});

describe('edit + undo/redo', () => {
  it('records patches, undoes and redoes, and keeps ids stable', () => {
    let doc = parseGame('1. e4 e5 *').doc;
    const original = doc;
    let history = emptyHistory();

    const r1 = edit(doc, 'Play d4', (d) => c.addMove(d, d.rootId, 'd2d4'));
    doc = r1.doc;
    history = record(history, r1.entry);
    const d4 = r1.result!;
    expect(original.nodes[original.rootId]!.children).toHaveLength(1); // immutable
    expect(doc.nodes[doc.rootId]!.children).toHaveLength(2);

    const r2 = edit(doc, 'Comment', (d) => c.setComments(d, d4, ['Queen pawn']));
    doc = r2.doc;
    history = record(history, r2.entry);
    expect(r2.doc.nodes[ids(doc, 'e4')]).toBe(r1.doc.nodes[ids(doc, 'e4')]); // structural sharing

    const noop = edit(doc, 'Nothing', (d) => c.addMove(d, d.rootId, 'e2e4'));
    expect(noop.entry).toBeNull();
    expect(record(history, noop.entry)).toBe(history);

    let u = undo(doc, history)!;
    expect(u.doc.nodes[d4]!.comments).toEqual([]);
    u = undo(u.doc, u.history)!;
    expect(u.doc.nodes[d4]).toBeUndefined();
    expect(writeGame(u.doc)).toBe(writeGame(original));
    expect(undo(u.doc, u.history)).toBeNull();

    let r = redo(u.doc, u.history)!;
    r = redo(r.doc, r.history)!;
    expect(r.doc.nodes[d4]!.comments).toEqual(['Queen pawn']);
    expect(redo(r.doc, r.history)).toBeNull();

    // a new edit after undo clears the redo stack
    const back = undo(r.doc, r.history)!;
    const r3 = edit(back.doc, 'Play c4', (d) => c.addMove(d, d.rootId, 'c2c4'));
    expect(record(back.history, r3.entry).future).toEqual([]);
  });
});
