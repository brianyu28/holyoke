import { expect, test, type Page } from '@playwright/test';
import { currentMove, openWith } from './helpers';

// Real Stockfish (WebAssembly) in each browser.
test.slow();

const MATE_IN_ONE = '[SetUp "1"]\n[FEN "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"]\n\n*';

const lines = (page: Page) =>
  page.getByRole('list', { name: 'Engine lines' }).getByRole('listitem');

async function turnOn(page: Page) {
  await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
  await expect(page.getByRole('switch', { name: 'Engine' }).first()).toBeChecked();
}

test('analyses, finds a mate, and adds its line to the game', async ({ page }) => {
  await openWith(page, MATE_IN_ONE);
  await turnOn(page);
  await expect(lines(page).first()).toContainText('#1', { timeout: 45_000 }); // (slow when other engine tests share the CPU);
  await expect(lines(page).first()).toContainText('Ra8#');
  await expect(page.getByRole('meter', { name: 'Evaluation #1' })).toBeVisible();

  await lines(page).first().getByRole('button', { name: 'Ra8#' }).click();
  await expect(currentMove(page)).toHaveText(/Ra8#/);
  await expect(page.getByText('Checkmate')).toBeVisible();
});

test('runs multi-threaded where the page is cross-origin isolated', async ({ page }) => {
  await openWith(page, '*');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await turnOn(page);
  await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Engine options' }).click();
  await expect(page.getByText(/\d+ threads/)).toBeVisible();
});

test('shows more lines and saves the evaluation', async ({ page, isMobile }) => {
  test.skip(isMobile, 'covered on desktop');
  await openWith(page, '1. e4 e5 *');
  await page.keyboard.press('End');
  await page.keyboard.press(' ');
  await page.getByRole('button', { name: 'Engine options' }).click();
  await page.getByRole('menuitem', { name: '3 lines' }).click();
  await expect(lines(page)).toHaveCount(3, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Save evaluation' }).click();
  expect(await page.evaluate(() => window.__holyoke!.pgn())).toMatch(/\[%eval -?[\d.]+,\d+\]/);
  // (Space on a focused button presses it, so move focus off the Save button first)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(' ');
  await expect(page.getByRole('list', { name: 'Engine lines' })).toHaveCount(0);
});
