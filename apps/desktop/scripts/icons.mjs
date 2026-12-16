// Renders icon.svg to a 1024px PNG and generates the app's icons from it (icns, ico, pngs):
//   pnpm --filter @holyoke/desktop icons
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const dir = new URL('../', import.meta.url);
const svg = await readFile(new URL('icon.svg', dir), 'utf8');
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<style>*{margin:0}body{background:transparent}</style>${svg}`);
const png = new URL('src-tauri/icon-1024.png', dir);
await writeFile(png, await page.locator('svg').screenshot({ omitBackground: true }));
await browser.close();
const tauriDir = new URL('src-tauri/', dir).pathname;
execFileSync('pnpm', ['exec', 'tauri', 'icon', png.pathname], { cwd: tauriDir, stdio: 'inherit' });
// (no mobile app)
execFileSync('rm', ['-rf', 'icons/android', 'icons/ios'], { cwd: tauriDir });
