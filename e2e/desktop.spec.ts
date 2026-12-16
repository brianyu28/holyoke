import { expect, test, type Page } from '@playwright/test';
import { currentMove, drag } from './helpers';

/**
 * The web app inside the desktop app, with a stand-in for Tauri's native side (like Tauri's
 * own mockIPC): files by path, dialogs, menu events, the window title, and no native engine.
 */
declare global {
  interface Window {
    __fakeTauri: {
      calls: { cmd: string; args: Record<string, unknown> }[];
      files: Record<string, string>;
      emit: (event: string, payload: unknown) => void;
    };
  }
}

async function desktop(page: Page, files: Record<string, string>, launch: string[] = []) {
  await page.addInitScript(
    (setup) => {
      const callbacks = new Map<number, (data: unknown) => void>();
      const listeners = new Map<string, number[]>();
      let pending = setup.launch;
      let next = 1;
      const fake = {
        calls: [] as { cmd: string; args: Record<string, unknown> }[],
        files: setup.files,
        emit(event: string, payload: unknown) {
          for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, payload, id });
        },
      };
      Object.assign(window, {
        __fakeTauri: fake,
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
        __TAURI_INTERNALS__: {
          metadata: {
            currentWindow: { label: 'main' },
            currentWebview: { label: 'main', windowLabel: 'main' },
          },
          transformCallback(cb: (data: unknown) => void) {
            const id = next++;
            callbacks.set(id, cb);
            return id;
          },
          unregisterCallback: (id: number) => callbacks.delete(id),
          async invoke(cmd: string, args: Record<string, unknown> = {}) {
            fake.calls.push({ cmd, args });
            switch (cmd) {
              case 'plugin:event|listen': {
                const event = args.event as string;
                listeners.set(event, [...(listeners.get(event) ?? []), args.handler as number]);
                return args.handler;
              }
              case 'take_pending_files': {
                const out = pending;
                pending = [];
                return out;
              }
              case 'read_pgn':
                if (!(String(args.path) in fake.files)) throw new Error('no such file');
                return fake.files[String(args.path)];
              case 'write_pgn':
                fake.files[String(args.path)] = String(args.text);
                return null;
              case 'plugin:dialog|open':
                return ['/games/picked.pgn'];
              case 'plugin:dialog|save':
                return '/games/saved-as';
              case 'plugin:shell|spawn':
                throw new Error('no native engine here');
              default:
                return null;
            }
          },
        },
      });
    },
    { files, launch },
  );
  await page.goto('/');
  await page.waitForFunction(() => !!(window as { __holyoke?: unknown }).__holyoke);
}

const calls = (page: Page, cmd: string) =>
  page.evaluate((c) => window.__fakeTauri.calls.filter((x) => x.cmd === c), cmd);
const fileMenu = (page: Page) => page.getByRole('button', { name: 'File menu' });
const title = async (page: Page) =>
  (await calls(page, 'plugin:window|set_title')).at(-1)?.args.value;

test.describe('in the desktop app', () => {
  test('opens files the OS hands over, saves them in place, and shows it in the title', async ({
    page,
  }) => {
    await desktop(page, { '/games/launch.pgn': '1. e4 e5 *\n' }, ['/games/launch.pgn']);
    await expect(fileMenu(page)).toContainText('launch');
    await expect.poll(() => title(page)).toBe('launch.pgn');

    await page.keyboard.press('End');
    await drag(page, 'g1', 'f3');
    await expect(currentMove(page)).toHaveText('Nf3');
    await expect.poll(() => title(page)).toBe('launch.pgn — Edited');

    // ⌘S reaches both the page and the native menu: the file is written once
    await page.keyboard.press('ControlOrMeta+s');
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'save'));
    await expect.poll(() => title(page)).toBe('launch.pgn');
    expect(await calls(page, 'write_pgn')).toHaveLength(1);
    expect(await page.evaluate(() => window.__fakeTauri.files['/games/launch.pgn'])).toMatch(
      /1\. e4 e5 2\. Nf3 \*/,
    );
  });

  test('menus run commands; Open and Save As use native dialogs', async ({ page }) => {
    await desktop(page, { '/games/picked.pgn': '1. d4 d5 *\n' });
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'open'));
    await expect(fileMenu(page)).toContainText('picked');
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'saveAs'));
    await expect(fileMenu(page)).toContainText('saved-as');
    expect(
      await page.evaluate(() =>
        Object.keys(window.__fakeTauri.files).includes('/games/saved-as.pgn'),
      ),
    ).toBe(true);
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'palette'));
    await expect(page.getByRole('textbox', { name: 'Command' })).toBeVisible();
  });

  test('files dropped on the window open by path', async ({ page }) => {
    await desktop(page, { '/games/dropped.pgn': '1. c4 *\n' });
    await page.evaluate(() =>
      window.__fakeTauri.emit('tauri://drag-drop', {
        paths: ['/games/dropped.pgn', '/games/notes.docx'],
        position: { x: 10, y: 10 },
      }),
    );
    await expect(fileMenu(page)).toContainText('dropped');
  });

  test('saves to the library before the window closes', async ({ page }) => {
    await desktop(page, {});
    await page.evaluate(() => window.__fakeTauri.emit('tauri://close-requested', null));
    await expect.poll(async () => (await calls(page, 'plugin:window|destroy')).length).toBe(1);
  });

  test('falls back to the WebAssembly engine without a native one', async ({ page }) => {
    await desktop(page, {});
    await drag(page, 'e2', 'e4'); // (the welcome screen stands in for the panel until then)
    await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
    await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 30_000 });
    expect(await calls(page, 'plugin:shell|spawn')).toHaveLength(1);
  });
});
