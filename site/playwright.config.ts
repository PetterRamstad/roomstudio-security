import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the built site, served by `vite preview` under the GitHub
// Pages base path, so a wrong asset path fails here. `npm run e2e` rebuilds first (the
// pree2e script), so it never tests a stale dist; CI runs the same script.
const BASE = '/roomstudio-security/';
const PORT = 4173;

// CI uses Playwright's bundled Chromium. Where its download is blocked, set
// PLAYWRIGHT_CHROME=1 to drive the system Chrome instead.
const executablePath = process.env.PLAYWRIGHT_CHROME ? '/usr/bin/google-chrome' : undefined;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}${BASE}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          executablePath,
          // Software WebGL, so the background renders the same way on machines without a GPU.
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
      },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort --base ${BASE}`,
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
