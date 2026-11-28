import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconPencil, IconRefresh } from '@tabler/icons-react';
import { loadPgnFile, mainline, type GameEntry } from '@holyoke/core';
import { flushAutosave } from '../files/autosave';
import { importGames, type Site } from '../files/importOnline';
import { useFile } from '../state/file';
import { gameStore } from '../state/game';
import { analyzeLine, showReview } from '../state/reviewRunner';
import { rememberAccount, useSettings } from '../state/settings';
import styles from './RecentGames.module.scss';

const RECENT = 20;
const SITE_NAMES: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

/**
 * The quickest way to review a game you just played: your recent games on lichess or
 * chess.com (your username is remembered); pick one and it opens with the review running.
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
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(
    async (username: string) => {
      abort.current?.abort();
      const ctrl = (abort.current = new AbortController());
      setLoading(true);
      setError(null);
      setGames(null);
      try {
        const text = await importGames({ site, username, max: RECENT, signal: ctrl.signal });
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

  const open = async (index: number) => {
    if (!games) return;
    await flushAutosave();
    await useFile.getState().openText(`${site}-${saved}-recent.pgn`, games.text, {
      isNew: true,
      activeIndex: index,
    });
    onDone();
    const g = gameStore.getState();
    const entry = games.entries[index]!;
    const black = entry.headers.Black?.toLowerCase() === saved.toLowerCase();
    gameStore.setState({ orientation: black ? 'black' : 'white' });
    showReview();
    void analyzeLine(g.doc, mainline(gameStore.getState().doc));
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
              onClick={() => void load(saved)}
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
          <Text size="sm" c="dimmed">
            Asking {SITE_NAMES[site]}…
          </Text>
        </Group>
      )}
      {games && games.entries.length === 0 && <Text c="dimmed">No games yet.</Text>}
      {games && games.entries.length > 0 && (
        <ul className={styles.list} aria-label="Recent games">
          {games.entries.map((g, i) => (
            <li key={i}>
              <GameRow entry={g} me={saved} onOpen={() => void open(i)} />
            </li>
          ))}
        </ul>
      )}
    </Stack>
  );
}

function GameRow({ entry, me, onOpen }: { entry: GameEntry; me: string; onOpen: () => void }) {
  const h = entry.headers;
  const white = h.White?.toLowerCase() === me.toLowerCase();
  const opp = white ? h.Black : h.White;
  const oppElo = white ? h.BlackElo : h.WhiteElo;
  const result = h.Result;
  const outcome =
    result === '1/2-1/2'
      ? 'draw'
      : (result === '1-0') === white && result !== '*'
        ? 'win'
        : result === '*'
          ? 'ongoing'
          : 'loss';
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

/** "2 hours ago", from UTCDate/UTCTime (both sites send them) or Date. */
function when(h: Record<string, string>): string {
  const date = (h.UTCDate ?? h.Date ?? '').replaceAll('.', '-');
  const d = new Date(`${date}T${h.UTCTime ?? '12:00:00'}Z`);
  if (Number.isNaN(d.getTime())) return '';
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
