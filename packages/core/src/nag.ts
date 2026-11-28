/** Glyphs for the common NAGs (Numeric Annotation Glyphs). */
export const NAG_GLYPHS: Readonly<Record<number, string>> = {
  1: '!',
  2: '?',
  3: '!!',
  4: '??',
  5: '!?',
  6: '?!',
  7: '□',
  10: '=',
  13: '∞',
  14: '⩲',
  15: '⩱',
  16: '±',
  17: '∓',
  18: '+−',
  19: '−+',
  22: '⨀',
  23: '⨀',
  32: '⟳',
  33: '⟳',
  36: '→',
  37: '→',
  40: '↑',
  41: '↑',
  132: '⇆',
  133: '⇆',
  140: '∆',
  146: 'N',
};

export const NAG_NAMES: Readonly<Record<number, string>> = {
  1: 'Good move',
  2: 'Mistake',
  3: 'Brilliant move',
  4: 'Blunder',
  5: 'Interesting move',
  6: 'Dubious move',
  7: 'Only move',
  10: 'Equal position',
  13: 'Unclear position',
  14: 'White is slightly better',
  15: 'Black is slightly better',
  16: 'White is better',
  17: 'Black is better',
  18: 'White is winning',
  19: 'Black is winning',
  22: 'Zugzwang',
  23: 'Zugzwang',
  32: 'Development',
  33: 'Development',
  36: 'Initiative',
  37: 'Initiative',
  40: 'Attack',
  41: 'Attack',
  132: 'Counterplay',
  133: 'Counterplay',
  140: 'With the idea',
  146: 'Novelty',
};

/** Move-quality NAGs: a move has at most one. */
export const MOVE_NAGS = [1, 2, 3, 4, 5, 6] as const;
/** Position-assessment NAGs: a move has at most one. */
export const POSITION_NAGS = [10, 13, 14, 15, 16, 17, 18, 19] as const;

/** The exclusive group a NAG belongs to, if any. */
export function nagGroup(nag: number): readonly number[] | undefined {
  if ((MOVE_NAGS as readonly number[]).includes(nag)) return MOVE_NAGS;
  if ((POSITION_NAGS as readonly number[]).includes(nag)) return POSITION_NAGS;
  return undefined;
}

export const nagGlyph = (nag: number): string => NAG_GLYPHS[nag] ?? `$${nag}`;

const nagRank = (n: number) =>
  (MOVE_NAGS as readonly number[]).includes(n)
    ? 0
    : (POSITION_NAGS as readonly number[]).includes(n)
      ? 1
      : 2;

/** Canonical display order: move quality, then position, then the rest. */
export function sortNags(nags: readonly number[]): number[] {
  return nags.toSorted((a, b) => nagRank(a) - nagRank(b) || a - b);
}
