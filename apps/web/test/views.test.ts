import { describe, expect, it } from 'vitest';
import { mainline, parseGame, type GameDoc } from '@holyoke/core';
import { layoutTree } from '../src/state/treeLayout';
import {
  addTab,
  addView,
  cleanLayout,
  moveTab,
  moveView,
  presetLayout,
  removeTab,
  removeView,
  resizeViews,
  sameShape,
  type PanelLayout,
  type ViewId,
} from '../src/state/layout';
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
  const names = (l: PanelLayout) => l.map((t) => t.views.map((v) => v.view));
  const layout = (...tabs: ViewId[][]) => cleanLayout(tabs);

  it('reads old layouts and drops empty tabs, repeats and unknown views', () => {
    const l = cleanLayout([['moves', 'moves', 'nope'], [], ['tree']]);
    expect(names(l)).toEqual([['moves'], ['tree']]);
    expect(new Set(l.map((t) => t.id)).size).toBe(2);
    expect(names(cleanLayout([[]]))).toEqual(names(presetLayout('standard')));
    expect(cleanLayout([{ id: 'a', views: [{ view: 'tree', size: 2 }, { view: 'x' }] }])).toEqual([
      { id: 'a', views: [{ view: 'tree', size: 2 }] },
    ]);
    // repeated ids get new ones
    const dup = cleanLayout([
      { id: 'a', views: ['moves'] },
      { id: 'a', views: ['tree'] },
    ]);
    expect(dup[0]!.id).not.toBe(dup[1]!.id);
  });

  it('moves, adds and removes tabs', () => {
    const l = layout(['moves'], ['tree'], ['game']);
    expect(names(moveTab(l, 0, 2))).toEqual([['tree'], ['game'], ['moves']]);
    expect(names(addTab(l, 'engine', 0))).toEqual([['moves'], ['engine'], ['tree'], ['game']]);
    expect(names(removeTab(l, 1))).toEqual([['moves'], ['game']]);
    expect(removeTab(layout(['moves']), 0)).toHaveLength(1); // never no tabs
  });

  it('moves views within and between tabs', () => {
    const l = layout(['engine', 'moves', 'annotate'], ['tree']);
    expect(names(moveView(l, 0, 2, 0, 0))).toEqual([['annotate', 'engine', 'moves'], ['tree']]);
    expect(names(moveView(l, 0, 1, 1))).toEqual([
      ['engine', 'annotate'],
      ['tree', 'moves'],
    ]);
    expect(names(moveView(l, 1, 0, 0, 1))).toEqual([['engine', 'tree', 'moves', 'annotate']]);
    const both = layout(['engine', 'moves'], ['engine', 'tree']);
    expect(moveView(both, 0, 0, 1)).toBe(both); // that tab already has it
  });

  it('adds and removes views; an emptied tab goes', () => {
    const l = layout(['moves'], ['tree']);
    expect(names(addView(l, 1, 'next', 0))).toEqual([['moves'], ['next', 'tree']]);
    expect(addView(l, 0, 'moves')).toBe(l);
    expect(names(removeView(l, 1, 0))).toEqual([['moves']]);
  });

  it('sets and resets sizes', () => {
    const l = resizeViews(layout(['moves', 'annotate']), 0, { 0: 1.5, 1: 200 });
    expect(l[0]!.views).toEqual([
      { view: 'moves', size: 1.5 },
      { view: 'annotate', size: 200 },
    ]);
    expect(resizeViews(l, 0, { 1: undefined })[0]!.views[1]).toEqual({ view: 'annotate' });
    expect(sameShape(l, layout(['moves', 'annotate']))).toBe(true);
  });
});
