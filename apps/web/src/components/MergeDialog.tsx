import { useEffect, useState } from 'react';
import { Button, Checkbox, Group, Loader, Radio, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  entryFromDoc,
  mergeGames,
  openGame,
  type GameEntry,
  type MergeResult,
} from '@holyoke/core';
import { mergedDoc } from '../files/merge';
import { useFile } from '../state/file';
import { matchingGames } from '../state/gameSearch';
import { useUi } from '../state/ui';

/** Merge several games of a file into one tree per starting position. */
export function MergeForm({ onDone }: { onDone: () => void }) {
  const games = useFile((s) => s.games);
  const query = useUi((s) => s.gamesQuery);
  const matching = query.trim() ? matchingGames(games, query) : null;
  const [which, setWhich] = useState<'all' | 'matching'>(matching ? 'matching' : 'all');
  const [remove, setRemove] = useState(false);
  const indexes = which === 'matching' && matching ? matching : games.map((_, i) => i);
  const preview = useMergePreview(games, indexes);

  const merge = () => {
    if (!preview) return;
    const merged = preview.trees.map((t) => entryFromDoc(mergedDoc(t.doc, t.stats.games)));
    useFile.getState().replaceGames(remove ? indexes : [], merged);
    notifications.show({
      message:
        merged.length === 1
          ? `Merged ${indexes.length} games into one tree.`
          : `Merged ${indexes.length} games into ${merged.length} trees (one per starting position).`,
    });
    onDone();
  };

  return (
    <Stack gap="sm">
      {matching && (
        <Radio.Group value={which} onChange={(v) => setWhich(v as typeof which)}>
          <Stack gap={6}>
            <Radio
              value="matching"
              label={`The ${matching.length} games matching “${query.trim()}”`}
            />
            <Radio value="all" label={`All ${games.length} games in the file`} />
          </Stack>
        </Radio.Group>
      )}
      <MergeSummary preview={preview} count={indexes.length} />
      <Checkbox
        label="Remove the merged games from the file"
        checked={remove}
        onChange={(e) => setRemove(e.currentTarget.checked)}
      />
      <Group justify="flex-end">
        <Button variant="default" onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={!preview || indexes.length < 2} onClick={merge}>
          Merge
        </Button>
      </Group>
    </Stack>
  );
}

/** Parse and merge in the background (a big file takes a moment), for the preview. */
function useMergePreview(games: readonly GameEntry[], indexes: number[]): MergeResult | null {
  const key = indexes.join(',');
  const [result, setResult] = useState<{ key: string; value: MergeResult } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const docs = key.split(',').map((i) => openGame(games[Number(i)]!).doc!);
      setResult({ key, value: mergeGames(docs) });
    }, 30);
    return () => clearTimeout(t);
  }, [games, key]);
  return result?.key === key ? result.value : null;
}

export function MergeSummary({ preview, count }: { preview: MergeResult | null; count: number }) {
  if (!preview) {
    return (
      <Group gap="xs">
        <Loader size="xs" />
        <Text size="sm">Reading {count} games…</Text>
      </Group>
    );
  }
  const added = preview.trees.reduce((n, t) => n + t.stats.nodesAdded, 0);
  const combined = preview.trees.reduce((n, t) => n + t.stats.annotationsCombined, 0);
  return (
    <Text size="sm">
      {count} games become{' '}
      {preview.trees.length === 1
        ? 'one tree'
        : `${preview.trees.length} trees (one per starting position)`}
      : {added} moves added to the first game’s, and annotations combined on {combined}{' '}
      {combined === 1 ? 'move' : 'moves'}. The first game’s moves stay the main line.
    </Text>
  );
}
