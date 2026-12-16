import type { Color, Piece, Role, Square } from 'chessops/types';

export type { Color, Piece, Role, Square };

/** Named brushes, matching the lichess/PGN `[%cal]` colors, plus pale ones for hints. */
export type Brush = 'green' | 'red' | 'blue' | 'yellow' | 'paleBlue' | 'paleGrey' | 'engine';

/** An arrow (from ≠ to) or circle (from = to) drawn on the board. */
export interface BoardShape {
  from: Square;
  to: Square;
  brush: Brush;
  /** 0–1, default 1. */
  opacity?: number;
  /** Line width in squares, default depends on the layer. */
  width?: number;
  /** Draw the arrow's line dashed (its head stays solid). */
  dashed?: boolean;
}

export interface BoardTheme {
  name: string;
  light: string;
  dark: string;
}

export interface MoveIntent {
  from: Square;
  to: Square;
  promotion?: Role;
}
