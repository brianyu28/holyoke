import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconPencil,
  IconRefresh,
  IconSearch,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { loadPgnFile, type GameEntry } from '@holyoke/core';
import { openUnsaved } from '../files/actions';
import { importGames, type Site } from '../files/importOnline';
import { gameStore } from '../state/game';
import { rememberAccount, useSettings } from '../state/settings';
import {
  NO_FILTER,
  SPEED_LABELS,
  gameEnd,
  isFiltered,
  matches,
  outcomeFor,
  playsWhite,
  type RecentFilter,
} from '../files/recentFilter';
import styles from './RecentGames.module.scss';

/** How many recent games to download: first a few, then more if asked. */
const COUNTS = [10, 50, 200, 1000];
const SITE_NAMES: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

/**
 * Your games on lichess or chess.com (your username is remembered), newest first, with
 * filters: pick one to open it, ready to analyze, or open all those shown as one file.
 */
export function RecentGames({ onDone }: { onDone: () => void }) {
  const site = useSettings((s) => s.accountSite);
  return <SiteGames key={site} site={site} onDone={onDone} />;
}

function SiteGames({ site, onDone }: { site: Site; onDone: () => void }) {
  const saved = useSettings((s) => s.accounts[site]);
  const [editing, setEditing] = useState(!saved);
  const [draft, setDraft] = useState(saved);
  const [games, setGames] = useState<{ text: string; entries: GameEntry[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<RecentFilter>(NO_FILTER);
  const [showFilters, setShowFilters] = useState(false);
  const [count, setCount] = useState(COUNTS[0]!);
  const [progress, setProgress] = useState(0);
  const abort = useRef<AbortController | null>(null);

  /** Download the last `max` games (keeping the ones shown meanwhile, if it's more of them). */
  const load = useCallback(
    async (username: string, max = COUNTS[0]!, keep = false) => {
      abort.current?.abort();
      const ctrl = (abort.current = new AbortController());
      setLoading(true);
      setError(null);
      setProgress(0);
      setCount(max);
      if (!keep) setGames(null);
      try {
        const text = await importGames({
          site,
          username,
          max,
          signal: ctrl.signal,
          onProgress: setProgress,
        });
        if (ctrl.signal.aborted) return;
        rememberAccount(site, username);
        setEditing(false);
        setGames({ text, entries: loadPgnFile(text).games });
      } catch (e) {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    },
    [site],
  );

  // show the saved account's games right away
  const initial = useRef(saved);
  useEffect(() => {
    if (initial.current) void load(initial.current);
    return () => abort.current?.abort();
  }, [load]);

  const shown = useMemo(
    () =>
      (games?.entries ?? [])
        .map((g, i) => ({ g, i, end: gameEnd(g.headers)?.getTime() ?? 0 }))
        .filter(({ g }) => matches(g, filter, saved))
        .toSorted((a, b) => b.end - a.end),
    [games, filter, saved],
  );
  const more = !!games && games.entries.length >= count && count < COUNTS.at(-1)!;

  // All those shown, as one file (e.g. to go through a month's games, or build a database).
  const openAll = async () => {
    const text = shown.map(({ g }) => g.raw!.trim()).join('\n\n') + '\n';
    if (!(await openUnsaved(`${site}-${saved}.pgn`, text))) return;
    notifications.show({ message: `Opened ${shown.length} games as one file.` });
    onDone();
  };

  // Opens just that game, as a file of its own.
  const open = async (index: number) => {
    const entry = games?.entries[index];
    if (!entry?.raw) return;
    if (!(await openUnsaved(gameFileName(entry.headers), entry.raw + '\n'))) return;
    onDone();
    const black = entry.headers.Black?.toLowerCase() === saved.toLowerCase();
    gameStore.setState({ orientation: black ? 'black' : 'white' });
  };

  return (
    <Stack gap="sm">
      <SegmentedControl
        fullWidth
        value={site}
        onChange={(v) => useSettings.getState().set({ accountSite: v as Site })}
        data={[
          { value: 'lichess', label: 'Lichess' },
          { value: 'chesscom', label: 'Chess.com' },
        ]}
      />
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) void load(draft.trim());
          }}
        >
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              data-autofocus
              style={{ flex: 1 }}
              label={`Your ${SITE_NAMES[site]} username`}
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <Button type="submit" loading={loading} disabled={!draft.trim()}>
              Show games
            </Button>
          </Group>
        </form>
      ) : (
        <Group gap={4} wrap="nowrap">
          <Text size="sm" style={{ flex: 1 }}>
            Recent games of <strong>{saved}</strong> on {SITE_NAMES[site]}
          </Text>
          <Tooltip label="Change username" openDelay={300}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Change username"
              onClick={() => setEditing(true)}
            >
              <IconPencil size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Refresh" openDelay={300}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Refresh"
              onClick={() => void load(saved, count)}
              loading={loading}
            >
              <IconRefresh size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      )}
      {error && (
        <Text size="sm" c="red" role="alert">
          {error}
        </Text>
      )}
      {loading && !editing && (
        <Group gap="xs">
          <Loader size="xs" />
          <Text size="sm" c="dimmed" aria-live="polite">
            {progress ? `Downloaded ${progress} games…` : `Asking ${SITE_NAMES[site]}…`}
          </Text>
        </Group>
      )}
      {games && games.entries.length === 0 && <Text c="dimmed">No games yet.</Text>}
      {games && games.entries.length > 0 && (
        <>
          <Filters
            filter={filter}
            onChange={setFilter}
            expanded={showFilters}
            onToggle={() => setShowFilters(!showFilters)}
          />
          <GameList
            shown={shown}
            total={games.entries.length}
            me={saved}
            filter={filter}
            onOpen={open}
          />
          <Group gap="xs" justify="space-between" wrap="nowrap">
            {more ? (
              <Button
                size="compact-sm"
                variant="subtle"
                color="gray"
                disabled={loading}
                onClick={() => void load(saved, COUNTS[COUNTS.indexOf(count) + 1], true)}
              >
                Show more games
              </Button>
            ) : (
              <span />
            )}
            {shown.length > 1 && (
              <Button size="compact-sm" variant="default" onClick={() => void openAll()}>
                Open all {shown.length} as one file
              </Button>
            )}
          </Group>
        </>
      )}
    </Stack>
  );
}

