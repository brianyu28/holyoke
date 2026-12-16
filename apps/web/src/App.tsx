import { useEffect } from 'react';
import { ActionIcon, Group, LoadingOverlay, Tooltip } from '@mantine/core';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCommand,
  IconSettings,
} from '@tabler/icons-react';
import { spotlight } from '@mantine/spotlight';
import { BoardResizer } from './components/BoardResizer';
import { CommandPalette } from './components/CommandPalette';
import { EvalBar } from './components/EvalBar';
import { FileDialogs } from './components/FileDialogs';
import { FileMenu } from './components/FileMenu';
import { GameBoard } from './components/GameBoard';
import { MoveEntryModal } from './components/MoveEntryModal';
import { MoveMenu } from './components/MoveMenu';
import { NavBar } from './components/NavBar';
import { Panel } from './components/Panel';
import { PlayerBar, usePlayers } from './components/PlayerBar';
import { SettingsDrawer } from './components/SettingsDrawer';
import { UpdatePrompt } from './components/UpdatePrompt';
import { Welcome, useBlankStart } from './components/Welcome';
import { useFileDrop } from './hooks/useFileDrop';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useFile } from './state/file';
import { useSettings } from './state/settings';
import { useUi } from './state/ui';
import { gameStore, useGame } from './state/game';
import { mod } from './platform';
import { isDesktop } from './desktop';
import styles from './App.module.scss';

export function App() {
  useKeyboardShortcuts();
  const dragging = useFileDrop();
  const busy = useFile((s) => s.busy);
  const density = useSettings((s) => s.density);
  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);
  const settingsOpen = useUi((s) => s.settingsOpen);
  const setSettingsOpen = useUi((s) => s.setSettingsOpen);
  const canUndo = useGame((s) => s.history.past.length > 0);
  const canRedo = useGame((s) => s.history.future.length > 0);
  const players = usePlayers();
  const blank = useBlankStart();

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <FileMenu />
        <Group gap={4} wrap="nowrap">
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
          <Tooltip label={`Commands (${mod}K)`} openDelay={500}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Commands"
              onClick={spotlight.open}
            >
              <IconCommand size={20} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Settings" openDelay={500}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Settings"
              onClick={() => setSettingsOpen(true)}
            >
              <IconSettings size={20} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </header>
      <main className={styles.main}>
        <section
          className={styles.boardArea}
          aria-label="Board"
          data-players={players.any || undefined}
        >
          {players.any && <PlayerBar edge="top" />}
          <div className={styles.boardBox} data-board-box>
            <GameBoard />
            <EvalBar />
          </div>
          {players.any && <PlayerBar edge="bottom" />}
          <NavBar />
          <BoardResizer />
        </section>
        <section className={styles.panel} aria-label="Game panel">
          {blank ? <Welcome /> : <Panel />}
        </section>
      </main>
      <LoadingOverlay visible={!!busy} loaderProps={{ children: busy }} />
      {dragging && <div className={styles.dropHint}>Drop PGN files to open them</div>}
      <FileDialogs />
      <CommandPalette />
      {!isDesktop && <UpdatePrompt />}
      <MoveEntryModal />
      <MoveMenu />
      <SettingsDrawer opened={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
