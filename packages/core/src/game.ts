import {
  ChildNode,
  Node,
  defaultHeaders,
  makePgn,
  parsePgn,
  parseVariant,
  startingPosition,
  type Game,
  type PgnNodeData,
} from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { applyComments, writeComments } from './comment';
import { INITIAL_FEN, fenOf, playMove, plyOf, positionFromFen } from './position';
import type { GameDoc, MoveNode, NodeId, ParseResult } from './types';

export function allocId(doc: GameDoc): NodeId {
  return `n${(doc.nextId++).toString(36)}`;
}

export function createNode(
  doc: GameDoc,
  init: Pick<MoveNode, 'parentId' | 'san' | 'uci' | 'fen' | 'ply'>,
): MoveNode {
  const node: MoveNode = {
    id: allocId(doc),
    children: [],
    startingComments: [],
    comments: [],
    nags: [],
    shapes: [],
    rawCommands: [],
    ...init,
  };
  doc.nodes[node.id] = node;
  if (init.parentId) doc.nodes[init.parentId]?.children.push(node.id);
  return node;
}

/** A new, empty game. With a FEN, adds the SetUp/FEN tags. */
export function newGame(options: { fen?: string; headers?: [string, string][] } = {}): GameDoc {
  const fen = options.fen ?? INITIAL_FEN;
  const pos = positionFromFen(fen); // throws on invalid FEN
  const headers: [string, string][] = [...defaultHeaders()];
  if (fen !== INITIAL_FEN) headers.push(['SetUp', '1'], ['FEN', fen]);
  for (const [k, v] of options.headers ?? []) {
    const i = headers.findIndex(([name]) => name === k);
    if (i >= 0) headers[i] = [k, v];
    else headers.push([k, v]);
  }
  const doc: GameDoc = { headers, rootId: '', nodes: {}, nextId: 0 };
  doc.rootId = createNode(doc, {
    parentId: null,
    san: '',
    uci: '',
    fen: fenOf(pos),
    ply: plyOf(pos),
  }).id;
  return doc;
}

/** Convert a parsed chessops game into our tree. Illegal moves cut off their branch. */
export function fromChessops(game: Game<PgnNodeData>): ParseResult {
  const errors: string[] = [];
  const rules = parseVariant(game.headers.get('Variant'));
  if (rules && rules !== 'chess') {
    errors.push(`Unsupported variant: ${game.headers.get('Variant')}`);
  }
  const start = startingPosition(game.headers);
  const doc: GameDoc = {
    headers: [...game.headers],
    rootId: '',
    nodes: {},
    nextId: 0,
  };
  if (start.isErr || rules !== 'chess') {
    if (start.isErr) errors.push(`Invalid starting position: ${start.error.message}`);
    const pos = positionFromFen(INITIAL_FEN);
    doc.rootId = createNode(doc, {
      parentId: null,
      san: '',
      uci: '',
      fen: fenOf(pos),
      ply: 0,
    }).id;
    return { doc, errors };
  }
  const pos0 = start.value;
  const root = createNode(doc, {
    parentId: null,
    san: '',
    uci: '',
    fen: fenOf(pos0),
    ply: plyOf(pos0),
  });
  doc.rootId = root.id;
  applyComments(root, game.comments ?? []);

  // Iterative DFS (deep games would overflow the stack recursively).
  const stack: { src: Node<PgnNodeData>; parent: MoveNode }[] = [{ src: game.moves, parent: root }];
  while (stack.length) {
    const { src, parent } = stack.pop()!;
    const pos = positionFromFen(parent.fen);
    const next: typeof stack = [];
    for (const child of src.children) {
      const move = parseSan(pos, child.data.san);
      const played = move && playMove(pos, move);
      if (!played) {
        errors.push(
          `Illegal move ${moveLabel(parent.ply)}${child.data.san}; the line stops there.`,
        );
        continue;
      }
      const node = createNode(doc, { parentId: parent.id, ...played, ply: parent.ply + 1 });
      node.startingComments = child.data.startingComments ?? [];
      node.nags = child.data.nags ?? [];
      applyComments(node, child.data.comments ?? []);
      next.push({ src: child, parent: node });
    }
    stack.push(...next.toReversed());
  }
  return { doc, errors };
}

const moveLabel = (parentPly: number) =>
  `${Math.floor(parentPly / 2) + 1}${parentPly % 2 === 0 ? '.' : '...'} `;

export function toChessops(doc: GameDoc): Game<PgnNodeData> {
  const rootComments = writeComments(doc.nodes[doc.rootId]!);
  const moves = new Node<PgnNodeData>();
  const stack: { id: NodeId; out: Node<PgnNodeData> }[] = [{ id: doc.rootId, out: moves }];
  while (stack.length) {
    const { id, out } = stack.pop()!;
    for (const cid of doc.nodes[id]!.children) {
      const n = doc.nodes[cid]!;
      const comments = writeComments(n);
      const child = new ChildNode<PgnNodeData>({
        san: n.san,
        startingComments: n.startingComments.length ? [...n.startingComments] : undefined,
        comments: comments.length ? comments : undefined,
        nags: n.nags.length ? [...n.nags] : undefined,
      });
      out.children.push(child);
      stack.push({ id: cid, out: child });
    }
  }
  return {
    headers: new Map(doc.headers),
    comments: rootComments.length ? rootComments : undefined,
    moves,
  };
}

/**
 * Drop a BOM and the `%` escape lines and `;` comment lines that precede the first tag.
 * chessops would otherwise read them as an extra, empty game.
 */
function stripPreamble(pgn: string): string {
  const lines = pgn.replace(/^﻿/, '').split(/\r?\n/);
  let i = 0;
  while (i < lines.length && /^\s*(?:[;%].*)?$/.test(lines[i]!)) i++;
  return lines.slice(i).join('\n');
}

/** Parse the first game in `pgn`. */
export function parseGame(pgn: string): ParseResult {
  const [game] = parsePgn(stripPreamble(pgn));
  if (!game) return { doc: newGame(), errors: ['No game found'] };
  return fromChessops(game);
}

/** Serialize one game (ends with a newline). */
export function writeGame(doc: GameDoc): string {
  return makePgn(toChessops(doc));
}

export function getHeader(doc: GameDoc, name: string): string | undefined {
  return doc.headers.find(([k]) => k === name)?.[1];
}
