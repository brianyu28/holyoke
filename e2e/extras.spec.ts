import { expect, test, type Page } from '@playwright/test';
import { currentMove, drag, moveButton, openWith } from './helpers';

const menu = (page: Page) => page.getByRole('button', { name: 'File menu' });
const games = (page: Page) => page.getByRole('listbox', { name: 'Games' });

async function fileMenu(page: Page, item: string) {
  await menu(page).click();
  await page.getByRole('menuitem', { name: item }).click();
}

const GAME = (event: string, moves: string) => `[Event "${event}"]\n[Result "*"]\n\n${moves} *`;

test.describe('extras', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop');

  test('imports games from lichess', async ({ page }) => {
    await page.route('https://lichess.org/api/games/user/**', (route) =>
      route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/x-chess-pgn' },
        body: [GAME('Rated blitz', '1. e4 e5'), GAME('Rated rapid', '1. d4 d5')].join('\n\n'),
      }),
    );
    await openWith(page, '*');
    await fileMenu(page, 'Import from Lichess or Chess.com…');
    await page.getByLabel('Username').fill('someone');
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(menu(page)).toContainText('lichess-someone');
    await expect(page.getByRole('tab', { name: /Games/ })).toContainText('2');
  });

  test('explains a chess.com player who doesn’t exist', async ({ page }) => {
    await page.route('https://api.chess.com/**', (route) =>
      route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }),
    );
    await openWith(page, '*');
    await fileMenu(page, 'Import from Lichess or Chess.com…');
    await page.getByText('Chess.com', { exact: true }).click();
    await page.getByLabel('Username').fill('nobody');
    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.getByRole('alert')).toContainText('no player named “nobody”');
  });

  test('sets up a position and plays from it', async ({ page }) => {
    await openWith(page, '*');
    await fileMenu(page, 'Set up a position…');
    await page.getByRole('button', { name: 'Clear board' }).click();
    await expect(page.getByRole('alert')).toContainText('empty');
    const fen = page.getByLabel('FEN');
    await fen.fill('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    await expect(page.getByText('Ready to play from here.')).toBeVisible();
    // place a white queen on d1 with the palette
    await page.getByRole('radio', { name: 'Place white queen' }).click();
    const board = page.getByRole('application', { name: 'Setup board' });
    // layout size (not the on-screen box, which changes while the dialog animates open)
    const size = await board.evaluate((el) => el.clientWidth);
    await board.click({ position: { x: (3.5 * size) / 8, y: (7.5 * size) / 8 } }); // d1
    await expect(fen).toHaveValue('4k3/8/8/8/8/8/4P3/3QK3 w - - 0 1');
    await page.getByRole('button', { name: 'Start a new game here' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await drag(page, 'd1', 'd7');
    await expect(currentMove(page)).toHaveText('Qd7+');
    await expect(page.getByRole('tab', { name: /Games/ })).toContainText('2');
  });

  test('merges the games of a file into one tree', async ({ page }) => {
    await openWith(
      page,
      [GAME('A', '1. e4 e5 2. Nf3'), GAME('B', '1. e4 c5'), GAME('C', '1. d4')].join('\n\n'),
    );
    await page.getByRole('tab', { name: /Games/ }).click();
    await page.getByLabel('Search games').fill('a');
    await page.getByRole('button', { name: 'Merge games into one tree…' }).click();
    await page.getByLabel('All 3 games in the file').check();
    await expect(page.getByText(/3 games become one tree: 2 moves added/)).toBeVisible();
    await page.getByLabel('Remove the merged games from the file').check();
    await page.getByRole('button', { name: 'Merge', exact: true }).click();
    await page.getByLabel('Search games').fill('');
    await expect(games(page).getByRole('option')).toHaveCount(1);
    await page.getByRole('tab', { name: 'Moves' }).click();
    for (const san of ['e4', 'e5', 'Nf3', 'd4']) await expect(moveButton(page, san)).toBeVisible();
    await expect(page.getByLabel('Move list')).toContainText('c5');
  });

  test('the command palette runs commands', async ({ page }) => {
    await openWith(page, '1. e4 e5 *');
    await page.keyboard.press('ControlOrMeta+k');
    const search = page.getByRole('textbox', { name: 'Command' });
    await search.fill('go to end');
    await page.keyboard.press('Enter');
    await expect(currentMove(page)).toHaveText('e5');
    await page.getByRole('button', { name: 'Commands' }).click();
    await search.fill('delete from');
    await page.keyboard.press('Enter');
    await expect(currentMove(page)).toHaveText('e4');
  });
});

test.describe('extras on touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch');

  test('the position editor fills the screen and works by tapping', async ({ page }) => {
    await openWith(page, '*');
    await page.getByRole('button', { name: 'Commands' }).tap();
    await page.getByRole('textbox', { name: 'Command' }).fill('set up');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Remove pieces' }).tap();
    const board = page.getByRole('application', { name: 'Setup board' });
    const size = await board.evaluate((el) => el.clientWidth);
    await board.tap({ position: { x: (3.5 * size) / 8, y: (0.5 * size) / 8 } }); // d8
    await expect(page.getByLabel('FEN')).toHaveValue(/^rnb1kbnr\//);
  });
});
