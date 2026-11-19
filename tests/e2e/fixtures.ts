import { chromium, test as base, type BrowserContext, type Worker } from '@playwright/test';
import { startFixtureServer } from '../support/fixture-server.ts';
import { EXTENSION_DIR } from './global-setup.ts';

interface ExtensionFixtures {
  /** The built extension to load: EXTENSION_DIR, or AXE_EXTENSION_DIR with test.use(). */
  extensionDir: string;
  /** Extra Chromium flags, such as --host-resolver-rules, set with test.use(). */
  browserArgs: string[];
  context: BrowserContext;
  serviceWorker: Worker;
  extensionId: string;
}

interface ServerFixtures {
  /**
   * The origin of a local server for the fixture pages in tests/fixtures/, such as
   * http://127.0.0.1:53124, so no test loads a Page from the network. Each worker has its own.
   */
  fixtureOrigin: string;
}

/**
 * Loads the built extension into Playwright's bundled Chromium, with a fresh profile for
 * each test. Branded Google Chrome no longer loads unpacked extensions from the command line.
 */
export const test = base.extend<ExtensionFixtures, ServerFixtures>({
  fixtureOrigin: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture dependencies from this pattern.
    async ({}, use) => {
      const server = await startFixtureServer();
      await use(server.origin);
      await server.close();
    },
    { scope: 'worker' },
  ],
  extensionDir: [EXTENSION_DIR, { option: true }],
  browserArgs: [[], { option: true }],
  context: async ({ extensionDir, browserArgs }, use) => {
    const context = await chromium.launchPersistentContext('', {
      // The full Chromium build, which runs extensions in headless mode.
      channel: 'chromium',
      args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`, ...browserArgs],
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    await use(context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker')));
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },
});

export const expect = test.expect;
