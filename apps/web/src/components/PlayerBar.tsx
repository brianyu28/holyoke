import { getHeader } from '@holyoke/core';
import { clocksAt, formatClock, hasClocks } from '../state/clocks';
import { useGame } from '../state/game';
import { useThinking } from './LiveBadge';
import styles from './PlayerBar.module.scss';

const known = (v: string | undefined) => (v && v.trim() && v.trim() !== '?' ? v.trim() : '');

/** The players' names from the game's headers; `any` if there's a name or clock to show. */
export function usePlayers() {
  const doc = useGame((s) => s.doc);
  const player = (color: 'White' | 'Black') => ({
    name: known(getHeader(doc, color)),
    elo: known(getHeader(doc, `${color}Elo`)),
  });
  const white = player('White');
  const black = player('Black');
  return { white, black, any: !!(white.name || black.name) || hasClocks(doc) };
}

/**
 * A player's name (and rating) above or below the board, the side they play from, with their
 * clock at the current move when the game recorded it.
 */
export function PlayerBar({ edge }: { edge: 'top' | 'bottom' }) {
  const players = usePlayers();
  const orientation = useGame((s) => s.orientation);
  const doc = useGame((s) => s.doc);
  const node = useGame((s) => s.doc.nodes[s.currentId]!);
  const color = (edge === 'bottom') === (orientation === 'white') ? 'white' : 'black';
  const { name, elo } = players[color];
  const toMove = (node.ply % 2 === 0) === (color === 'white');
  // a live game's clock runs for the side to move
  const thinking = useThinking();
  const recorded = clocksAt(doc, node.id)[color];
  const clock =
    recorded !== undefined && toMove && thinking !== null ? recorded - thinking : recorded;
  const label = color === 'white' ? 'White' : 'Black';
  return (
    <div className={styles.bar} data-edge={edge} aria-label={`${label} player`}>
      {name && (
        <>
          <span className={styles.piece} data-color={color} />
          <span className={styles.name} title={name}>
            {name}
          </span>
          {elo && <span className={styles.elo}>{elo}</span>}
        </>
      )}
      {clock !== undefined && (
        <span
          className={styles.clock}
          data-to-move={toMove || undefined}
          data-running={(toMove && thinking !== null) || undefined}
          aria-label={`${label}’s clock`}
        >
          {formatClock(clock)}
        </span>
      )}
    </div>
  );
}
