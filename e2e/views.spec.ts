import { expect, test, type Page } from '@playwright/test';
import { openWith } from './helpers';

const PGN = '1. e4 e5 (1... c5 {The Sicilian} 2. Nf3) (1... e6 2. d4) 2. Nf3 Nc6 {Main line} *';

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const tree = (page: Page) => page.getByRole('tree', { name: 'Game tree' });

test.describe('views', () => {
  test('the tree view shows variations and jumps to clicked moves', async ({ page }) => {
    await openWith(page, PGN);
    await tab(page, 'Tree').click();
    await expect(tree(page).getByRole('treeitem')).toHaveCount(9); // 8 moves + start
    // next moves after 1. e4, with their comments
    await tree(page).getByRole('treeitem', { name: '1. e4' }).click();
    const next = page.getByRole('list', { name: 'Next moves' }).getByRole('listitem');
    await expect(next).toHaveText(['1...e53', '1...c5The Sicilian2', '1...e62']);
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
});
