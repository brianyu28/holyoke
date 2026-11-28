import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { GameDoc, MoveNode, NodeId } from '../src';

export const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

export const FIXTURES = [
  'opening.pgn',
  'lichess-export.pgn',
  'setup.pgn',
  'edge-cases.pgn',
] as const;

/** Id-free structural view of a doc, for comparing trees. */
export function shape(doc: GameDoc): unknown {
  const rec = (id: NodeId): unknown => {
    const { id: _id, parentId: _p, children, shapes, ...rest } = doc.nodes[id]!;
    return {
      ...rest,
      shapes: shapes.map((s) => `${s.color}:${s.from}-${s.to}`).toSorted(),
      children: children.map(rec),
    };
  };
  return { headers: doc.headers, gameComments: doc.gameComments, tree: rec(doc.rootId) };
}

/** Find the node reached by a sequence of SANs from the root. */
export function nodeAt(doc: GameDoc, ...sans: string[]): MoveNode {
  let n = doc.nodes[doc.rootId]!;
  for (const san of sans) {
    const next = n.children.map((c) => doc.nodes[c]!).find((c) => c.san === san);
    if (!next) throw new Error(`No ${san} after ${n.san || 'start'}`);
    n = next;
  }
  return n;
}

/** Main line as SAN text. */
export function line(doc: GameDoc, from: NodeId = doc.rootId): string {
  const out: string[] = [];
  for (let n = doc.nodes[from]!; n.children[0]; n = doc.nodes[n.children[0]]!) {
    out.push(doc.nodes[n.children[0]]!.san);
  }
  return out.join(' ');
}

/** Movetext only (no headers), whitespace-normalized. */
export const movetext = (pgn: string): string =>
  pgn.split('\n\n').slice(1).join(' ').replace(/\s+/g, ' ').trim();
