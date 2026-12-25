import { defineConfig } from '@playwright/test';

// Runs against scripts/serve.mjs (the real worker plus an ASSETS emulation), which binds 127.0.0.1.
// Use: sh scripts/e2e-docker.sh -c website/playwright.config.ts
export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: 'http://127.0.0.1:4174' },
  webServer: {
    command: 'node scripts/build.mjs && node scripts/serve.mjs --port 4174',
    url: 'http://127.0.0.1:4174/',
    reuseExistingServer: false,
  },
  reporter: [['list']],
});
