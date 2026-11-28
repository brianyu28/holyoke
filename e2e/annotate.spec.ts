import { expect, test } from '@playwright/test';
import { currentMove, longPressDrag, moveButton, openWith, rightDrag } from './helpers';

const GAME = `{ Game intro. } 1. e4 e5 2. Nf3 Nc6 3. Bc4 { Italian. } ( 3. Bb5 a6 4. Ba4 ) ( 3. d4 exd4 ) 3... Bc5 *`;

/** The game as PGN, via the "Copy line as PGN" path's core function (dev hook). */
const pgn = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __holyoke: { pgn: () => string } }).__holyoke.pgn());

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'mouse and keyboard');

  test('shows variations and comments, and jumps to clicked moves', async ({ page }) => {
    await openWith(page, GAME);
    const list = page.getByLabel('Move list');
    await expect(list).toContainText('Game intro.');
    await expect(list).toContainText('Italian.');
    await moveButton(page, 'Ba4').click();
    await expect(currentMove(page)).toHaveText(/Ba4/);
    await page.keyboard.press('ArrowLeft');
    await expect(currentMove(page)).toHaveText(/a6/);
  });

  test('collapses a variation', async ({ page }) => {
    await openWith(page, GAME);
    await expect(moveButton(page, 'Ba4')).toBeVisible();
    await page.getByRole('button', { name: 'Collapse variation' }).first().click();
    await expect(moveButton(page, 'Ba4')).toHaveCount(0);
    await expect(page.getByLabel('Move list')).toContainText('2 more');
    await page.getByRole('button', { name: 'Expand variation' }).click();
    await expect(moveButton(page, 'Ba4')).toBeVisible();
  });

  test('reorders variations from the context menu', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'exd4').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Promote variation' }).click();
    expect(await pgn(page)).toContain('( 3. d4 exd4 ) ( 3. Bb5');
    await moveButton(page, 'Ba4').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Make main line' }).click();
    expect(await pgn(page)).toContain(
      '3. Bb5 ( 3. Bc4 { Italian. } Bc5 ) ( 3. d4 exd4 ) 3... a6 4. Ba4',
    );
    await page.keyboard.press('ControlOrMeta+z');
    expect(await pgn(page)).toContain('3. Bc4 { Italian. } ( 3. d4 exd4 ) ( 3. Bb5');
  });

  test('deletes moves', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'a6').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete from here' }).click();
    expect(await pgn(page)).toContain('( 3. Bb5 )');
    await moveButton(page, 'Nf3').click();
    await page.keyboard.press('Delete');
    await expect(currentMove(page)).toHaveText(/e5/);
    expect(await pgn(page)).toMatch(/1\. e4 e5 \*/);
  });

  test('adds NAGs with keys and buttons', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'Nc6').click();
    await page.keyboard.press('5');
    await expect(moveButton(page, 'Nc6')).toHaveText(/Nc6!\?/);
    await page.getByRole('button', { name: 'Blunder' }).click();
    await expect(moveButton(page, 'Nc6')).toHaveText(/Nc6\?\?$/);
    await page.getByRole('button', { name: 'Position assessment' }).click();
    await page.getByRole('menuitem', { name: 'White is better' }).click();
    expect(await pgn(page)).toContain('Nc6 $4 $16');
  });

  test('edits comments, as one undo step', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'e5').click();
    await page.keyboard.press('c');
    const editor = page.getByLabel('Comment');
    await expect(editor).toBeFocused();
    await editor.fill('Symmetrical.\n\nThe classical reply.');
    await page.keyboard.press('ControlOrMeta+Enter');
    expect(await pgn(page)).toContain('e5 { Symmetrical. } { The classical reply. }');
    await expect(page.getByLabel('Move list')).toContainText('The classical reply.');
    // moving to another move also saves
    await editor.click();
    await editor.fill('Changed.');
    await page.keyboard.press('Escape'); // Escape reverts
    await moveButton(page, 'e4').click();
    await editor.fill('King pawn.');
    await moveButton(page, 'Nf3').click();
    expect(await pgn(page)).toContain('1. e4 { King pawn. } e5 { Symmetrical. }');
    await page.keyboard.press('ControlOrMeta+z');
    expect(await pgn(page)).not.toContain('King pawn.');
  });

  test('draws arrows and circles with the right mouse button', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'e4').click();
    await rightDrag(page, 'g1', 'f3');
    await rightDrag(page, 'd7', 'd5', ['Shift']);
    await rightDrag(page, 'e4', 'e4');
    expect(await pgn(page)).toContain('1. e4 { [%csl Ge4] [%cal Gg1f3,Rd7d5] }');
    await rightDrag(page, 'g1', 'f3'); // same arrow again removes it
    expect(await pgn(page)).toContain('1. e4 { [%csl Ge4] [%cal Rd7d5] }');
    await page.getByRole('button', { name: 'Clear arrows and circles' }).click();
    expect(await pgn(page)).toContain('1. e4 e5');
    // the game comment holds arrows drawn at the start position
    await page.keyboard.press('Home');
    await page.getByRole('button', { name: 'Draw in blue' }).click();
    await rightDrag(page, 'e2', 'e4');
    expect(await pgn(page)).toContain('{ Game intro. [%cal Be2e4] } 1. e4');
  });

  test('edits headers', async ({ page }) => {
    await openWith(page, GAME);
    await page.getByRole('tab', { name: 'Game', exact: true }).click();
    await page.getByLabel('White').fill('Carlsen, Magnus');
    await page.getByLabel('White').press('Enter');
    await page.getByLabel('Result').first().click();
    await page.getByRole('option', { name: '1-0' }).click();
    await page.getByLabel('Add tag').fill('Annotator');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByLabel('Annotator', { exact: true }).fill('Me');
    await page.getByLabel('Annotator', { exact: true }).blur();
    const text = await pgn(page);
    expect(text).toContain('[White "Carlsen, Magnus"]');
    expect(text).toContain('[Result "1-0"]');
    expect(text).toContain('[Annotator "Me"]');
    await page.getByRole('button', { name: 'Remove Annotator' }).click();
    expect(await pgn(page)).not.toContain('Annotator');
  });
});

test.describe('touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch only');

  test('long-press opens the move menu; long-press on the board draws', async ({ page }) => {
    await openWith(page, GAME);
    await moveButton(page, 'e4').click();
    await longPressDrag(page, 'g1', 'f3');
    expect(await pgn(page)).toContain('1. e4 { [%cal Gg1f3] }');

    const e5 = moveButton(page, 'e5');
    const box = (await e5.boundingBox())!;
    await e5.evaluate(
      async (el, { x, y }) => {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            clientX: x,
            clientY: y,
            pointerType: 'touch',
            bubbles: true,
          }),
        );
        await new Promise((r) => setTimeout(r, 650));
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            clientX: x,
            clientY: y,
            pointerType: 'touch',
            bubbles: true,
          }),
        );
      },
      { x: box.x + 5, y: box.y + 5 },
    );
    await expect(page.getByRole('menuitem', { name: 'Delete from here' })).toBeVisible();
    await expect(currentMove(page)).toHaveText(/e4/); // the long press didn't navigate
  });
});
