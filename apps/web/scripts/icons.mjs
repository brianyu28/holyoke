// Renders public/icon.svg to the PNG app icons (run after changing the icon):
//   pnpm --filter @holyoke/web icons
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const pub = new URL('../public/', import.meta.url);
const svg = await readFile(new URL('icon.svg', pub), 'utf8');
const sizes = { 'icon-192.png': 192, 'icon-512.png': 512, 'apple-touch-icon.png': 180 };

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const page = await browser.newPage();
for (const [name, size] of Object.entries(sizes)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await writeFile(new URL(name, pub), await page.locator('svg').screenshot());
  console.log(name);
}
await browser.close();
