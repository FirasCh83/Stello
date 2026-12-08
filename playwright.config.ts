import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const installed = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export default defineConfig({
  testDir: 'tests/browser',
  timeout: 75000,
  expect: { timeout: 10000 },
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    actionTimeout: 12000,
    baseURL: process.env.APP_ORIGIN,
    headless: true,
    viewport: { width: 1280, height: 850 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.CHROME_PATH || (existsSync(installed) ? installed : undefined),
    },
  },
  webServer: [
    {
      command: 'node --import tsx tests/support/browser-server.ts',
      url: process.env.API_PROXY + '/api/health/ready',
      reuseExistingServer: false,
      timeout: 30000,
    },
    {
      command: `node node_modules/vite/bin/vite.js preview client --outDir "${process.env.TEST_WEB_DIST}" --host 127.0.0.1 --strictPort --config client/vite.config.ts --port ${process.env.TEST_WEB_PORT}`,
      url: process.env.APP_ORIGIN!,
      reuseExistingServer: false,
      timeout: 35000,
    },
  ],
});
