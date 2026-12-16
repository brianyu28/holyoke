import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core';
import { IconArrowLeft, IconSearch } from '@tabler/icons-react';
import * as lichess from '../live/lichess';
import { followGame, followRound } from '../live/live';
import { formatClock } from '../state/clocks';
import { useSettings } from '../state/settings';
import styles from './FollowLive.module.scss';

/**
 * Follow a game as it's played: a tournament broadcast (current, upcoming and recent events
 * on Lichess, or a search), or a Lichess player's game.
 */
export function FollowLive({ onDone }: { onDone: () => void }) {
  const [tab, setTab] = useState<'events' | 'player'>('events');
  return (
    <Stack gap="sm">
      <SegmentedControl
        fullWidth
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        data={[
          { value: 'events', label: 'Tournaments' },
          { value: 'player', label: 'Lichess player' },
        ]}
      />
      {tab === 'events' ? <Broadcasts onDone={onDone} /> : <PlayerGame onDone={onDone} />}
    </Stack>
  );
}

/**
 * Load something for `key`, cancelling the last load. The last data stays while the next
 * loads.
 */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string) {
  const [state, setState] = useState<{ key?: string; data?: T; error?: string }>({});
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    const ctrl = new AbortController();
    latest.current(ctrl.signal).then(
      (data) => !ctrl.signal.aborted && setState({ key, data }),
      (e: unknown) =>
        !ctrl.signal.aborted &&
        setState((s) => ({ ...s, key, error: e instanceof Error ? e.message : String(e) })),
    );
    return () => ctrl.abort();
  }, [key]);
  const loading = state.key !== key;
  return { data: state.data, error: loading ? undefined : state.error, loading };
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const dayTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "in 3 hours", "tomorrow"… for times within a couple of days, else the date. */
function when(ms: number): string {
  const diff = ms - Date.now();
  const hours = diff / 3_600_000;
  if (Math.abs(hours) < 1) return relative.format(Math.round(diff / 60_000), 'minute');
  if (Math.abs(hours) < 36) return relative.format(Math.round(hours), 'hour');
  return dayTime.format(ms);
}

const dates = (t: lichess.BroadcastTour) =>
  t.dates?.length ? t.dates.map((d) => day.format(d)).join(' – ') : '';

/** What's on in a round: live, when it starts, or done. */
function roundStatus(r: lichess.BroadcastRound | undefined): { live: boolean; text: string } {
  if (!r) return { live: false, text: '' };
  if (r.ongoing) return { live: true, text: `${r.name} · live now` };
  if (r.finished) return { live: false, text: `${r.name} · finished` };
  if (r.startsAt) return { live: false, text: `${r.name} · ${when(r.startsAt)}` };
  return { live: false, text: r.startsAfterPrevious ? `${r.name} · after the last round` : r.name };
}

function LiveDot({ live }: { live: boolean }) {
  return live ? <span className={styles.liveDot} aria-label="Live" /> : null;
}

// --- Events ---------------------------------------------------------------------------------

