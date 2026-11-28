import { expect, test } from '@playwright/test';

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

test('has an installable manifest with icons and a .pgn file handler', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'Holyoke', display: 'standalone' });
  expect(manifest.file_handlers[0].accept['application/x-chess-pgn']).toEqual(['.pgn']);
  for (const icon of manifest.icons) {
    expect((await page.request.get(icon.src)).ok()).toBe(true);
  }
});

test('the engine works offline after its first use', async ({ page, context }) => {
  test.slow();
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // now controlled by the service worker, which caches the engine
  await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
  await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 20_000 });

  await context.setOffline(true);
  await page.reload();
  await page.getByRole('switch', { name: 'Engine' }).first().click({ force: true });
  await expect(page.getByText(/^Depth \d+/)).toBeVisible({ timeout: 20_000 });
});
