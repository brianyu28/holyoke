import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __holyoke?: { loadPgn: (pgn: string) => void };
  }
}

/** Open the app with a game loaded (uses the dev-only test hook). */
export async function openWith(page: Page, pgn: string) {
  await page.goto('/');
  await page.waitForFunction(() => !!window.__holyoke);
  await page.evaluate((p) => window.__holyoke!.loadPgn(p), pgn);
}

export const board = (page: Page) => page.getByRole('application', { name: 'Chess board' });

/** Center of a square in page coordinates (board shown from white's side). */
export async function squareCenter(page: Page, square: string) {
  const box = (await board(page).boundingBox())!;
  const size = box.width / 8;
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return { x: box.x + (file + 0.5) * size, y: box.y + (7 - rank + 0.5) * size };
}

export async function drag(page: Page, from: string, to: string) {
  const a = await squareCenter(page, from);
  const b = await squareCenter(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

export async function click(page: Page, square: string) {
  const p = await squareCenter(page, square);
  await page.mouse.click(p.x, p.y);
}

/** A touch-style drag (pointerType "touch"), with a frame between events like a real finger. */
export async function touchDrag(page: Page, from: string, to: string) {
  const a = await squareCenter(page, from);
  const b = await squareCenter(page, to);
  await board(page).evaluate(
    async (svg, [p, q]) => {
      const tick = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      const fire = (type: string, x: number, y: number) =>
        svg.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: y,
            pointerId: 1,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
          }),
        );
      fire('pointerdown', p.x, p.y);
      await tick();
      for (let i = 1; i <= 6; i++) {
        fire('pointermove', p.x + ((q.x - p.x) * i) / 6, p.y + ((q.y - p.y) * i) / 6);
        await tick();
      }
      fire('pointerup', q.x, q.y);
    },
    [a, b] as const,
  );
}

/** Text of the current move in the move display. */
export const currentMove = (page: Page) => page.locator('[data-current]');
