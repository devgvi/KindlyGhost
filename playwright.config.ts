import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './tests/e2e/global-setup.ts',
  // Each test starts its own Chromium with the extension. More of them at once starve each other
  // of CPU, so a test can stall until Chrome closes it.
  workers: 3,
  // A stalled test fails in a minute. The session replays set their own, longer limit.
  timeout: 60_000,
});
