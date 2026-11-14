// Smoke test: the built extension loads in Chromium and its service worker runs.
import { expect, test } from './fixtures.ts';

test('the service worker starts', async ({ serviceWorker, extensionId }) => {
  expect(serviceWorker.url()).toBe(`chrome-extension://${extensionId}/background.js`);
  const name = await serviceWorker.evaluate(() => chrome.runtime.getManifest().name);
  expect(name).toBe('Kindly Ghost');
});
