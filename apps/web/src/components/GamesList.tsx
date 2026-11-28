import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Group, Select, TextInput, UnstyledButton } from '@mantine/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  IconArrowDown,
  IconArrowMerge,
  IconChessKnight,
  IconArrowUp,
  IconCopy,
  IconPlus,
  IconSearch,
  IconTrash,
} from '@tabler/icons-react';
import { gameTitle, type GameEntry } from '@holyoke/core';
import { useFile } from '../state/file';
import { matchingGames } from '../state/gameSearch';
import { useUi } from '../state/ui';
import { useSettings } from '../state/settings';
import { ToolButton } from './ToolButton';
import styles from './GamesList.module.scss';

type SortKey = 'file' | 'date' | 'white' | 'black' | 'event';

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'file', label: 'File order' },
  { value: 'date', label: 'Date' },
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
  { value: 'event', label: 'Event' },
];

const SORT_HEADER: Record<Exclude<SortKey, 'file'>, string> = {
  date: 'Date',
  white: 'White',
  black: 'Black',
  event: 'Event',
};

const ROW_HEIGHT = { comfortable: 46, compact: 36 };

const shown = (v: string | undefined) => (v && v !== '?' && !v.startsWith('????') ? v : '');

/** The games in the file: search, sort, and add/duplicate/delete/reorder. */
export function GamesList() {
  const games = useFile((s) => s.games);
  const active = useFile((s) => s.activeIndex);
  const query = useUi((s) => s.gamesQuery);
  const setQuery = useUi((s) => s.setGamesQuery);
  const [sort, setSort] = useState<SortKey>('file');
  const deferredQuery = useDeferredValue(query);
  const rowHeight = ROW_HEIGHT[useSettings((s) => s.density)];

  const rows = useMemo(() => {
    const order = matchingGames(games, deferredQuery);
    if (sort !== 'file') {
      const key = SORT_HEADER[sort];
      const val = (i: number) => shown(games[i]!.headers[key]);
      // games without a value go last; dates sort newest first
      order.sort((a, b) => {
        const va = val(a);
        const vb = val(b);
        if (!va || !vb) return va ? -1 : vb ? 1 : a - b;
        return sort === 'date' ? vb.localeCompare(va) : va.localeCompare(vb) || a - b;
      });
    }
    return order;
  }, [games, deferredQuery, sort]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // (We don't use the React Compiler, so its warning about this hook doesn't apply.)
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  });

  useEffect(() => virtualizer.measure(), [rowHeight, virtualizer]);

  // keep the current game in view (e.g. after adding or moving one)
  const activeRow = rows.indexOf(active);
  useEffect(() => {
    if (activeRow >= 0) virtualizer.scrollToIndex(activeRow, { align: 'auto' });
  }, [activeRow, virtualizer]);

  const file = useFile.getState;
  const filtered = sort !== 'file' || deferredQuery.trim() !== '';

  return (
    <div className={styles.root}>
      <TextInput
        className={styles.search}
        size="xs"
        leftSection={<IconSearch size={14} />}
        placeholder={`Search ${games.length} ${games.length === 1 ? 'game' : 'games'}`}
        aria-label="Search games"
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
      />
      <Group gap={2} className={styles.actions} wrap="nowrap">
        <ToolButton label="New game" onClick={() => file().addGame()}>
          <IconPlus size={16} />
        </ToolButton>
        <ToolButton label="Duplicate game" onClick={() => file().duplicateGame(active)}>
          <IconCopy size={16} />
        </ToolButton>
        <ToolButton
          label="Move game up"
          disabled={filtered || active === 0}
          onClick={() => file().moveGame(active, -1)}
        >
          <IconArrowUp size={16} />
        </ToolButton>
        <ToolButton
          label="Move game down"
          disabled={filtered || active === games.length - 1}
          onClick={() => file().moveGame(active, 1)}
        >
          <IconArrowDown size={16} />
        </ToolButton>
        <ToolButton label="Delete game" onClick={() => deleteGame(active)}>
          <IconTrash size={16} />
        </ToolButton>
        <ToolButton
          label="Merge games into one tree…"
          disabled={games.length < 2}
          onClick={() => useUi.getState().setDialog('merge')}
        >
          <IconArrowMerge size={16} />
        </ToolButton>
        <ToolButton
          label="New game from a position…"
          onClick={() => useUi.getState().setDialog('setup')}
        >
          <IconChessKnight size={16} />
        </ToolButton>
        <Select
          size="xs"
          className={styles.sort}
          aria-label="Sort games"
          data={SORTS}
          value={sort}
          allowDeselect={false}
          onChange={(v) => v && setSort(v as SortKey)}
        />
      </Group>
      <div ref={scrollRef} className={styles.scroll}>
        <div
          role="listbox"
          aria-label="Games"
          className={styles.list}
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualizer.getVirtualItems().map((v) => {
            const index = rows[v.index]!;
            return (
              <GameRow
                key={v.key}
                entry={games[index]!}
                index={index}
                current={index === active}
                top={v.start}
                height={rowHeight}
              />
            );
          })}
        </div>
        {rows.length === 0 && <p className={styles.empty}>No games match.</p>}
      </div>
    </div>
  );
}

function deleteGame(index: number) {
  const f = useFile.getState();
  const entry = f.games[index]!;
  const name = gameTitle(entry.headers, index);
  if (f.games.length > 1 && !confirm(`Delete “${name}”? You can undo this only by not saving.`)) {
    return;
  }
  f.deleteGame(index);
}

function GameRow({
  entry,
  index,
  current,
  top,
  height,
}: {
  entry: GameEntry;
  index: number;
  current: boolean;
  top: number;
  height: number;
}) {
  const h = entry.headers;
  const result = shown(h.Result) && h.Result !== '*' ? h.Result : '';
  const details = [shown(h.Event), shown(h.Date), shown(h.ECO)].filter(Boolean).join(' · ');
  return (
    <UnstyledButton
      role="option"
      aria-selected={current}
      className={styles.row}
      data-active={current || undefined}
      style={{ transform: `translateY(${top}px)`, height }}
      onClick={() => useFile.getState().selectGame(index)}
    >
      <span className={styles.number}>{index + 1}</span>
      <span className={styles.main}>
        <span className={styles.title}>
          {gameTitle(h, index)}
          {entry.dirty && <span className={styles.dot} aria-label="Edited" />}
        </span>
        {details && <span className={styles.details}>{details}</span>}
      </span>
      {result && <span className={styles.result}>{result.replace('1/2-1/2', '½–½')}</span>}
    </UnstyledButton>
  );
}
