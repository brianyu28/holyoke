import { makeComment, parseComment } from 'chessops/pgn';
import type { MoveNode } from './types';

const KNOWN_COMMAND = /^\[%(?:cal|csl|clk|emt|eval)\s/;
const COMMAND = /\[%[^\]]*\]/g;

type Annotations = Pick<MoveNode, 'shapes' | 'clock' | 'emt' | 'eval' | 'rawCommands'>;

/** Split one PGN comment into free text and the commands embedded in it. */
export function readComment(comment: string): { text: string } & Annotations {
  const parsed = parseComment(comment);
  const rawCommands = (comment.match(COMMAND) ?? []).filter((c) => !KNOWN_COMMAND.test(c));
  let text = parsed.text;
  for (const cmd of rawCommands) text = text.replace(cmd, '');
  return {
    text: text.replace(/\s+/g, ' ').trim(),
    shapes: parsed.shapes,
    clock: parsed.clock,
    emt: parsed.emt,
    eval: parsed.evaluation,
    rawCommands,
  };
}

/** Merge a node's annotations from all of its PGN comments. Mutates `node`. */
export function applyComments(node: MoveNode, comments: readonly string[]): void {
  for (const c of comments) {
    const r = readComment(c);
    if (r.text) node.comments.push(r.text);
    node.shapes.push(...r.shapes);
    if (r.clock !== undefined) node.clock = r.clock;
    if (r.emt !== undefined) node.emt = r.emt;
    if (r.eval !== undefined) node.eval = r.eval;
    node.rawCommands.push(...r.rawCommands);
  }
}

/**
 * Build the PGN comment blocks for a node: each free-text comment is its own block, and the
 * commands (shapes, clock, eval, unknown commands) ride on the last one.
 */
export function writeComments(node: Readonly<MoveNode>): string[] {
  const texts = node.comments.length ? [...node.comments] : [''];
  const last = texts.pop() ?? '';
  const withCommands = [
    makeComment({
      text: last,
      shapes: node.shapes,
      clock: node.clock,
      emt: node.emt,
      evaluation: node.eval,
    }),
    ...node.rawCommands,
  ]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
  return [...texts, ...(withCommands ? [withCommands] : [])];
}
