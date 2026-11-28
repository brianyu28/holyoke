import { notifications } from '@mantine/notifications';
import { loadPgnFile, mergeGames, openGame, writeGame, type GameDoc } from '@holyoke/core';
import { useFile } from '../state/file';
import { flushAutosave } from './autosave';
import { backend } from './backends';

/** A merged tree's headers: what it is, plus its start position's. */
export function mergedDoc(doc: GameDoc, games: number): GameDoc {
  const keep = new Set(['SetUp', 'FEN', 'Variant']);
  const headers: [string, string][] = [
    ['Event', `Merged from ${games} ${games === 1 ? 'game' : 'games'}`],
    ['Site', '?'],
    ['Date', '????.??.??'],
    ['Round', '?'],
    ['White', '?'],
    ['Black', '?'],
    ['Result', '*'],
    ...doc.headers.filter(([k]) => keep.has(k)),
  ];
  return { ...doc, headers };
}

/** Pick PGN files and merge all their games into one tree (per start position), as a new file. */
export async function mergeFiles() {
  try {
    const files = await backend.open();
    if (files.length === 0) return;
    const docs = files.flatMap((f) => loadPgnFile(f.text).games.map((g) => openGame(g).doc!));
    if (docs.length === 0) throw new Error('Those files have no games.');
    const { trees } = mergeGames(docs);
    const text = trees
      .map((t) => writeGame(mergedDoc(t.doc, t.stats.games)).trimEnd())
      .join('\n\n');
    await flushAutosave();
    await useFile.getState().openText('Merged.pgn', `${text}\n`, { isNew: true });
    notifications.show({
      message: `Merged ${docs.length} games from ${files.length} ${files.length === 1 ? 'file' : 'files'} into ${
        trees.length === 1 ? 'one tree' : `${trees.length} trees (one per starting position)`
      }.`,
    });
  } catch (e) {
    notifications.show({
      color: 'red',
      title: 'Couldn’t merge the files',
      message: e instanceof Error ? e.message : String(e),
    });
  }
}
