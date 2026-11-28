import { useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Chip,
  Group,
  NumberInput,
  Progress,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { flushAutosave } from '../files/autosave';
import {
  ImportError,
  LICHESS_SPEEDS,
  importGames,
  type Site,
  type Speed,
} from '../files/importOnline';
import { useFile } from '../state/file';
import { rememberAccount, useSettings } from '../state/settings';

const PERIODS = [
  { value: 'all', label: 'Any time' },
  { value: '1', label: 'Last month' },
  { value: '3', label: 'Last 3 months' },
  { value: '12', label: 'Last year' },
];

const SITE_NAMES: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

/** Download a player's games from lichess or chess.com into a new file. */
export function ImportForm({ onDone }: { onDone: () => void }) {
  const site = useSettings((s) => s.accountSite);
  const saved = useSettings((s) => s.accounts[site]);
  const [typed, setTyped] = useState<Partial<Record<Site, string>>>({});
  const username = typed[site] ?? saved;
  const setSite = (v: Site) => useSettings.getState().set({ accountSite: v });
  const setUsername = (v: string) => setTyped({ ...typed, [site]: v });
  const [max, setMax] = useState<number | string>(100);
  const [period, setPeriod] = useState('all');
  const [ratedOnly, setRatedOnly] = useState(false);
  const [speeds, setSpeeds] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const limit = Math.max(1, Math.min(Number(max) || 100, 10_000));

  const run = async () => {
    setError(null);
    setProgress(0);
    abort.current = new AbortController();
    try {
      const since =
        period === 'all' ? undefined : new Date(Date.now() - Number(period) * 30.44 * 864e5);
      const text = await importGames({
        site,
        username,
        max: limit,
        since,
        ratedOnly,
        speeds: speeds as Speed[],
        signal: abort.current.signal,
        onProgress: setProgress,
      });
      const count = text.match(/^\[Event /gm)?.length ?? 0;
      if (count === 0) throw new ImportError('No games found for that player and period.');
      rememberAccount(site, username);
      await flushAutosave();
      await useFile.getState().openText(`${site}-${username.trim()}.pgn`, text, { isNew: true });
      notifications.show({ message: `Imported ${count} ${count === 1 ? 'game' : 'games'}.` });
      onDone();
    } catch (e) {
      if (abort.current?.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  const busy = progress !== null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run();
      }}
    >
      <Stack gap="sm">
        <SegmentedControl
          fullWidth
          value={site}
          onChange={(v) => setSite(v as Site)}
          disabled={busy}
          data={[
            { value: 'lichess', label: 'Lichess' },
            { value: 'chesscom', label: 'Chess.com' },
          ]}
        />
        <TextInput
          data-autofocus
          label="Username"
          value={username}
          onChange={(e) => setUsername(e.currentTarget.value)}
          disabled={busy}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <Group grow>
          <NumberInput
            label="Most recent games"
            value={max}
            onChange={setMax}
            min={1}
            max={10_000}
            disabled={busy}
          />
          <Select
            label="Played"
            data={PERIODS}
            value={period}
            onChange={(v) => v && setPeriod(v)}
            allowDeselect={false}
            disabled={busy}
          />
        </Group>
        {site === 'lichess' && (
          <>
            <Chip.Group multiple value={speeds} onChange={setSpeeds}>
              <Group gap={6}>
                {LICHESS_SPEEDS.map((s) => (
                  <Chip key={s} value={s} size="xs" disabled={busy}>
                    {s[0]!.toUpperCase() + s.slice(1)}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
            <Checkbox
              label="Rated games only"
              checked={ratedOnly}
              onChange={(e) => setRatedOnly(e.currentTarget.checked)}
              disabled={busy}
            />
          </>
        )}
        {busy && (
          <div>
            <Progress value={(100 * (progress ?? 0)) / limit} animated />
            <Text size="xs" c="dimmed" mt={4} aria-live="polite">
              {progress
                ? `Downloaded ${progress} of up to ${limit} games…`
                : `Asking ${SITE_NAMES[site]}…`}
            </Text>
          </div>
        )}
        {error && (
          <Text size="sm" c="red" role="alert">
            {error}
          </Text>
        )}
        <Text size="xs" c="dimmed">
          Downloads from {SITE_NAMES[site]} and opens the games as a new file. Nothing else is sent.
        </Text>
        <Group justify="flex-end">
          <Button
            variant="default"
            onClick={() => {
              if (busy) abort.current?.abort();
              else onDone();
            }}
          >
            {busy ? 'Stop' : 'Cancel'}
          </Button>
          <Button type="submit" loading={busy} disabled={!username.trim()}>
            Import
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
