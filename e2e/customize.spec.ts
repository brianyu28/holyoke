import { expect, test, type Locator, type Page } from '@playwright/test';
import { openWith } from './helpers';

const PGN = '1. e4 e5 2. Nf3 Nc6 *';
const tabs = (page: Page) => page.getByRole('tab');
const chip = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Tabs' }).getByRole('tab', { name, exact: true });
const panel = (page: Page) => page.getByRole('region', { name: 'Game panel' });

/** Drag with the mouse in small steps (drag-and-drop needs to see the pointer move). */
async function dragTo(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(100); // dnd-kit ignores clicks for 50ms after a drop
}

async function customize(page: Page) {
  await page.getByRole('button', { name: 'Customize the panel' }).click();
  await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
}

test.describe('customizing the panel', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop');

  test('drags views and tabs, adds and removes them', async ({ page }) => {
    await openWith(page, PGN);
    await customize(page);
    await expect(chip(page, 'Moves')).toHaveAttribute('aria-selected', 'true');

    // drag the Annotate view onto the Game tab: it moves there
    await dragTo(page, page.getByRole('button', { name: 'Drag Annotate' }), chip(page, 'Game'));
    await expect(chip(page, 'Game')).toHaveAttribute('aria-selected', 'true');
    await expect(panel(page).getByRole('region', { name: 'Annotate' })).toBeVisible();

    // reorder within the tab
    await dragTo(
      page,
      page.getByRole('button', { name: 'Drag Annotate' }),
      page.getByRole('button', { name: 'Drag Game' }),
    );
    await expect(panel(page).locator('section').first()).toHaveAttribute('data-view', 'annotate');

    // a new tab with one view
    await page.getByRole('button', { name: 'Add a tab' }).click();
    await page.getByRole('menuitem', { name: 'Next moves' }).click();
    await expect(chip(page, 'Next moves')).toHaveAttribute('aria-selected', 'true');

    // drag tabs to reorder them
    await dragTo(page, chip(page, 'Next moves'), chip(page, 'Moves'));
    await expect(page.getByRole('tablist', { name: 'Tabs' }).getByRole('tab').first()).toHaveText(
      'Next moves',
    );

    // remove a tab, and a view with its menu
    await page.getByRole('button', { name: 'Remove the Games tab' }).click();
    await expect(chip(page, 'Games')).toHaveCount(0);
    await chip(page, 'Moves').click();
    await page.getByRole('button', { name: 'Engine options' }).click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();

    await page.getByRole('button', { name: 'Done' }).click();
    await expect(tabs(page)).toHaveText(['Next moves', 'Moves', 'Tree', 'Annotate']);
    await page.reload();
    await expect(tabs(page)).toHaveText(['Next moves', 'Moves', 'Tree', 'Annotate']);
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('combobox', { name: 'Side panel' })).toHaveValue('Custom');
  });

  test('moves a view with its menu, and goes back to a preset', async ({ page }) => {
    await openWith(page, PGN);
    await customize(page);
    await page.getByRole('button', { name: 'Moves options' }).click();
    await page.getByRole('menuitem', { name: 'Move to a new tab' }).click();
    // Moves gets its own tab; the tab it left (Engine + Annotate) is now called Annotate
    await expect(chip(page, 'Moves')).toHaveAttribute('aria-selected', 'true');
    await expect(chip(page, 'Annotate')).toBeVisible();
    await page.getByRole('button', { name: 'Presets' }).click();
    await page.getByRole('menuitem', { name: /^Standard/ }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(tabs(page)).toHaveText(['Moves', 'Tree', 'Game', 'Games']);
  });

  test('resizes stacked views with the divider', async ({ page }) => {
    await openWith(page, PGN);
    const annotate = panel(page).getByRole('region', { name: 'Annotate' });
    const before = (await annotate.boundingBox())!.height;
    const divider = page.getByRole('separator', { name: 'Resize Moves and Annotate' });
    const box = (await divider.boundingBox())!;
    await page.mouse.move(box.x + 50, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x + 50, box.y - 120, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await annotate.boundingBox())!.height)
      .toBeGreaterThan(before + 100);
    await divider.dblclick();
    await expect.poll(async () => (await annotate.boundingBox())!.height).toBeCloseTo(before, 0);
    // with the keyboard
    await divider.focus();
    await page.keyboard.press('ArrowUp');
    await expect
      .poll(async () => (await annotate.boundingBox())!.height)
      .toBeGreaterThan(before + 10);
  });

  test('keeps settings saved by an older version', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'holyoke.settings',
        JSON.stringify({
          version: 1,
          state: { boardTheme: 'blue', panelPreset: 'custom', panelLayout: [['moves'], ['tree']] },
        }),
      );
    });
    await openWith(page, PGN);
    await expect(tabs(page)).toHaveText(['Moves', 'Tree']);
    await expect(
      page.getByRole('application', { name: 'Chess board' }).locator('rect').first(),
    ).toHaveAttribute('fill', '#8ca2ad');
  });
});

test.describe('customizing on touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch');

  test('rearranges with menus', async ({ page }) => {
    await openWith(page, PGN);
    await page.getByRole('button', { name: 'Customize the panel' }).tap();
    await page.getByRole('button', { name: 'Annotate options' }).tap();
    await page.getByRole('menuitem', { name: 'Move up' }).tap();
    // engine, review, annotate, moves
    await expect(panel(page).locator('section').nth(2)).toHaveAttribute('data-view', 'annotate');
    await page.getByRole('button', { name: 'Done' }).tap();
    await expect(panel(page).locator('section').nth(2)).toHaveAttribute('data-view', 'annotate');
  });
});