function Broadcasts({ onDone }: { onDone: () => void }) {
  const [tourId, setTourId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  return tourId ? (
    <Event tourId={tourId} onTour={setTourId} onBack={() => setTourId(null)} onDone={onDone} />
  ) : (
    <EventList query={query} onQuery={setQuery} onPick={setTourId} />
  );
}

function EventList({
  query,
  onQuery,
  onPick,
}: {
  query: string;
  onQuery: (q: string) => void;
  onPick: (tourId: string) => void;
}) {
  const q = useDebounced(query.trim(), 300);
  const { data, error, loading } = useLoad(
    async (signal): Promise<[string, lichess.BroadcastEntry[]][]> => {
      if (q) return [['Results', await lichess.searchBroadcasts(q, signal)]];
      const top = await lichess.topBroadcasts(signal);
      const live = top.active.filter((b) => b.round?.ongoing);
      const soon = [...top.active.filter((b) => !b.round?.ongoing), ...top.upcoming];
      return [
        ['Live now', live],
        ['Coming up', soon],
        ['Recently finished', top.past],
      ];
    },
    q,
  );
  const empty = data?.every(([, list]) => list.length === 0);
  return (
    <Stack gap="xs">
      <TextInput
        data-autofocus
        aria-label="Search tournaments"
        placeholder="Search tournaments"
        leftSection={<IconSearch size={16} />}
        rightSection={loading ? <Loader size="xs" /> : null}
        value={query}
        onChange={(e) => onQuery(e.currentTarget.value)}
      />
      {error && <ErrorText>{error}</ErrorText>}
      {data && empty && <Text c="dimmed">No tournaments found.</Text>}
      <div className={styles.list} aria-label="Tournaments">
        {data?.map(
          ([title, list]) =>
            list.length > 0 && (
              <section key={title} aria-label={title}>
                {!q && <h3 className={styles.heading}>{title}</h3>}
                <ul className={styles.rows}>
                  {list.map((b) => {
                    const status = roundStatus(b.round);
                    const details = [b.tour.info?.tc, b.tour.info?.location, dates(b.tour)]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <li key={b.tour.id}>
                        <UnstyledButton className={styles.row} onClick={() => onPick(b.tour.id)}>
                          <span className={styles.main}>
                            <span className={styles.title}>
                              <LiveDot live={status.live} />
                              <span className={styles.ellipsis}>{b.tour.name}</span>
                            </span>
                            <span className={styles.details}>
                              {[status.text, details].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        </UnstyledButton>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ),
        )}
      </div>
    </Stack>
  );
}

function Event({
  tourId,
  onTour,
  onBack,
  onDone,
}: {
  tourId: string;
  onTour: (id: string) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const { data, error, loading } = useLoad((signal) => lichess.broadcast(tourId, signal), tourId);
  const [roundId, setRoundId] = useState<string | null>(null);
  const rounds = data?.rounds ?? [];
  const current =
    rounds.find((r) => r.id === roundId) ??
    rounds.find((r) => r.id === data?.defaultRoundId) ??
    rounds.find((r) => r.ongoing) ??
    rounds.at(-1);
  const sections = data?.group?.tours ?? [];

  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap">
        <ActionIcon variant="subtle" color="gray" aria-label="All tournaments" onClick={onBack}>
          <IconArrowLeft size={18} />
        </ActionIcon>
        <Text fw={600} className={styles.ellipsis} style={{ flex: 1 }}>
          {data?.group?.name ?? data?.tour.name ?? ''}
        </Text>
        {loading && <Loader size="xs" />}
      </Group>
      {error && <ErrorText>{error}</ErrorText>}
      {sections.length > 1 && (
        <SegmentedControl
          size="xs"
          value={tourId}
          onChange={(id) => {
            setRoundId(null);
            onTour(id);
          }}
          data={sections.map((t) => ({ value: t.id, label: t.live ? `${t.name} ●` : t.name }))}
        />
      )}
      {data && rounds.length === 0 && <Text c="dimmed">No rounds yet.</Text>}
      {current && (
        <>
          <Select
            aria-label="Round"
            allowDeselect={false}
            value={current.id}
            onChange={(v) => v && setRoundId(v)}
            data={rounds.map((r) => ({ value: r.id, label: roundStatus(r).text }))}
          />
          <RoundGames key={current.id} roundId={current.id} onDone={onDone} />
        </>
      )}
    </Stack>
  );
}

const playerName = (p: lichess.RoundPlayer | undefined) =>
  [p?.title, p?.name ?? '?'].filter(Boolean).join(' ');

function RoundGames({ roundId, onDone }: { roundId: string; onDone: () => void }) {
  const { data, error, loading } = useLoad((signal) => lichess.round(roundId, signal), roundId);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const open = async (gameId: string) => {
    if (!data) return;
    setOpening(gameId);
    setOpenError(null);
    try {
      if (await followRound(data, gameId)) onDone();
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(null);
    }
  };

  if (loading && !data) return <Loader size="sm" />;
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return null;
  if (data.games.length === 0) {
    const r = data.round;
    return (
      <Text c="dimmed" size="sm">
        {r.startsAt && !r.finished
          ? `This round starts ${when(r.startsAt)}. Its games show up here once they’re paired.`
          : 'This round has no games.'}
      </Text>
    );
  }
  return (
    <Stack gap="xs">
      {openError && <ErrorText>{openError}</ErrorText>}
      <ul className={`${styles.rows} ${styles.list}`} aria-label="Games">
        {data.games.map((g) => {
          const [white, black] = g.players ?? [];
          const live = g.status === '*' && !!data.round.ongoing;
          return (
            <li key={g.id}>
              <UnstyledButton
                className={styles.row}
                onClick={() => void open(g.id)}
                disabled={!!opening}
              >
                <span className={styles.main}>
                  {[white, black].map((p, i) => (
                    <span key={i} className={styles.player}>
                      <span className={styles.piece} data-color={i ? 'black' : 'white'} />
                      <span className={styles.ellipsis}>{playerName(p)}</span>
                      {p?.rating && <span className={styles.elo}>{p.rating}</span>}
                      {live && p?.clock !== undefined && (
                        <span className={styles.clock}>{formatClock(p.clock / 100)}</span>
                      )}
                    </span>
                  ))}
                </span>
                <span className={styles.status}>
                  {opening === g.id ? (
                    <Loader size="xs" />
                  ) : live ? (
                    <span className={styles.live}>
                      <LiveDot live />
                      Live
                    </span>
                  ) : (
                    g.status !== '*' && g.status
                  )}
                </span>
              </UnstyledButton>
            </li>
          );
        })}
      </ul>
    </Stack>
  );
}

// --- A player's game ------------------------------------------------------------------------

function PlayerGame({ onDone }: { onDone: () => void }) {
  const saved = useSettings((s) => s.livePlayer);
  const [draft, setDraft] = useState(saved);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ game: lichess.LichessGame; who?: string } | null>(null);

  const look = async (text: string) => {
    setLoading(true);
    setError(null);
    setFound(null);
    try {
      const id = lichess.gameIdFrom(text);
      if (id) return setFound({ game: await lichess.exportGame(id) });
      if (!/^[\w-]{2,30}$/.test(text)) {
        throw new lichess.LiveError('That doesn’t look like a username or a Lichess game link.');
      }
      const game = await lichess.currentGame(text);
      if (!game) throw new lichess.LiveError(`“${text}” hasn’t played any games on Lichess.`);
      useSettings.getState().set({ livePlayer: text });
      setFound({ game, who: text });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const follow = async () => {
    if (!found) return;
    const { game, who } = found;
    const pov =
      who && game.players.black.user?.name.toLowerCase() === who.toLowerCase() ? 'black' : 'white';
    try {
      if (await followGame(game, pov)) onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Stack gap="sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) void look(draft.trim());
        }}
      >
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <TextInput
            data-autofocus
            style={{ flex: 1 }}
            label="Lichess username or game link"
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <Button type="submit" loading={loading} disabled={!draft.trim()}>
            Find game
          </Button>
        </Group>
      </form>
      {error && <ErrorText>{error}</ErrorText>}
      {found && (
        <FoundGame
          {...found}
          onFollow={() => void follow()}
          onCheck={() => void look(draft.trim())}
        />
      )}
    </Stack>
  );
}

function FoundGame({
  game,
  who,
  onFollow,
  onCheck,
}: {
  game: lichess.LichessGame;
  who?: string;
  onFollow: () => void;
  onCheck: () => void;
}) {
  const ongoing = lichess.isOngoing(game);
  const player = (p: lichess.LichessPlayer) =>
    [p.user?.title, p.user?.name ?? (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous')]
      .filter(Boolean)
      .join(' ') + (p.rating ? ` (${p.rating})` : '');
  const tc = game.clock ? `${game.clock.initial / 60}+${game.clock.increment}` : 'correspondence';
  return (
    <div className={styles.found} aria-label="Game">
      {!ongoing && who && (
        <Text size="sm" mb={6}>
          <strong>{who}</strong> isn’t playing right now. Their last game:
        </Text>
      )}
      <Text size="sm" fw={500}>
        {player(game.players.white)} – {player(game.players.black)}
      </Text>
      <Text size="xs" c="dimmed">
        {[game.rated ? 'Rated' : 'Casual', game.speed, tc].filter(Boolean).join(' · ')}
        {' · '}
        {ongoing
          ? 'playing now'
          : `${lichess.statusOf(game)}${game.lastMoveAt ? `, ${when(game.lastMoveAt)}` : ''}`}
      </Text>
      <Group gap="xs" mt="sm" justify="flex-end">
        {!ongoing && who && (
          <Button variant="default" size="compact-sm" onClick={onCheck}>
            Check again
          </Button>
        )}
        <Button size="compact-sm" onClick={onFollow} variant={ongoing ? 'filled' : 'default'}>
          {ongoing ? 'Follow live' : 'Open game'}
        </Button>
      </Group>
    </div>
  );
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Text size="sm" c="red" role="alert">
      {children}
    </Text>
  );
}