/** The games that pass the filter, the latest to end first. */
function GameList({
  shown,
  total,
  me,
  filter,
  onOpen,
}: {
  shown: readonly { g: GameEntry; i: number }[];
  total: number;
  me: string;
  filter: RecentFilter;
  onOpen: (index: number) => void;
}) {
  if (!shown.length) return <Text c="dimmed">No games match.</Text>;
  return (
    <>
      {isFiltered(filter) && (
        <Text size="xs" c="dimmed">
          {shown.length} of the last {total} games
        </Text>
      )}
      <ul className={styles.list} aria-label="Recent games">
        {shown.map(({ g, i }) => (
          <li key={i}>
            <GameRow entry={g} me={me} onOpen={() => onOpen(i)} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** A search box, and the rest of the filters behind a button (so it stays out of the way). */
function Filters({
  filter,
  onChange,
  expanded,
  onToggle,
}: {
  filter: RecentFilter;
  onChange: (f: RecentFilter) => void;
  expanded: boolean;
  onToggle: () => void;
}) {
  const set = (patch: Partial<RecentFilter>) => onChange({ ...filter, ...patch });
  const more =
    filter.speed !== 'any' ||
    filter.color !== 'any' ||
    filter.outcome !== 'any' ||
    filter.days !== 'any';
  const select = (
    label: string,
    value: string,
    data: { value: string; label: string }[],
    onPick: (v: string) => void,
  ) => (
    <Select
      size="xs"
      aria-label={label}
      value={value}
      data={data}
      allowDeselect={false}
      comboboxProps={{ withinPortal: false, width: 'max-content', position: 'bottom-start' }}
      classNames={{ option: styles.filterOption }}
      onChange={(v) => v && onPick(v)}
    />
  );
  return (
    <Stack gap={6}>
      <Group gap={4} wrap="nowrap">
        <TextInput
          size="xs"
          style={{ flex: 1 }}
          leftSection={<IconSearch size={14} />}
          placeholder="Opponent or opening"
          aria-label="Filter by opponent or opening"
          value={filter.text}
          onChange={(e) => set({ text: e.currentTarget.value })}
        />
        <Tooltip label="More filters" openDelay={300}>
          <ActionIcon
            variant={more ? 'light' : 'subtle'}
            color="gray"
            aria-label="More filters"
            aria-expanded={expanded}
            onClick={onToggle}
          >
            <IconAdjustmentsHorizontal size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      {expanded && (
        <SimpleGrid cols={{ base: 2, xs: 4 }} spacing={4} verticalSpacing={4}>
          {select(
            'Game type',
            filter.speed,
            [
              { value: 'any', label: 'Any speed' },
              ...Object.entries(SPEED_LABELS).map(([value, label]) => ({ value, label })),
            ],
            (v) => set({ speed: v as RecentFilter['speed'] }),
          )}
          {select(
            'Color',
            filter.color,
            [
              { value: 'any', label: 'Either color' },
              { value: 'white', label: 'As white' },
              { value: 'black', label: 'As black' },
            ],
            (v) => set({ color: v as RecentFilter['color'] }),
          )}
          {select(
            'Result',
            filter.outcome,
            [
              { value: 'any', label: 'Any result' },
              { value: 'win', label: 'Wins' },
              { value: 'loss', label: 'Losses' },
              { value: 'draw', label: 'Draws' },
            ],
            (v) => set({ outcome: v as RecentFilter['outcome'] }),
          )}
          {select(
            'Ended',
            String(filter.days),
            [
              { value: 'any', label: 'Any time' },
              { value: '1', label: 'Last day' },
              { value: '7', label: 'Last week' },
              { value: '30', label: 'Last month' },
              { value: '91', label: 'Last 3 months' },
              { value: '365', label: 'Last year' },
            ],
            (v) => set({ days: v === 'any' ? 'any' : Number(v) }),
          )}
        </SimpleGrid>
      )}
    </Stack>
  );
}

function GameRow({ entry, me, onOpen }: { entry: GameEntry; me: string; onOpen: () => void }) {
  const h = entry.headers;
  const white = playsWhite(h, me);
  const opp = white ? h.Black : h.White;
  const oppElo = white ? h.BlackElo : h.WhiteElo;
  const outcome = outcomeFor(h, me);
  const details = [timeControl(h.TimeControl), when(h), opening(h)].filter(Boolean).join(' · ');
  return (
    <UnstyledButton className={styles.row} onClick={onOpen}>
      <span className={styles.outcome} data-outcome={outcome} aria-label={outcome}>
        {outcome === 'win' ? 'W' : outcome === 'loss' ? 'L' : outcome === 'draw' ? '½' : '…'}
      </span>
      <span className={styles.main}>
        <span className={styles.title}>
          <span className={styles.piece} data-color={white ? 'white' : 'black'} />
          vs {opp ?? '?'}
          {oppElo && oppElo !== '?' ? <span className={styles.elo}> ({oppElo})</span> : null}
        </span>
        {details && <span className={styles.details}>{details}</span>}
      </span>
    </UnstyledButton>
  );
}

/** "180+2" → "3+2", "1/259200" → "Daily". */
function timeControl(tc: string | undefined): string {
  if (!tc || tc === '-' || tc === '?') return '';
  if (tc.includes('/')) return 'Daily';
  const [base, inc] = tc.split('+');
  const min = Number(base) / 60;
  return `${Number.isInteger(min) ? min : min.toFixed(1)}+${inc ?? 0}`;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** "2 hours ago": when the game ended (where the site says; else when it started). */
function when(h: Record<string, string>): string {
  const d = gameEnd(h);
  if (!d) return '';
  const minutes = (d.getTime() - Date.now()) / 60_000;
  if (minutes > -60) return relative.format(Math.round(minutes), 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  if (minutes > -60 * 24 * 30) return relative.format(Math.round(minutes / 1440), 'day');
  return d.toLocaleDateString();
}

/** Lichess's Opening header, or the name in chess.com's ECOUrl. */
function opening(h: Record<string, string>): string {
  if (h.Opening && h.Opening !== '?') return h.Opening;
  const slug = h.ECOUrl?.split('/openings/')[1];
  return slug
    ? decodeURIComponent(slug)
        .replaceAll('-', ' ')
        .replace(/\s+\d.*$/, '')
    : '';
}

/** "Alice vs Bob 2024-05-01.pgn", for a downloaded game. */
function gameFileName(h: Record<string, string>): string {
  const date = (h.UTCDate ?? h.Date ?? '').replaceAll('.', '-').replace(/\?/g, '');
  const name = [`${h.White ?? 'White'} vs ${h.Black ?? 'Black'}`, date].filter(Boolean).join(' ');
  return `${name.replace(/[\\/:*?"<>|]/g, '')}.pgn`;
}
