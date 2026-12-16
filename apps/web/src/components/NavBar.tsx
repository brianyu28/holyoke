import type { ReactNode } from 'react';
import { ActionIcon, Group, Tooltip } from '@mantine/core';
import {
  IconArrowsDownUp,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
} from '@tabler/icons-react';
import { moveNumber } from '@holyoke/core';
import { gameStore, useGame } from '../state/game';
import { LiveBadge } from './LiveBadge';
import styles from './NavBar.module.scss';

/** Move navigation buttons under the board (the touch-friendly twin of the arrow keys). */
export function NavBar() {
  const atStart = useGame((s) => s.currentId === s.doc.rootId);
  const atEnd = useGame((s) => s.doc.nodes[s.currentId]!.children.length === 0);
  const node = useGame((s) => s.doc.nodes[s.currentId]!);
  const g = gameStore.getState;
  const button = (label: string, icon: ReactNode, onClick: () => void, disabled = false) => (
    <Tooltip label={label} openDelay={500}>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="xl"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  );
  return (
    <Group className={styles.nav} gap="xs" justify="center" wrap="nowrap">
      {button('Flip board (F)', <IconArrowsDownUp size={20} />, () => g().flip())}
      {button('Start (Home)', <IconChevronsLeft size={22} />, () => g().toStart(), atStart)}
      {button('Back (←)', <IconChevronLeft size={22} />, () => g().back(), atStart)}
      <span className={styles.current} aria-label="Current move" aria-live="polite">
        {node.parentId === null ? 'Start' : `${moveNumber(node)} ${node.san}`}
      </span>
      {button('Forward (→)', <IconChevronRight size={22} />, () => g().forward(), atEnd)}
      {button('End (End)', <IconChevronsRight size={22} />, () => g().toEnd(), atEnd)}
      <LiveBadge />
    </Group>
  );
}
