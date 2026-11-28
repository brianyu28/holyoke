import { expect, test, type Page } from '@playwright/test';
import { currentMove, drag, moveButton, openWith } from './helpers';

const TWO_GAMES = `[Event "First"]
[White "Ann"]
[Black "Bob"]
[Result "*"]

1. e4 e5 *

[Event "Second"]
[White "Cy"]
[Black "Di"]
[Result "*"]

1. d4 d5 *
`;

const menu = (page: Page) => page.getByRole('button', { name: 'File menu' });
const games = (page: Page) => page.getByRole('listbox', { name: 'Games' });
const unsaved = (page: Page) => page.getByRole('banner').getByLabel('Unsaved changes');

declare global {
  interface Window {
    __written?: string[];
  }
}

/**
 * Stand-ins for the native file pickers (automation can't click them): opening returns a
 * handle to an in-memory file, and writes to it are recorded in `window.__written`.
 */
async function fakePickers(page: Page, name: string, text: string) {
  await page.addInitScript(
    (file) => {
      window.__written = [];
      const handle = (fileName: string, content: string) => ({
        kind: 'file',
        name: fileName,
        getFile: async () => new File([content], fileName),
        createWritable: async () => ({
          write: async (t: string) => void window.__written!.push(t),
          close: async () => {},
        }),
        queryPermission: async () => 'granted',
        requestPermission: async () => 'granted',
        isSameEntry: async (other: { name: string }) => other.name === fileName,
      });
      Object.assign(window, {
        showOpenFilePicker: async () => [handle(file.name, file.text)],
        showSaveFilePicker: async (o: { suggestedName: string }) =>
          handle(o.suggestedName.replace('.pgn', ' copy.pgn'), ''),
      });
    },
    { name, text },
  );
}

test.describe('files', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop');

  test('opens a file, edits it and saves it in place (File System Access)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'File System Access is Chromium-only');
    await fakePickers(page, 'games.pgn', TWO_GAMES);
    await openWith(page, '*');
    await page.keyboard.press('ControlOrMeta+o');
    await expect(menu(page)).toContainText('games');
    await page.getByRole('tab', { name: /Games/ }).click();
    await expect(games(page).getByRole('option')).toHaveCount(2);
    await games(page)
      .getByRole('option', { name: /Cy – Di/ })
      .click();
    await page.getByRole('tab', { name: 'Moves' }).click();
    await page.keyboard.press('End');
    await drag(page, 'g1', 'f3');
    await expect(unsaved(page)).toBeVisible();

    await page.keyboard.press('ControlOrMeta+s');
    await expect(unsaved(page)).toHaveCount(0);
    const written = await page.evaluate(() => window.__written!);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('[Event "First"]');
    expect(written[0]).toMatch(/1\. d4 d5 2\. Nf3 \*/);

    await page.keyboard.press('ControlOrMeta+Shift+s');
    await expect(menu(page)).toContainText('games copy');
  });

  test('opens with a file input and saves by downloading (Safari)', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'the fallback backend');
    await openWith(page, '*');
    const chooser = page.waitForEvent('filechooser');
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Open…' }).click();
    await (
      await chooser
    ).setFiles({ name: 'games.pgn', mimeType: 'text/plain', buffer: Buffer.from(TWO_GAMES) });
    await expect(menu(page)).toContainText('games');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.keyboard.press('End');
    await drag(page, 'g1', 'f3');

    const download = page.waitForEvent('download');
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Download' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('games.pgn');
    const text = await (await file.createReadStream()).toArray();
    expect(Buffer.concat(text).toString()).toMatch(/1\. e4 e5 2\. Nf3 \*[\s\S]*Second/);
    await expect(unsaved(page)).toHaveCount(0);
  });

  test('keeps edits across a reload and lists recent files', async ({ page }) => {
    await openWith(page, TWO_GAMES);
    await page.getByRole('tab', { name: /Games/ }).click();
    await games(page)
      .getByRole('option', { name: /Cy – Di/ })
      .click();
    await page.getByRole('tab', { name: 'Moves' }).click();
    await page.keyboard.press('End');
    await drag(page, 'c2', 'c4');
    await expect(currentMove(page)).toHaveText('c4');
    await page.waitForTimeout(1200); // autosave
    await page.reload();
    await expect(moveButton(page, 'c4')).toBeVisible();
    await expect(unsaved(page)).toBeVisible();

    // a new file, then back to the first one from Recent files
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'New file' }).click();
    await expect(page.getByText('No moves yet')).toBeVisible();
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'All recent files…' }).click();
    await page.getByRole('list', { name: 'Recent files' }).getByRole('button').first().click();
    await expect(moveButton(page, 'c4')).toBeVisible();
  });

  test('pastes PGN and FEN', async ({ page }) => {
    await openWith(page, '*');
    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Paste PGN or FEN…' }).click();
    await page.getByRole('textbox', { name: 'PGN or FEN' }).fill('not chess');
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByText('doesn’t look like PGN')).toBeVisible();
    await page.getByRole('textbox', { name: 'PGN or FEN' }).fill('1. e4 c5 2. Nf3 d6 *');
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(moveButton(page, 'd6')).toBeVisible();

    await menu(page).click();
    await page.getByRole('menuitem', { name: 'Paste PGN or FEN…' }).click();
    await page.getByRole('textbox', { name: 'PGN or FEN' }).fill('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    await page.getByRole('button', { name: 'Open' }).click();
    await drag(page, 'e2', 'e4');
    await expect(currentMove(page)).toHaveText('e4');
  });

  test('opens files dropped on the page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'synthetic file drops need Chromium');
    await openWith(page, '*');
    await page.evaluate((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'dropped.pgn'));
      for (const type of ['dragenter', 'dragover', 'drop']) {
        document.body.dispatchEvent(
          new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }),
        );
      }
    }, TWO_GAMES);
    await expect(menu(page)).toContainText('dropped');
    await expect(page.getByRole('tab', { name: /Games/ })).toContainText('2');
  });

  test('adds, deletes and reorders games', async ({ page }) => {
    await openWith(page, TWO_GAMES);
    await page.getByRole('tab', { name: /Games/ }).click();
    await page.getByRole('button', { name: 'New game', exact: true }).click();
    await expect(games(page).getByRole('option')).toHaveCount(3);
    await expect(games(page).getByRole('option', { selected: true })).toContainText('Game 2');
    await page.getByRole('button', { name: 'Move game up' }).click();
    await expect(games(page).getByRole('option').first()).toContainText('Game 1');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Delete game' }).click();
    await expect(games(page).getByRole('option')).toHaveCount(2);
    await page.getByLabel('Search games').fill('cy');
    await expect(games(page).getByRole('option')).toHaveCount(1);
  });
});
