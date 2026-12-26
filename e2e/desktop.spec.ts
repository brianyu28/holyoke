import { expect, test, type Page } from '@playwright/test';
import { currentMove, drag } from './helpers';

/**
 * The web app inside the desktop app, with a stand-in for Tauri's native side (like Tauri's
 * own mockIPC): files by path, dialogs, menu events, the window title, other windows, and no
 * native engine.
 */
declare global {
  interface Window {
    __fakeTauri: {
      calls: { cmd: string; args: Record<string, unknown> }[];
      files: Record<string, string>;
      /** Send an event to a window (this one is "main"), or to all. */
      emit: (event: string, payload: unknown, label?: string) => void;
    };
  }
}

interface Setup {
  /** Files the app was launched with. */
  launch?: string[];
  /** What this window was opened for. */
  request?: Record<string, unknown>;
  /** Files other windows have open. */
  elsewhere?: string[];
}

async function desktop(page: Page, files: Record<string, string>, options: Setup = {}) {
  await page.addInitScript(
    (setup) => {
      const callbacks = new Map<number, (data: unknown) => void>();
      const listeners = new Map<string, { handler: number; label?: string }[]>();
      let pending = setup.launch ?? [];
      let request = setup.request ?? null;
      let next = 1;
      const fake = {
        calls: [] as { cmd: string; args: Record<string, unknown> }[],
        files: setup.files,
        emit(event: string, payload: unknown, label?: string) {
          for (const l of listeners.get(event) ?? []) {
            // (like Tauri: a listener without a label gets the events for every window)
            if (label && l.label && l.label !== label) continue;
            callbacks.get(l.handler)?.({ event, payload, id: l.handler });
          }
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
                const handler = args.handler as number;
                const { label } = args.target as { label?: string };
                listeners.set(event, [...(listeners.get(event) ?? []), { handler, label }]);
                return handler;
              }
              case 'take_pending_files': {
                const out = pending;
                pending = [];
                return out;
              }
              case 'take_request': {
                const out = request;
                request = null;
                return out;
              }
              case 'claim_file': {
                const { path } = args.file as { path?: string };
                return !path || !setup.elsewhere?.includes(path);
              }
              case 'is_last_file':
                return true;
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
    { files, ...options },
  );
  await page.goto('/');
  // (it sets the title last, once it listens for everything)
  await page.waitForFunction(() =>
    window.__fakeTauri.calls.some((c) => c.cmd === 'plugin:window|set_title'),
  );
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
    await desktop(page, { '/games/launch.pgn': '1. e4 e5 *\n' }, { launch: ['/games/launch.pgn'] });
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

  test('with a file open, others open in new windows', async ({ page }) => {
    await desktop(
      page,
      {
        '/games/a.pgn': '1. e4 *\n',
        '/games/b.pgn': '1. d4 *\n',
        '/games/picked.pgn': '1. c4 *\n',
      },
      { launch: ['/games/a.pgn', '/games/b.pgn'] },
    );
    const requests = async () => (await calls(page, 'open_window')).map((c) => c.args.request);
    // the first in this window, as it was blank
    await expect(fileMenu(page)).toContainText('a');
    await expect.poll(requests).toEqual([{ kind: 'path', path: '/games/b.pgn' }]);

    // (unsaved changes don't matter: the file stays open)
    await page.keyboard.press('End');
    await drag(page, 'e7', 'e5');
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'new'));
    await expect.poll(async () => (await requests()).at(-1)).toEqual({ kind: 'new' });
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'open'));
    await expect
      .poll(async () => (await requests()).at(-1))
      .toEqual({ kind: 'path', path: '/games/picked.pgn' });
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'paste'));
    await page.getByRole('textbox', { name: 'PGN or FEN' }).fill('1. Nf3 d5 *');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect
      .poll(async () => (await requests()).at(-1))
      .toMatchObject({ kind: 'text', text: '1. Nf3 d5 *' });
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(currentMove(page)).toHaveText('e5');
    expect(await title(page)).toBe('a.pgn — Edited');
  });

  test('a new window opens what it was opened for, and is autosaved', async ({ page }) => {
    const text = '[White "Ann"]\n\n1. e4 e5 *\n\n[White "Cy"]\n\n1. d4 d5 *\n';
    const request = { kind: 'text', name: 'Two.pgn', text, activeIndex: 1, orientation: 'black' };
    await desktop(page, {}, { request });
    await expect(fileMenu(page)).toContainText('Two');
    await expect(page.getByText('Cy').first()).toBeVisible();
    expect(await calls(page, 'open_window')).toHaveLength(0);
    await expect.poll(() => title(page)).toBe('Two.pgn — Edited');
    // the native side knows it has unsaved changes, to ask about them when quitting
    await expect
      .poll(async () => (await calls(page, 'report_window')).at(-1)?.args.report)
      .toMatchObject({ blank: false, edited: true });
    // without a request, the next launch reopens it: it's in the library
    await page.addInitScript(() => {
      const t = (window as never as { __TAURI_INTERNALS__: { invoke: Function } })
        .__TAURI_INTERNALS__;
      const invoke = t.invoke;
      t.invoke = (cmd: string, args: unknown) =>
        cmd === 'take_request' ? null : invoke(cmd, args);
    });
    await page.reload();
    await expect(fileMenu(page)).toContainText('Two');
  });

  test('a file another window has open doesn’t open twice, or get saved over', async ({ page }) => {
    await desktop(
      page,
      { '/games/picked.pgn': '1. c4 *\n' },
      { elsewhere: ['/games/picked.pgn', '/games/saved-as.pgn'] },
    );
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'open'));
    await expect.poll(() => calls(page, 'claim_file')).toHaveLength(1);
    await expect(page.getByRole('region', { name: 'Welcome' })).toBeVisible();
    await expect(fileMenu(page)).toContainText('Untitled');

    await drag(page, 'e2', 'e4');
    await page.evaluate(() => window.__fakeTauri.emit('menu', 'saveAs'));
    await expect(page.getByText('saved-as.pgn is open in another window')).toBeVisible();
    expect(await calls(page, 'write_pgn')).toHaveLength(0);
  });

  test('ignores menu commands for other windows', async ({ page }) => {
    await desktop(page, {});
    await page.evaluate(() => {
      window.__fakeTauri.emit('menu', 'palette', 'game-1');
      window.__fakeTauri.emit('menu', 'paste', 'main');
    });
    await expect(page.getByRole('textbox', { name: 'PGN or FEN' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Command' })).toBeHidden();
  });

  test('Cancel keeps the window open and stops quitting', async ({ page }) => {
    await desktop(page, {});
    await drag(page, 'e2', 'e4');
    const close = () =>
      page.evaluate(() => window.__fakeTauri.emit('tauri://close-requested', null));
    await close();
    await close(); // (asking already)
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => calls(page, 'cancel_quit')).toHaveLength(1);
    expect(await calls(page, 'plugin:window|destroy')).toHaveLength(0);
    await close();
    await page.getByRole('button', { name: 'Don’t save' }).click();
    await expect.poll(() => calls(page, 'plugin:window|destroy')).toHaveLength(1);
  });

  test('falls back to the WebAssembly engine without a native one', async ({ page }) => {
    await desktop(page, {});
    await drag(page, 'e2', 'e4'); // (the welcome screen stands in for the panel until then)
    await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
    await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 30_000 });
    expect(await calls(page, 'plugin:shell|spawn')).toHaveLength(1);
  });
});
