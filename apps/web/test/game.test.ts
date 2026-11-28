import { describe, expect, it } from 'vitest';
import { parseGame, writeGame, type GameDoc } from '@holyoke/core';
import { parseSquare } from 'chessops/util';
import { createGameStore } from '../src/state/game';
import { boardView } from '../src/state/boardView';

const PGN = '1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 Nc6 3. Bc4 *';
const store = () => createGameStore(parseGame(PGN).doc);
const san = (doc: GameDoc, id: string) => doc.nodes[id]!.san;
const sq = (s: string) => parseSquare(s)!;

describe('navigation', () => {
  it('steps back and forward along the main line', () => {
    const s = store();
    const g = s.getState;
    g().forward();
    g().forward();
    expect(san(g().doc, g().currentId)).toBe('e5');
    g().back();
    expect(san(g().doc, g().currentId)).toBe('e4');
    g().toEnd();
    expect(san(g().doc, g().currentId)).toBe('Bc4');
    g().toStart();
    expect(g().currentId).toBe(g().doc.rootId);
    g().back(); // no-op at the start
    expect(g().currentId).toBe(g().doc.rootId);
  });

  it('switches variations with siblings and remembers them for forward', () => {
    const s = store();
    const g = s.getState;
    g().forward();
    g().forward(); // 1... e5
    g().nextSibling(); // 1... c5
    expect(san(g().doc, g().currentId)).toBe('c5');
    g().nextSibling(); // no more siblings
    expect(san(g().doc, g().currentId)).toBe('c5');
    g().back();
    g().forward(); // returns into c5, not e5
    expect(san(g().doc, g().currentId)).toBe('c5');
    g().toStart();
    g().toEnd(); // follows the remembered line
    expect(san(g().doc, g().currentId)).toBe('Nf3');
    g().previousSibling(); // no previous sibling of 2. Nf3 in this line
    expect(san(g().doc, g().currentId)).toBe('Nf3');
  });

  it('jumps between branch points', () => {
    const g = store().getState;
    g().nextBranch();
    expect(san(g().doc, g().currentId)).toBe('e4');
    g().nextBranch();
    expect(san(g().doc, g().currentId)).toBe('Bc4'); // line end
    g().previousBranch();
    expect(san(g().doc, g().currentId)).toBe('e4');
  });
});

describe('playing moves', () => {
  it('follows existing moves, adds variations, normalizes castling', () => {
    const g = store().getState;
    expect(g().playMove('e2e4', 'variation')).toBe('moved');
    expect(g().history.past).toHaveLength(0); // following isn't an edit
    expect(g().playMove('d7d5', 'variation')).toBe('moved');
    expect(san(g().doc, g().currentId)).toBe('d5');
    expect(writeGame(g().doc)).toContain('1. e4 e5 ( 1... c5 2. Nf3 ) ( 1... d5 )');
    expect(g().playMove('a1a8', 'variation')).toBe('illegal');

    const c = createGameStore(parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O *').doc).getState;
    c().toEnd();
    c().back();
    expect(c().playMove('e1g1', 'variation')).toBe('moved'); // existing O-O, given as e1g1
    expect(c().history.past).toHaveLength(0);
  });

  it('asks before adding when the setting says so', () => {
    const g = store().getState;
    g().forward();
    expect(g().playMove('c7c6', 'ask')).toBe('pending');
    expect(g().pendingMove).not.toBeNull();
    g().resolvePendingMove(null);
    expect(g().pendingMove).toBeNull();
    expect(g().history.past).toHaveLength(0);

    g().playMove('c7c6', 'ask');
    g().resolvePendingMove('mainline');
    expect(san(g().doc, g().currentId)).toBe('c6');
    expect(writeGame(g().doc)).toMatch(/^1\. e4 c6 \( 1\.\.\. e5/m);

    g().back();
    g().playMove('d7d5', 'ask');
    g().resolvePendingMove('overwrite');
    expect(writeGame(g().doc).trim().split('\n').at(-1)).toBe('1. e4 d5 *');

    // no question when the position has no moves yet
    expect(g().playMove('e4d5', 'ask')).toBe('moved');
  });
});

describe('undo/redo', () => {
  it('restores the document and the cursor', () => {
    const g = store().getState;
    g().forward();
    const e4 = g().currentId;
    g().playMove('c7c6', 'variation');
    const c6 = g().currentId;
    g().undo();
    expect(g().doc.nodes[c6]).toBeUndefined();
    expect(g().currentId).toBe(e4);
    g().redo();
    expect(g().currentId).toBe(c6);
    expect(san(g().doc, c6)).toBe('c6');
    g().redo(); // nothing to redo
    expect(g().currentId).toBe(c6);
  });

  it('apply moves the cursor off deleted nodes', async () => {
    const { commands } = await import('@holyoke/core');
    const g = store().getState;
    g().toEnd();
    const e4 = g().doc.nodes[g().doc.rootId]!.children[0]!;
    const e5 = g().doc.nodes[e4]!.children[0]!;
    g().apply('Delete', (d) => commands.deleteNode(d, e5)); // the cursor (Bc4) goes with it
    expect(g().currentId).toBe(e4);
  });
});

describe('boardView', () => {
  it('describes the position, last move, check and variation arrows', () => {
    const doc = parseGame('1. e4 e5 ( 1... c5 ) 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# *').doc;
    const root = boardView(doc, doc.rootId, { variationArrows: true });
    expect(root.turnColor).toBe('white');
    expect(root.dests.get(sq('g1'))).toEqual([sq('f3'), sq('h3')]);
    expect(root.autoShapes).toEqual([
      { from: sq('e2'), to: sq('e4'), brush: 'blue', opacity: 0.7 },
    ]);

    const e4 = doc.nodes[doc.rootId]!.children[0]!;
    const v = boardView(doc, e4, { variationArrows: true });
    expect(v.lastMove).toEqual([sq('e2'), sq('e4')]);
    expect(v.autoShapes.map((a) => a.brush)).toEqual(['paleBlue', 'blue']); // next drawn last
    expect(boardView(doc, e4, { variationArrows: false }).autoShapes).toEqual([]);

    let mate = doc.rootId;
    while (doc.nodes[mate]!.children[0]) mate = doc.nodes[mate]!.children[0]!;
    expect(boardView(doc, mate, { variationArrows: true }).check).toBe(sq('e8'));
  });

  it('shows castling as the king moving two squares', () => {
    const doc = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O *').doc;
    let id = doc.rootId;
    while (doc.nodes[id]!.children[0]) id = doc.nodes[id]!.children[0]!;
    expect(boardView(doc, id, { variationArrows: true }).lastMove).toEqual([sq('e1'), sq('g1')]);
  });

  it('includes PGN shapes', () => {
    const doc = parseGame('1. e4 { [%cal Gg1f3] [%csl Re5] } *').doc;
    const e4 = doc.nodes[doc.rootId]!.children[0]!;
    expect(boardView(doc, e4, { variationArrows: true }).shapes).toEqual([
      { from: sq('g1'), to: sq('f3'), brush: 'green' },
      { from: sq('e5'), to: sq('e5'), brush: 'red' },
    ]);
  });
});
