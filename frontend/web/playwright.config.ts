// Browser tests (README "Quality": Playwright). They need the server (with DEV_EMAIL_LOG set, so
// the tests can read sign-in codes), PostgreSQL, Valkey and the web app on http://localhost:5173
// (pnpm --filter @arena/web preview after a build). Chrome: the installed Google Chrome, or
// PLAYWRIGHT_CHROME for another path.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.PLAYWRIGHT_CHROME ? undefined : 'chrome',
        launchOptions: process.env.PLAYWRIGHT_CHROME
          ? { executablePath: process.env.PLAYWRIGHT_CHROME }
          : {},
      },
    },
    { name: 'phone', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
});
