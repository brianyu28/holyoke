import type { GameEntry } from '@holyoke/core';

const SEARCHED = [
  'White',
  'Black',
  'Event',
  'Site',
  'Date',
  'Round',
  'ECO',
  'Opening',
  'Annotator',
];

/** Indexes of the games whose headers contain every word of the query. */
export function matchingGames(games: readonly GameEntry[], query: string): number[] {
  const all = games.map((_, i) => i);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  return all.filter((i) => {
    const h = SEARCHED.map((k) => games[i]!.headers[k] ?? '')
      .join(' ')
      .toLowerCase();
    return words.every((w) => h.includes(w));
  });
}
