import { ActionIcon, Group, Title, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconArrowBackUp, IconArrowForwardUp, IconSettings } from '@tabler/icons-react';
import { GameBoard } from './components/GameBoard';
import { MoveEntryModal } from './components/MoveEntryModal';
import { MoveMenu } from './components/MoveMenu';
import { NavBar } from './components/NavBar';
import { Panel } from './components/Panel';
import { SettingsDrawer } from './components/SettingsDrawer';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { gameStore, useGame } from './state/game';
import styles from './App.module.scss';

export function App() {
  useKeyboardShortcuts();
  const [settingsOpen, settings] = useDisclosure(false);
  const canUndo = useGame((s) => s.history.past.length > 0);
  const canRedo = useGame((s) => s.history.future.length > 0);
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <Title order={1} className={styles.wordmark}>
          Holyoke
        </Title>
        <Group gap={4}>
          <Tooltip label={`Undo (${mod}Z)`} openDelay={500}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Undo"
              disabled={!canUndo}
              onClick={() => gameStore.getState().undo()}
            >
              <IconArrowBackUp size={20} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={`Redo (${mod}⇧Z)`} openDelay={500}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Redo"
              disabled={!canRedo}
              onClick={() => gameStore.getState().redo()}
            >
              <IconArrowForwardUp size={20} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Settings" openDelay={500}>
            <ActionIcon variant="subtle" color="gray" aria-label="Settings" onClick={settings.open}>
              <IconSettings size={20} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </header>
      <main className={styles.main}>
        <section className={styles.boardArea} aria-label="Board">
          <div className={styles.boardBox}>
            <GameBoard />
          </div>
          <NavBar />
        </section>
        <section className={styles.panel} aria-label="Game panel">
          <Panel />
        </section>
      </main>
      <MoveEntryModal />
      <MoveMenu />
      <SettingsDrawer opened={settingsOpen} onClose={settings.close} />
    </div>
  );
}
