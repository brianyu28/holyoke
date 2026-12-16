import { useEffect, useState } from 'react';
import { Menu, UnstyledButton } from '@mantine/core';
import { IconChevronsRight } from '@tabler/icons-react';
import { isDesktop, invoke } from '../desktop';
import { goToLive, stopLive, useLive } from '../live/live';
import { lineEnd, liveKey } from '../live/sync';
import { useFile } from '../state/file';
import { useGame } from '../state/game';
import styles from './LiveBadge.module.scss';

/** The live game on the board, if it is one, and whether the board is at its latest move. */
function useShownLive() {
  const key = useFile((s) => liveKey(s.games[s.activeIndex]?.headers));
  const live = useLive((s) => (key ? s.games[key] : undefined));
  const status = useLive((s) => s.status);
  const source = useLive((s) => s.source);
  const atLive = useGame((s) => !!live && s.currentId === lineEnd(s.doc, live.line));
  return { live, status, source, atLive };
}

/**
 * Seconds the side to move has been thinking, while the board shows the latest move of a live
 * game that's on (their clock runs down by this much); else null.
 */
export function useThinking(): number | null {
  const { live, status, atLive } = useShownLive();
  const running =
    !!live && atLive && !live.ended && status === 'live' && live.line.length >= live.clockFrom;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [running]);
  return running ? Math.max(0, (now - live.lastMoveAt) / 1000) : null;
}

const openUrl = (url: string) => {
  if (isDesktop) void invoke('plugin:shell|open', { path: url });
  else window.open(url, '_blank', 'noopener');
};

/**
 * Shown while following a game: "Live" at its latest move (with a menu to stop), or a button
 * back to it when you've gone back or into a variation.
 */
export function LiveBadge() {
  const { live, status, source, atLive } = useShownLive();
  if (!source || !live || live.ended) return null;
  if (!atLive) {
    return (
      <UnstyledButton
        className={styles.badge}
        data-behind
        aria-label="Go to the latest move"
        title="Go to the latest move"
        onClick={goToLive}
      >
        <span className={styles.dot} />
        Live
        <IconChevronsRight size={14} />
      </UnstyledButton>
    );
  }
  const label = status === 'live' ? 'Live' : status === 'waiting' ? 'Reconnecting…' : 'Connecting…';
  return (
    <Menu position="top" shadow="md" width={240}>
      <Menu.Target>
        <UnstyledButton
          className={styles.badge}
          data-status={status}
          aria-label={`${label}: options`}
        >
          <span className={styles.dot} />
          {label}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{source.name}</Menu.Label>
        <Menu.Item onClick={() => openUrl(source.url)}>Open on Lichess</Menu.Item>
        <Menu.Item onClick={stopLive}>Stop following</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
