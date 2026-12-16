import type { BoardTheme, Brush } from './types';

export const BOARD_THEMES: readonly BoardTheme[] = [
  { name: 'brown', light: '#f0d9b5', dark: '#b58863' },
  { name: 'blue', light: '#dee3e6', dark: '#8ca2ad' },
  { name: 'green', light: '#ffffdd', dark: '#86a666' },
  { name: 'gray', light: '#e3e3e3', dark: '#a6a6a6' },
  { name: 'purple', light: '#d9d2e3', dark: '#9b88b3' },
];

export const DEFAULT_BOARD_THEME = BOARD_THEMES[0]!;

export const boardTheme = (name: string): BoardTheme =>
  BOARD_THEMES.find((t) => t.name === name) ?? DEFAULT_BOARD_THEME;

export const BRUSH_COLORS: Readonly<Record<Brush, string>> = {
  green: '#15781b',
  red: '#882020',
  blue: '#003088',
  yellow: '#e68f00',
  paleBlue: '#003088',
  paleGrey: '#4a4a4a',
  // The engine's suggestions: bright and unlike any annotation color, so they don't read as the
  // game's own moves (which are blue). Drawn dashed, too (see Shapes).
  engine: '#d02fc4',
};

/** Highlight colors laid over squares (theme-independent, like lichess). */
export const HIGHLIGHT = {
  lastMove: 'rgba(155, 199, 0, 0.41)',
  selected: 'rgba(20, 85, 30, 0.5)',
  dest: 'rgba(20, 85, 30, 0.5)',
  hover: 'rgba(20, 85, 30, 0.3)',
} as const;
