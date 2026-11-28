import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import './styles/global.scss';
import { parseGame, writeGame } from '@holyoke/core';
import { theme } from './theme';
import { App } from './App';
import { gameStore } from './state/game';
import { SAMPLE_PGN } from './sample';

gameStore.getState().load(parseGame(SAMPLE_PGN).doc);

if (import.meta.env.DEV) {
  // Test hook for the end-to-end tests (e2e/), dev builds only.
  Object.assign(window, {
    __holyoke: {
      loadPgn: (pgn: string) => gameStore.getState().load(parseGame(pgn).doc),
      pgn: () => writeGame(gameStore.getState().doc),
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <App />
    </MantineProvider>
  </StrictMode>,
);
