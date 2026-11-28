import type { CommentShape, Evaluation } from 'chessops/pgn';

export type NodeId = string;

/** An arrow (from ≠ to) or a circle (from = to), as stored in `[%cal]` / `[%csl]`. */
export type Shape = CommentShape;
export type ShapeColor = Shape['color'];
export type { Evaluation };

/**
 * One position in the game tree. The root node is the starting position and has no move.
 * `children[0]` is the main continuation; the order of `children` is the PGN order.
 */
export interface MoveNode {
  id: NodeId;
  parentId: NodeId | null;
  children: NodeId[];
  /** SAN of the move leading here ('' for the root). */
  san: string;
  /** UCI of the move leading here, in chessops' king-takes-rook castling form ('' for the root). */
  uci: string;
  /** FEN of the position after the move. */
  fen: string;
  /** Halfmove count of this position since the game's notional start (0 = white to play move 1). */
  ply: number;
  /** Comments written before the move, e.g. `( { Instead: } 3. Bb5 )`. */
  startingComments: string[];
  /** Free-text comments after the move. Each is a separate `{ }` block. */
  comments: string[];
  nags: number[];
  shapes: Shape[];
  /** `[%clk]` in seconds. */
  clock?: number;
  /** `[%emt]` in seconds. */
  emt?: number;
  /** `[%eval]`. */
  eval?: Evaluation;
  /** `[%cmd …]` comment commands we don't model, kept verbatim so they survive a round trip. */
  rawCommands: string[];
}

export interface GameDoc {
  /** Tag pairs in file order. */
  headers: [string, string][];
  rootId: NodeId;
  /**
   * All positions. The root's `comments`, `shapes` and `rawCommands` are the game comment (the
   * comment before the first move); its `startingComments` and `nags` are unused.
   */
  nodes: Record<NodeId, MoveNode>;
  /** Next value for node id allocation (kept in the doc so undo/redo reproduces ids). */
  nextId: number;
}

export interface ParseResult {
  doc: GameDoc;
  /** Problems found while reading, e.g. an illegal move (the branch is cut off there). */
  errors: string[];
}
