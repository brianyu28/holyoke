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
import { openRequested, startDesktop } from './desktopApp';

// Reopen the file from last time (else a new file, which shows the welcome screen), then keep
// it autosaved. (In the desktop app, a window may be opened for something else.)
if (!(await openRequested())) await restoreSession(() => useFile.getState().newFile());
startAutosave();
handleLaunchedFiles();
startEngineScheduler();
void startDesktop();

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
