import { expect, test } from '@playwright/test';
import {
  board,
  click,
  currentMove,
  drag,
  moveButton,
  openWith,
  squareCenter,
  touchDrag,
} from './helpers';

const SAMPLE = '1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 Nc6 *';

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'mouse and keyboard');

  test('plays moves by dragging and by clicking', async ({ page }) => {
    await openWith(page, '*');
    await drag(page, 'e2', 'e4');
    await expect(currentMove(page)).toHaveText('e4');
    await click(page, 'e7');
    await click(page, 'e5');
    await expect(currentMove(page)).toHaveText('e5');
    // castling by dragging the king two squares
    for (const [from, to] of [
      ['g1', 'f3'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['g8', 'f6'],
      ['e1', 'g1'],
    ]) {
      await drag(page, from!, to!);
    }
    await expect(currentMove(page)).toHaveText('O-O');
  });

  test('rejects illegal moves', async ({ page }) => {
    await openWith(page, '*');
    await drag(page, 'e2', 'e5');
    await expect(currentMove(page)).toHaveCount(0);
  });

  test('promotes with the picker', async ({ page }) => {
    await openWith(page, '[SetUp "1"]\n[FEN "8/4P3/8/8/8/8/k7/4K3 w - - 0 1"]\n\n*');
    await drag(page, 'e7', 'e8');
    await page.getByRole('button', { name: 'Promote to knight' }).click();
    await expect(currentMove(page)).toHaveText('e8=N');
  });

  test('navigates with the keyboard and switches variations', async ({ page }) => {
    await openWith(page, SAMPLE);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(currentMove(page)).toHaveText('e5');
    await page.keyboard.press('ArrowDown');
    await expect(currentMove(page)).toHaveText(/c5$/);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight'); // back into the remembered variation
    await expect(currentMove(page)).toHaveText(/c5$/);
    await page.keyboard.press('End');
    await expect(currentMove(page)).toHaveText(/Nf3$/);
    await page.keyboard.press('Home');
    await expect(currentMove(page)).toHaveCount(0);
  });

  test('adds a variation, then undoes and redoes it', async ({ page }) => {
    await openWith(page, SAMPLE);
    await page.keyboard.press('ArrowRight');
    await drag(page, 'd7', 'd5');
    await expect(currentMove(page)).toHaveText(/d5$/);
    await page.keyboard.press('ArrowLeft');
    await expect(moveButton(page, 'd5')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(moveButton(page, 'd5')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(currentMove(page)).toHaveText(/d5$/);
  });

  test('asks how to add a move when set to', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'holyoke.settings',
        JSON.stringify({ state: { moveEntry: 'ask' }, version: 1 }),
      ),
    );
    await openWith(page, SAMPLE);
    await page.keyboard.press('ArrowRight');
    await drag(page, 'c7', 'c6');
    await page.getByRole('button', { name: 'New main line' }).click();
    await expect(currentMove(page)).toHaveText('c6');
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await expect(currentMove(page)).toHaveText('c6');
  });

  test('flips the board', async ({ page }) => {
    await openWith(page, '*');
    await page.keyboard.press('f');
    // with black at the bottom, e2 is near the top of the board
    const box = (await board(page).boundingBox())!;
    const e2 = await squareCenter(page, 'e2'); // (computed for white's view)
    await page.mouse.click(box.x + box.width - (e2.x - box.x), box.y + box.height - (e2.y - box.y));
    await page.mouse.click(
      box.x + box.width - (e2.x - box.x),
      box.y + box.height - (e2.y - box.y) + (box.height / 8) * 2,
    );
    await expect(currentMove(page)).toHaveText('e4');
  });

  test('settings change the board theme and persist', async ({ page }) => {
    await openWith(page, '*');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'blue board' }).click();
    await expect(board(page).locator('rect').first()).toHaveAttribute('fill', '#8ca2ad');
    await page.reload();
    await expect(board(page).locator('rect').first()).toHaveAttribute('fill', '#8ca2ad');
  });
});

test.describe('touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch only');

  test('plays a move with a touch drag and swipes through moves', async ({ page }) => {
    await openWith(page, SAMPLE);
    await page.getByRole('button', { name: 'Forward (→)' }).click();
    await expect(currentMove(page)).toHaveText('e4');
    await touchDrag(page, 'g8', 'f6');
    await expect(currentMove(page)).toHaveText(/Nf6$/);
    // swipe right on empty squares = back
    await touchDrag(page, 'b5', 'e5');
    await expect(currentMove(page)).toHaveText('e4');
  });

  test('resizes the board with the handle under it', async ({ page }) => {
    await openWith(page, SAMPLE);
    const full = (await board(page).boundingBox())!.width;
    const handle = page.getByRole('separator', { name: 'Resize board' });
    await handle.tap();
    await expect.poll(async () => (await board(page).boundingBox())!.width).toBeLessThan(full - 40);
    await page.reload();
    await expect.poll(async () => (await board(page).boundingBox())!.width).toBeLessThan(full - 40);
    await handle.tap();
    await expect.poll(async () => (await board(page).boundingBox())!.width).toBeCloseTo(full, 0);
  });
});
