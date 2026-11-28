import { expect, test, type Page } from '@playwright/test';
import { openWith } from './helpers';

const PGN = '1. e4 e5 (1... c5 2. Nf3) (1... e6 2. d4) 2. Nf3 Nc6 {Main line} *';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const tree = (page: Page) => page.getByRole('tree', { name: 'Game tree' });
const here = (page: Page) => page.getByLabel('Current line').locator('[data-here]');

async function choosePreset(page: Page, preset: string) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: 'Side panel' }).click();
  await page.getByRole('option', { name: preset }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0); // keys are ignored while it's open
}

test.describe('views', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop');

  test('the tree view shows variations and jumps to clicked moves', async ({ page }) => {
    await openWith(page, PGN);
    await tab(page, 'Tree').click();
    await expect(tree(page).getByRole('treeitem')).toHaveCount(9); // 8 moves + start
    await tree(page).getByRole('treeitem', { name: '1... e6' }).click();
    await expect(tree(page).getByRole('treeitem', { selected: true })).toHaveAccessibleName(
      '1... e6',
    );
    await page.keyboard.press('ArrowRight');
    await expect(tree(page).getByRole('treeitem', { selected: true })).toHaveAccessibleName(
      '2. d4',
    );
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Lay out top to bottom' }).click();
    await expect(page.getByRole('button', { name: 'Lay out left to right' })).toBeVisible();
  });

  test('the study layout shows the current line and the next moves', async ({ page }) => {
    await openWith(page, PGN);
    await choosePreset(page, 'Study');
    await expect(tab(page, 'Line')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    const next = page.getByRole('list', { name: 'Next moves' });
    await expect(next.getByRole('listitem')).toHaveCount(3);
    await next.getByRole('button', { name: /c5/ }).click();
    await expect(here(page)).toHaveText(/c5/);
    // the line runs on from here, through what → would play
    await expect(page.getByLabel('Current line')).toContainText('2.Nf3');
    await expect(page.getByLabel('Current line').getByLabel('2 other moves here')).toBeVisible();
    await page.reload();
    await expect(tab(page, 'Line')).toBeVisible(); // the layout is a saved setting
  });

  test('C finds a tab with the comment box', async ({ page }) => {
    await openWith(page, PGN);
    await choosePreset(page, 'Database');
    await expect(tab(page, 'Games')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('c');
    await expect(page.getByRole('textbox', { name: 'Comment' })).toBeFocused();
  });

  test('custom tabs and density', async ({ page }) => {
    await openWith(page, PGN);
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Remove tab 4' }).click();
    await expect(page.getByRole('combobox', { name: 'Side panel' })).toHaveValue('Custom');
    await page.locator('label', { hasText: /^Compact$/ }).click();
    await page.keyboard.press('Escape');
    await expect(tab(page, 'Games')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  });
});
