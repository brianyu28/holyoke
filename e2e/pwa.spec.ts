import { expect, test } from '@playwright/test';
import { drag } from './helpers';

// Runs against the production build (`vite preview`), which has the service worker.

test('works offline once loaded, still cross-origin isolated', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('application', { name: 'Chess board' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.getByText('ready to work offline')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('application', { name: 'Chess board' })).toBeVisible();
  await expect(page.getByRole('img').first()).toBeVisible(); // pieces load from the cache
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

test('the engine works offline after its first use', async ({ page, context }) => {
  test.slow();
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the service worker, which caches the engine
  await drag(page, 'e2', 'e4'); // (the welcome screen stands in for the panel until then)
  await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
  await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 20_000 });

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
  await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 20_000 });
});
