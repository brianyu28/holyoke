import { defineConfig, devices } from '@playwright/test';

// Locally, use the installed Chrome instead of downloading Chromium.
const chrome = process.env.CI ? {} : { channel: 'chrome' };

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:5173', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'pnpm --filter @holyoke/web dev',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
    },
    {
      // the production build, for the service worker (pwa.spec.ts)
      command:
        'pnpm --filter @holyoke/web build && pnpm --filter @holyoke/web preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
    },
  ],
  // Each test runs in one browser: Chrome, unless it's about touch (@touch: iPhone) or
  // something Safari does differently (@safari: Safari too).
  projects: [
    {
      name: 'chrome',
      use: { ...devices['Desktop Chrome'], ...chrome },
      testIgnore: /pwa/,
      grepInvert: /@touch/,
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: /pwa/, grep: /@safari/ },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, testIgnore: /pwa/, grep: /@touch/ },
    {
      name: 'pwa',
      testMatch: /pwa\.spec/,
      use: { ...devices['Desktop Chrome'], ...chrome, baseURL: 'http://localhost:4173' },
    },
  ],
});
