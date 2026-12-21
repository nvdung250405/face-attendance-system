import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright Live E2E Configuration for FAS Web Portal (0 Mock API).
 * Runs directly against live Nginx/Backend stack (BASE_URL, e.g. http://fas-web or http://localhost:3000).
 */
const isCI = !!process.env.CI;
const baseURL = process.env.BASE_URL || 'http://localhost:3000';

export default defineConfig({
  testDir: './e2e-live',
  testMatch: /.*\.spec\.ts/,
  timeout: 45 * 1000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  workers: 1,
  reporter: [
    ['list'],
    ['json', { outputFile: '../reports/web-portal/live-results.json' }],
  ],
  outputDir: '../reports/web-portal/test-results',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Ho_Chi_Minh',
    locale: 'vi-VN',
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1920, height: 1080 },
      },
    },
  ],
});
