import { spotlight } from '@mantine/spotlight';
import { allCommands } from './commands';
import { invoke, isDesktop, listen } from './desktop';
import { leaveFile, openFiles } from './files/actions';
import { readDesktopFile } from './files/backends';
import { useFile } from './state/file';

/** Run a command by id, once: a shortcut can reach both the page and the native menu. */
const lastRun = new Map<string, number>();
export function runCommand(id: string) {
  const now = performance.now();
  if (now - (lastRun.get(id) ?? -Infinity) < 400) return;
  lastRun.set(id, now);
  if (id === 'palette') return spotlight.open();
  if (id === 'quit') {
    // closing the window asks about unsaved changes, then the app quits with it
    void import('@tauri-apps/api/window').then((w) => w.getCurrentWindow().close());
    return;
  }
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
  const ok = files.filter((f) => f !== null);
  if (ok.length) await openFiles(ok);
}

/**
 * Hook the web app up to the desktop app (Tauri): files from the OS (double-click, "Open
 * with", dropped on the window or Dock icon), the native menus, the window title, and saving
 * before the window closes.
 */
export async function startDesktop() {
  if (!isDesktop) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  const win = getCurrentWindow();

  const takeFiles = async () => openPaths(await invoke<string[]>('take_pending_files'));
  await listen('files-waiting', () => void takeFiles());
  await takeFiles();

  await getCurrentWebview().onDragDropEvent((e) => {
    if (e.payload.type === 'drop') void openPaths(e.payload.paths);
  });

  await listen<string>('menu', runCommand);

  // "game.pgn — Edited", like other Mac apps
  const title = () => {
    const f = useFile.getState();
    void win.setTitle(`${f.name}${f.modified ? ' — Edited' : ''}`);
  };
  title();
  useFile.subscribe((s, prev) => {
    if (s.name !== prev.name || s.modified !== prev.modified) title();
  });

  // Closing the window (or quitting, which closes it) asks about unsaved changes, like
  // switching files does.
  await win.onCloseRequested(async (e) => {
    if (!(await leaveFile())) e.preventDefault();
  });
}
