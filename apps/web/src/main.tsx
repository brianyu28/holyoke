import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/spotlight/styles.css';
import './styles/global.scss';
import { writeGame } from '@holyoke/core';
import { theme } from './theme';
import { App } from './App';
import { gameStore } from './state/game';
import { UNTITLED, useFile } from './state/file';
import { restoreSession } from './files/actions';
import { startAutosave } from './files/autosave';
import { handleLaunchedFiles } from './files/launch';
import { startEngineScheduler } from './state/engine';
import { SAMPLE_PGN } from './sample';

// Reopen the file from last time (the sample game on first launch), then keep it autosaved.
await restoreSession(() => useFile.getState().openText('Sample.pgn', SAMPLE_PGN, { isNew: true }));
startAutosave();
handleLaunchedFiles();
startEngineScheduler();

if (import.meta.env.DEV) {
  // Test hook for the end-to-end tests (e2e/), dev builds only.
  Object.assign(window, {
    __holyoke: {
      loadPgn: (pgn: string) => useFile.getState().openText(UNTITLED, pgn, { isNew: true }),
      pgn: () => writeGame(gameStore.getState().doc),
      filePgn: () => useFile.getState().serialize(),
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <Notifications position="bottom-center" />
      <App />
    </MantineProvider>
  </StrictMode>,
);
