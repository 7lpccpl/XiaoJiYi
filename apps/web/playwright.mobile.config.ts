import { defineConfig, devices } from '@playwright/test';

// An isolated origin keeps UI regression tests away from the user's live Alice data and LAN API.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: './test-results-mobile',
  use: { baseURL: 'http://127.0.0.1:5174' },
  webServer: process.env.ALICE_MOBILE_E2E_EXTERNAL === '1' ? undefined : {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{
    name: 'mobile-chromium',
    use: { ...devices['Desktop Chrome'], channel: process.platform === 'win32' ? 'msedge' : undefined },
  }],
});
