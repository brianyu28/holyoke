import { expect, test, type Route } from '@playwright/test';
import { openWith } from './helpers';

const ROUND_URL = 'https://lichess.org/broadcast/test-open/round-1/R1';
const tour = { id: 'T1', name: 'Test Open', slug: 'test-open', url: 'https://lichess.org/x' };
const round = { id: 'R1', name: 'Round 1', slug: 'round-1', ongoing: true, url: ROUND_URL };
const PGN = (moves: string) =>
  `[Event "Round 1"]\n[White "Alpha"]\n[Black "Beta"]\n[Result "*"]\n[TimeControl "5400+30"]\n` +
  `[GameURL "${ROUND_URL}/aaaaaaaa"]\n\n${moves} *\n\n\n`;

/** Lichess, as far as following a broadcast needs it. */
function lichess(route: Route) {
  const path = new URL(route.request().url()).pathname;
  const reply = (body: unknown, type = 'application/json') =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': type },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  if (path === '/api/broadcast/top') {
    return reply({ active: [{ tour, round }], upcoming: [], past: { currentPageResults: [] } });
  }
  if (path === '/api/broadcast/T1') return reply({ tour, rounds: [round], defaultRoundId: 'R1' });
  if (path === '/api/broadcast/-/-/R1') {
    return reply({
      tour,
      round,
      games: [
        {
          id: 'aaaaaaaa',
          players: [
            { name: 'Alpha', rating: 2700, clock: 540000 },
            { name: 'Beta', rating: 2650, clock: 539000 },
          ],
          status: '*',
          thinkTime: 5,
        },
      ],
    });
  }
  if (path === '/api/broadcast/round/R1.pgn') {
    return reply(PGN('1. e4 { [%clk 1:30:00] } 1... e5 { [%clk 1:29:50] }'), 'text/plain');
  }
  if (path === '/api/stream/broadcast/round/R1.pgn') {
    return reply(
      PGN('1. e4 { [%clk 1:30:00] } 1... e5 { [%clk 1:29:50] } 2. Nf3 { [%clk 1:29:40] }'),
      'text/plain',
    );
  }
  return route.abort();
}

test('follows a broadcast game live', async ({ page }) => {
  await page.route('https://lichess.org/**', lichess);
  await openWith(page, '*');
  await page.getByRole('button', { name: 'File menu' }).click();
  await page.getByRole('menuitem', { name: 'Follow live game…' }).click();

  const dialog = page.getByRole('dialog', { name: 'Follow a live game' });
  await dialog.getByRole('region', { name: 'Live now' }).getByText('Test Open').click();
  await dialog.getByRole('list', { name: 'Games' }).getByText('Alpha').click();
  await expect(dialog).toBeHidden();

  // the round's file, at the game's latest move, which the stream then adds to
  await expect(page.getByRole('button', { name: 'File menu' })).toContainText('Test Open');
  await expect(page.getByLabel('Current move', { exact: true }).first()).toHaveText('2. Nf3');
  await expect(page.getByLabel('White’s clock')).toHaveText('1:29:40');
  await expect(
    page.getByRole('button', { name: /^(Live|Reconnecting…|Connecting…): options$/ }),
  ).toBeVisible();

  // going back shows the way back to the live move
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Go to the latest move' }).click();
  await expect(page.getByLabel('Current move', { exact: true }).first()).toHaveText('2. Nf3');
});
