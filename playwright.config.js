import { defineConfig, chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const baseURL = 'http://127.0.0.1:4173/doc-care-platform/';

export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.js',
  outputDir: 'test-results',
  reporter: 'list',
  workers: 2,
  use: {
    baseURL,
    channel: existsSync(chromium.executablePath()) ? undefined : 'chrome',
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Shanghai',
    actionTimeout: 6000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort --base /doc-care-platform/',
    url: baseURL,
    reuseExistingServer: false,
  },
});
