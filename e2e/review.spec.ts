import { expect, test, type Page } from '@playwright/test';
import { openWith } from './helpers';

// Real Stockfish reviews a short game: 3... Nf6?? walks into 4. Qxf7#.
test.slow();

const GAME = `[Event "Rated blitz game"]
[White "someone"]
[Black "Opponent"]
[WhiteElo "1500"]
[BlackElo "1520"]
[Result "1-0"]
[UTCDate "2026.11.28"]
[UTCTime "10:00:00"]
[TimeControl "180+2"]
[Opening "Scholar's Mate"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0
`;

async function mockLichess(page: Page) {
  await page.route('https://lichess.org/api/games/user/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/x-chess-pgn' },
      body: GAME,
    }),
  );
}

const review = (page: Page) => page.getByRole('region', { name: 'Review' });

test('reviews a recent game: graph, mistakes, better moves, and saving', async ({ page }) => {
  await mockLichess(page);
  await openWith(page, '*');
  await page.getByRole('button', { name: 'File menu' }).click();
  await page.getByRole('menuitem', { name: 'Review a recent game…' }).click();
  await page.getByLabel('Your Lichess username').fill('someone');
  await page.getByRole('button', { name: 'Show games' }).click();
  const recent = page.getByRole('list', { name: 'Recent games' });
  await expect(recent).toContainText('vs Opponent (1520)');
  await expect(recent).toContainText('3+2');
  await recent.getByRole('button').first().click();

  // the review runs by itself
  await expect(review(page).getByRole('slider', { name: 'Evaluation graph' })).toBeVisible();
  await expect(review(page).getByRole('button', { name: 'Add to game' })).toBeVisible({
    timeout: 30_000,
  });
  const blunder = review(page).getByRole('button', { name: /1 blunder by black/ });
  await expect(blunder).toBeEnabled();
  await blunder.click();
  await expect(review(page).getByRole('status')).toContainText(/Blunder\. \S+ was best\./);

  await review(page).getByRole('button', { name: 'Add to game' }).click();
  // (other moves' better lines may contain an Nf6 too, so check the PGN)
  const pgn = await page.evaluate(() => window.__holyoke!.pgn());
  expect(pgn).toMatch(/Nf6 \$4 \{ Blunder\. \S+ was best\./); // $4 is ?? in PGN
  expect(pgn).toMatch(/\[%eval/);

  // the username is remembered
  await page.getByRole('button', { name: 'File menu' }).click();
  await page.getByRole('menuitem', { name: 'Review a recent game…' }).click();
  await expect(page.getByText('Recent games of')).toContainText('someone');
});

test('analyses the game open in the app', async ({ page }) => {
  await openWith(page, GAME);
  await review(page).getByRole('button', { name: 'Analyze game' }).click();
  await expect(review(page).getByRole('button', { name: 'Add to game' })).toBeVisible({
    timeout: 30_000,
  });
  // clicking the graph goes to that move
  const graph = review(page).getByRole('slider', { name: 'Evaluation graph' });
  const box = (await graph.boundingBox())!;
  await graph.click({ position: { x: box.width - 2, y: box.height / 2 } });
  await expect(page.locator('[data-current]')).toHaveText(/Qxf7#/);
  // the graph's readout says how deep each evaluation is (the blunder was refined deeper)
  await review(page)
    .getByRole('button', { name: /1 blunder by black/ })
    .click();
  await expect(review(page)).toContainText(/Nf6\?\? +#1 · depth \d+/);

  // a deeper setting leaves work to do: the review offers to continue
  await review(page).getByRole('button', { name: 'Review depth' }).click();
  await page.getByRole('menuitem', { name: /^Deep/ }).click();
  await expect(review(page).getByRole('button', { name: 'Continue' })).toBeVisible();
});
