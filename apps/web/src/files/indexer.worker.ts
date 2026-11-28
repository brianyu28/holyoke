/// <reference lib="webworker" />
import { loadPgnFile } from '@holyoke/core';

// Splits a large PGN file into games (headers only; games are parsed when opened).
self.addEventListener('message', (e: MessageEvent<string>) => {
  self.postMessage(loadPgnFile(e.data).games);
});
