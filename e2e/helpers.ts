import type { Page } from '@playwright/test';

declare global {
  interface Window {
    __holyoke?: { loadPgn: (pgn: string) => Promise<void>; pgn: () => string };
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

/** A move in the move list, by SAN (exact match on the move text, ignoring the number). */
export const moveButton = (page: Page, san: string) =>
  page
    .getByLabel('Move list')
    .getByRole('button')
    .filter({ hasText: new RegExp(`(^|\\.)${san.replace(/[+]/g, '\\+')}[!?]*$`) });

/** A right-button drag (draws an arrow, or a circle when from = to). */
export async function rightDrag(page: Page, from: string, to: string, modifiers: string[] = []) {
  const a = await squareCenter(page, from);
  const b = await squareCenter(page, to);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  for (const m of modifiers) await page.keyboard.up(m);
}

/** A touch long-press on `from`, then a drag to `to` (draws an arrow). */
export async function longPressDrag(page: Page, from: string, to: string) {
  const a = await squareCenter(page, from);
  const b = await squareCenter(page, to);
  await board(page).evaluate(
    async (svg, [p, q]) => {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const fire = (type: string, x: number, y: number) =>
        svg.dispatchEvent(
          new PointerEvent(type, {
            clientX: x,
            clientY: y,
            pointerId: 2,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
          }),
        );
      fire('pointerdown', p.x, p.y);
      await wait(600);
      for (let i = 1; i <= 4; i++) {
        fire('pointermove', p.x + ((q.x - p.x) * i) / 4, p.y + ((q.y - p.y) * i) / 4);
        await wait(20);
      }
      fire('pointerup', q.x, q.y);
    },
    [a, b] as const,
  );
}
