import { describe, expect, it } from 'vitest';
import { mainline, parseGame, type GameDoc } from '@holyoke/core';
import { layoutTree } from '../src/state/treeLayout';
import { LAYOUT_PRESETS, cleanLayout } from '../src/state/layout';
import { forwardLine, nextChild } from '../src/state/game';
import { SAMPLE_PGN } from '../src/sample';

const san = (doc: GameDoc, id: string) => doc.nodes[id]!.san;
const find = (doc: GameDoc, s: string, ply: number) =>
  Object.values(doc.nodes).find((n) => n.san === s && n.ply === ply)!.id;

describe('tree layout', () => {
  const { doc } = parseGame(
    '1. e4 e5 (1... c5 2. Nf3 d6 (2... Nc6 3. d4) 3. d4) (1... e6 2. d4) 2. Nf3 (2. Nc3 Nf6) Nc6 *',
  );
  const { cells, cols, rows } = layoutTree(doc, 'compact');
  const at = (s: string, ply: number) => cells.get(find(doc, s, ply))!;

  it('puts the main line on the first row, one column per move', () => {
    expect(at('e4', 1)).toMatchObject({ col: 1, row: 0 });
    expect(mainline(doc).map((id) => cells.get(id)!.row)).toEqual([0, 0, 0, 0]);
    expect(cells.get(mainline(doc)[3]!)).toMatchObject({ col: 4 });
    expect(cells.get(doc.rootId)).toMatchObject({ col: 0, row: 0 });
    expect(cols).toBe(6); // root + 5 plies (1... c5 line reaches ply 5)
  });

  it('places variations depth-first, below their parent, without overlaps', () => {
    expect(at('c5', 2).row).toBe(1);
    // 2... Nc6 (a sub-variation of 1... c5) sits under it, before 1... e6
    const subNc6 = [...cells.values()].find((c) => san(doc, c.id) === 'Nc6' && c.row > 0)!;
    expect(subNc6.row).toBe(2);
    expect(at('e6', 2).row).toBeGreaterThan(subNc6.row);
    expect(at('Nc3', 3).row).toBeGreaterThan(0);

    const seen = new Set<string>();
    for (const c of cells.values()) {
      const key = `${c.col},${c.row}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    expect(rows).toBe(Math.max(...[...cells.values()].map((c) => c.row)) + 1);
  });
});

/**
 * Lines in the drawn tree that cross: a variation's connector dropping (at its parent's
 * column + 0.5) through a row where another line runs past that point.
 */
function crossings(doc: GameDoc, layout: ReturnType<typeof layoutTree>): number {
  const runs: { row: number; from: number; to: number }[] = []; // horizontal edges
  const drops: { x: number; top: number; bottom: number }[] = [];
  for (const c of layout.cells.values()) {
    const parentId = doc.nodes[c.id]!.parentId;
    if (!parentId) continue;
    const p = layout.cells.get(parentId)!;
    if (p.row === c.row) runs.push({ row: c.row, from: p.col, to: c.col });
    else drops.push({ x: p.col + 0.5, top: p.row, bottom: c.row });
  }
  let n = 0;
  for (const d of drops) {
    for (const r of runs) {
      if (r.row > d.top && r.row < d.bottom && r.from < d.x && d.x < r.to) n++;
    }
  }
  return n;
}

describe('tree layout modes', () => {
  // variations at moves 1, 2 and 3, the first one long: the later drops must pass it
  const { doc } = parseGame(
    '1. e4 (1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5) 1... e5 2. Nf3 (2. f4 exf4) 2... Nc6 ' +
      '(2... d6 3. d4) 3. Bb5 (3. Bc4 Bc5 (3... Nf6 4. Ng5)) 3... a6 *',
  );

  it('clear: no line crosses another', () => {
    expect(crossings(doc, layoutTree(doc, 'clear'))).toBe(0);
    const sample = parseGame(SAMPLE_PGN).doc;
    expect(crossings(sample, layoutTree(sample, 'clear'))).toBe(0);
  });

  it('compact: connectors can cross', () => {
    expect(crossings(doc, layoutTree(doc, 'compact'))).toBeGreaterThan(0);
  });

  it('clear: later branches sit nearest the line', () => {
    const { cells } = layoutTree(doc, 'clear');
    expect(cells.get(find(doc, 'Bc4', 5))!.row).toBe(1);
    expect(cells.get(find(doc, 'd4', 1))!.row).toBeGreaterThan(cells.get(find(doc, 'f4', 3))!.row);
  });
});

describe('current line', () => {
  const { doc } = parseGame('1. e4 e5 (1... c5 2. Nf3) 2. Nf3 *');
  const e4 = find(doc, 'e4', 1);
  const c5 = find(doc, 'c5', 2);

  it('follows remembered moves, else the main line', () => {
    expect(nextChild(doc, {}, e4)).toBe(find(doc, 'e5', 2));
    expect(nextChild(doc, { [e4]: c5 }, e4)).toBe(c5);
    expect(forwardLine(doc, { [e4]: c5 }, doc.rootId).map((id) => san(doc, id))).toEqual([
      'e4',
      'c5',
      'Nf3',
    ]);
  });
});

describe('panel layout', () => {
  it('drops empty tabs, duplicates and unknown views', () => {
    expect(cleanLayout([['moves', 'moves', 'nope'], [], ['tree']])).toEqual([['moves'], ['tree']]);
    expect(cleanLayout([[]])).toEqual(LAYOUT_PRESETS.standard.tabs);
  });
});
