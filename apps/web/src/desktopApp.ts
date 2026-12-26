import { spotlight } from '@mantine/spotlight';
import { allCommands } from './commands';
import { invoke, isDesktop, listen } from './desktop';
import {
  fail,
  leaveFile,
  newFile,
  newFromFen,
  openFiles,
  openRecent,
  openUnsaved,
} from './files/actions';
import { flushAutosave } from './files/autosave';
import { readDesktopFile } from './files/backends';
import { library, rememberLastFile, setLastFileId } from './files/library';
import { reportWindow, windowReport, type OpenRequest } from './files/windows';
import { followGame, showRound } from './live/live';
import { onEngineUse, quitEngine, shareProcessor } from './state/engine';
import { useFile } from './state/file';
import { gameStore } from './state/game';
import { useSettings } from './state/settings';

/** Run a command by id, once: a shortcut can reach both the page and the native menu. */
const lastRun = new Map<string, number>();
export function runCommand(id: string) {
  const now = performance.now();
  if (now - (lastRun.get(id) ?? -Infinity) < 400) return;
  lastRun.set(id, now);
  if (id === 'palette') return spotlight.open();
  const commands = allCommands();
  // (browsers that can't save in place have no Save As: ⇧⌘S saves, i.e. downloads)
  const command =
    commands.find((c) => c.id === id) ??
    (id === 'saveAs' ? commands.find((c) => c.id === 'save') : undefined);
  if (command && !command.disabled) command.run();
}

async function openPaths(paths: string[]) {
  const files = await Promise.all(
    paths.filter((p) => /\.(pgn|txt)$/i.test(p)).map((p) => readDesktopFile(p).catch(() => null)),
  );
  await openFiles(files.filter((f) => f !== null));
}

const takeFiles = async () => openPaths(await invoke<string[]>('take_pending_files'));

/** Open what this window was opened for. (It's blank, so these all open here.) */
async function open(r: OpenRequest) {
  switch (r.kind) {
    case 'new':
      return r.fen ? newFromFen(r.fen) : newFile();
    case 'path':
      return openFiles([await readDesktopFile(r.path)]);
    case 'recent':
      return openRecent(r.id);
    case 'text':
      return openUnsaved(r.name, r.text, r);
    case 'round':
      return showRound(r.details, r.pgn, r.gameId);
    case 'game':
      return followGame(r.game, r.pov);
  }
}

/**
 * Open what this window is for, before it first shows: what another window asked for, or files
 * from the OS. False if there's nothing in particular (at launch).
 */
export async function openRequested(): Promise<boolean> {
  if (!isDesktop) return false;
  const request = await invoke<OpenRequest | null>('take_request');
  try {
    if (request) await open(request);
    else await takeFiles();
  } catch (e) {
    fail('Couldn’t open the file', e);
  }
  await flushAutosave(); // (it isn't watching yet)
  return !!request || !useFile.getState().isNew;
}

/** Tell the native side about this window's file as it changes, and show it in the title. */
function followFile(setTitle: (title: string) => Promise<void>) {
  let lastReport = '';
  let lastTitle = '';
  const check = () => {
    const report = windowReport();
    const key = JSON.stringify(report);
    if (key !== lastReport) void reportWindow(report);
    lastReport = key;
    const f = useFile.getState();
    // "game.pgn — Edited", like other Mac apps
    const title = `${f.name}${f.modified ? ' — Edited' : ''}`;
    if (title !== lastTitle) void setTitle(title);
    lastTitle = title;
  };
  check();
  useFile.subscribe(check);
  gameStore.subscribe((s, prev) => {
    if (s.doc !== prev.doc) check();
  });
}

/**
 * Hook the web app up to the desktop app (Tauri): files from the OS (double-click, "Open
 * with", dropped on the window or Dock icon), the native menus, the window title, what the
 * windows share, and saving before the window closes.
 */
export async function startDesktop() {
  if (!isDesktop) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  const win = getCurrentWindow();

  // Closing the window (or quitting, which closes them all) asks about unsaved changes.
  let closing = false;
  await win.onCloseRequested(async (e) => {
    if (closing) return e.preventDefault(); // (it's asking already)
    closing = true;
    // Next time, the last window's file opens; after quitting, the one that was in front.
    const remember = await invoke<boolean>('is_last_file').catch(() => true);
    rememberLastFile(remember);
    if (!(await leaveFile())) {
      e.preventDefault();
      closing = false;
      rememberLastFile(true);
      await invoke('cancel_quit');
      return;
    }
    const { id } = useFile.getState();
    if (remember && (await library.get(id))) setLastFileId(id);
    await quitEngine();
  });

  await listen<string>('menu', runCommand);
  await listen('files-waiting', () => void takeFiles());
  await getCurrentWebview().onDragDropEvent((e) => {
    if (e.payload.type === 'drop') void openPaths(e.payload.paths);
  });

  // The windows' engines share the processor.
  await listen<number>('engines', shareProcessor);
  onEngineUse((on) => void invoke('use_engine', { on }));

  // Settings are saved for all the windows: when another one changes them, use them here too.
  window.addEventListener('storage', (e) => {
    if (e.key === useSettings.persist.getOptions().name) void useSettings.persist.rehydrate();
  });
  // (the event can come late to a window that's covered)
  window.addEventListener('focus', () => void useSettings.persist.rehydrate());

  // (last: from now on, files from the OS may be sent here)
  followFile((title) => win.setTitle(title));
  await takeFiles();
}
