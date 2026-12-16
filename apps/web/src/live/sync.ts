import { commands, type GameDoc, type MoveNode, type NodeId } from '@holyoke/core';

/**
 * Keeping a game that's being played (see live.ts) in step with the move tree, whatever the
 * user has added to it: the moves played are the main line, and everything else stays.
 */

export interface LiveMove {
  /** UCI, as Lichess sends it. */
  uci: string;
  /** Time left after the move, in seconds. */
  clock?: number;
}

/** The moves of a game's main line. */
export function mainMoves(doc: GameDoc): LiveMove[] {
  const out: LiveMove[] = [];
  for (let n = doc.nodes[doc.rootId]!; n.children.length;) {
    n = doc.nodes[n.children[0]!]!;
    out.push({ uci: n.uci, clock: n.clock });
  }
  return out;
}

/** The game a broadcast or Lichess game came from: its id, from `GameURL` or `Site`. */
export function liveKey(headers: Readonly<Record<string, string>> | undefined): string | undefined {
  const url = headers?.GameURL ?? headers?.Site ?? '';
  const m = /^https:\/\/lichess\.org\/(?:broadcast\/.*\/)?([A-Za-z0-9]{8})$/.exec(url);
  return m?.[1];
}

/** The node at the end of `line` (UCIs, as in the doc), or as far along it as the doc goes. */
export function lineEnd(doc: GameDoc, line: readonly string[]): NodeId {
  let id = doc.rootId;
  for (const uci of line) {
    const next = doc.nodes[id]!.children.find((c) => doc.nodes[c]?.uci === uci);
    if (!next) break;
    id = next;
  }
  return id;
}

const annotated = (n: MoveNode) =>
  n.comments.length > 0 ||
  n.startingComments.length > 0 ||
  n.nags.length > 0 ||
  n.shapes.length > 0;

/**
 * Make `moves` the main line of `doc` (an Immer draft: call inside `edit()`), with their
 * clocks, keeping every other move. Moves the game no longer has (a broadcaster's correction)
 * that were only ever the game's, `previous`, are removed; anything the user added stays.
 * Returns the line as it is in the doc (UCIs in the doc's form), as far as its moves are legal.
 */
export function syncLine(
  doc: GameDoc,
  moves: readonly LiveMove[],
  previous: readonly string[] = [],
): string[] {
  // Undoing a user's edit made before some live moves arrived can leave a child that's gone.
  for (const n of Object.values(doc.nodes)) {
    if (n.children.some((c) => !doc.nodes[c])) n.children = n.children.filter((c) => doc.nodes[c]);
  }

  const line: string[] = [];
  let id = doc.rootId;
  for (const m of moves) {
    const next = commands.addMove(doc, id, m.uci);
    if (!next) break;
    if (doc.nodes[id]!.children[0] !== next) commands.moveVariation(doc, next, 0);
    const node = doc.nodes[next]!;
    if (m.clock !== undefined && node.clock !== m.clock) node.clock = m.clock;
    line.push(node.uci);
    id = next;
  }

  // Where the previous line leaves the new one, drop what's left of it if nobody touched it.
  let at = doc.rootId;
  for (let i = 0; i < previous.length; i++) {
    const child = doc.nodes[at]!.children.find((c) => doc.nodes[c]!.uci === previous[i]);
    if (!child) break;
    if (line[i] === previous[i]) {
      at = child;
      continue;
    }
    if (untouched(doc, child, previous.slice(i))) commands.deleteNode(doc, child);
    break;
  }
  return line;
}

/** Is the subtree at `id` just `rest` (a single line), with no annotations? */
function untouched(doc: GameDoc, id: NodeId, rest: readonly string[]): boolean {
  let n: MoveNode | undefined = doc.nodes[id];
  for (let i = 0; n; i++) {
    if (n.uci !== rest[i] || annotated(n) || n.children.length > 1) return false;
    n = n.children[0] ? doc.nodes[n.children[0]] : undefined;
  }
  return true;
}

/** Copy headers that changed (the result, a rating) into the doc (an Immer draft). */
export function syncHeaders(doc: GameDoc, headers: readonly (readonly [string, string])[]) {
  for (const [k, v] of headers) {
    const have = doc.headers.find(([name]) => name === k);
    if (have?.[1] !== v) commands.setHeader(doc, k, v);
  }
}
