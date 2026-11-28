import { addMove } from './commands';
import { nagGroup } from './nag';
import type { GameDoc, MoveNode, NodeId } from './types';

export interface MergeStats {
  /** Games merged into this tree (including the first). */
  games: number;
  /** Nodes added on top of the first game. */
  nodesAdded: number;
  /** Nodes whose comments, NAGs or shapes were combined from several games. */
  annotationsCombined: number;
}

/**
 * Merge `src` into `dst`, which must start from the same position. Moves that `dst` already
 * has are followed; new moves are added as variations, in `src`'s order. Mutates `dst`
 * (call inside `edit()` for undo).
 */
export function mergeInto(dst: GameDoc, src: GameDoc): Omit<MergeStats, 'games'> {
  const stats = { nodesAdded: 0, annotationsCombined: 0 };
  if (dst.nodes[dst.rootId]!.fen !== src.nodes[src.rootId]!.fen) {
    throw new Error('Games start from different positions');
  }
  for (const c of src.gameComments) if (!dst.gameComments.includes(c)) dst.gameComments.push(c);

  const stack: [NodeId, NodeId][] = [[src.rootId, dst.rootId]];
  while (stack.length) {
    const [sid, did] = stack.pop()!;
    const pairs: [NodeId, NodeId][] = [];
    for (const scid of src.nodes[sid]!.children) {
      const s = src.nodes[scid]!;
      const existing = dst.nodes[did]!.children.find((c) => dst.nodes[c]!.uci === s.uci);
      if (existing) {
        if (combine(dst.nodes[existing]!, s)) stats.annotationsCombined++;
        pairs.push([scid, existing]);
      } else {
        const id = addMove(dst, did, s.uci);
        if (!id) continue; // can't happen for a valid source tree
        const d = dst.nodes[id]!;
        d.startingComments = [...s.startingComments];
        d.comments = [...s.comments];
        d.nags = [...s.nags];
        d.shapes = s.shapes.map((x) => ({ ...x }));
        d.rawCommands = [...s.rawCommands];
        if (s.clock !== undefined) d.clock = s.clock;
        if (s.emt !== undefined) d.emt = s.emt;
        if (s.eval !== undefined) d.eval = { ...s.eval };
        stats.nodesAdded++;
        pairs.push([scid, id]);
      }
    }
    stack.push(...pairs.toReversed());
  }
  return stats;
}

/** Union annotations from `s` into `d`. Returns true if anything was added. */
function combine(d: MoveNode, s: Readonly<MoveNode>): boolean {
  let changed = false;
  const addNew = (into: string[], from: readonly string[]) => {
    for (const x of from) {
      if (!into.includes(x)) {
        into.push(x);
        changed = true;
      }
    }
  };
  addNew(d.startingComments, s.startingComments);
  addNew(d.comments, s.comments);
  addNew(d.rawCommands, s.rawCommands);
  for (const nag of s.nags) {
    // keep the first game's choice within an exclusive group (e.g. ! vs ?)
    const group = nagGroup(nag);
    if (!d.nags.includes(nag) && !d.nags.some((x) => group?.includes(x))) {
      d.nags.push(nag);
      changed = true;
    }
  }
  for (const sh of s.shapes) {
    if (!d.shapes.some((x) => x.from === sh.from && x.to === sh.to)) {
      d.shapes.push({ ...sh });
      changed = true;
    }
  }
  if (d.eval === undefined && s.eval !== undefined) d.eval = { ...s.eval };
  return changed;
}

export interface MergeResult {
  /** One tree per distinct starting position, in order of first appearance. */
  trees: { doc: GameDoc; stats: MergeStats; sourceIndexes: number[] }[];
}

/** Merge several games into as few trees as possible (one per starting position). */
export function mergeGames(docs: readonly GameDoc[]): MergeResult {
  const byFen = new Map<string, MergeResult['trees'][number]>();
  docs.forEach((doc, i) => {
    const fen = doc.nodes[doc.rootId]!.fen;
    const tree = byFen.get(fen);
    if (!tree) {
      byFen.set(fen, {
        doc: structuredClone(doc),
        stats: { games: 1, nodesAdded: 0, annotationsCombined: 0 },
        sourceIndexes: [i],
      });
    } else {
      const s = mergeInto(tree.doc, doc);
      tree.stats.games++;
      tree.stats.nodesAdded += s.nodesAdded;
      tree.stats.annotationsCombined += s.annotationsCombined;
      tree.sourceIndexes.push(i);
    }
  });
  return { trees: [...byFen.values()] };
}
