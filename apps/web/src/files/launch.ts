import { openFiles } from './actions';
import { readHandle } from './backends';

// The File Handling API (installed Chromium apps), not yet in TypeScript's DOM types.
interface LaunchParams {
  files: readonly FileSystemFileHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** Open .pgn files the OS hands to the installed app ("Open with Holyoke", double-click). */
export function handleLaunchedFiles() {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  queue?.setConsumer((params) => {
    if (params.files.length === 0) return;
    void Promise.all(params.files.map(readHandle)).then(openFiles);
  });
}
