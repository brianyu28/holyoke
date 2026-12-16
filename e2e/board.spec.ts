import { expect, test } from '@playwright/test';
import { click, currentMove, drag, moveButton, openWith, touchDrag } from './helpers';

const SAMPLE = '1. e4 e5 ( 1... c5 2. Nf3 ) 2. Nf3 Nc6 *';

test.describe('desktop', () => {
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
    await page.getByRole('button', { name: 'New variation' }).click(); // (it asks)
    await expect(currentMove(page)).toHaveText(/d5$/);
    await expect(page.getByRole('dialog')).toHaveCount(0); // (keys are ignored while it's open)
    await page.keyboard.press('ArrowLeft');
    await expect(moveButton(page, 'd5')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(moveButton(page, 'd5')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(currentMove(page)).toHaveText(/d5$/);
  });

  test('asks how to add a move that differs from the game', async ({ page }) => {
    await openWith(page, SAMPLE);
    await page.keyboard.press('ArrowRight');
    await drag(page, 'c7', 'c6');
    await page.getByRole('button', { name: 'New main line' }).click();
    await expect(currentMove(page)).toHaveText('c6');
    await page.keyboard.press('Home');
    await page.keyboard.press('End');
    await expect(currentMove(page)).toHaveText('c6');
  });
});

test.describe('touch', { tag: '@touch' }, () => {
  test('plays a move with a touch drag and swipes through moves', async ({ page }) => {
    await openWith(page, SAMPLE);
    await page.getByRole('button', { name: 'Forward (→)' }).click();
    await expect(currentMove(page)).toHaveText('e4');
    await touchDrag(page, 'g8', 'f6');
    await page.getByRole('button', { name: 'New variation' }).tap();
    await expect(currentMove(page)).toHaveText(/Nf6$/);
    // swipe right on empty squares = back
    await touchDrag(page, 'b5', 'e5');
    await expect(currentMove(page)).toHaveText('e4');
  });
});
