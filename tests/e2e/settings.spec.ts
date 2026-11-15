// Checks the settings and storage layer against the real chrome APIs. Criteria: 13.2, 13.4.
import { expect, test } from './fixtures.ts';

test('the service worker writes DEFAULT_SETTINGS when the extension is installed', async ({ serviceWorker }) => {
  await expect
    .poll(() => serviceWorker.evaluate(() => chrome.storage.local.get(null)))
    .toMatchObject({ schemaVersion: 1, settings: { offerBudget: 3, quietMode: false, modelLocation: 'on-device' } });
});

test('the service worker answers page-start without the API key or the contacts', async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  const reply: unknown = await page.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'page-start', pageKey: 'https://example.com/', domain: 'example.com' }),
  );
  expect(reply).toMatchObject({ settings: { offerBudget: 3, summonShortcut: expect.any(String) }, closedWarnings: [] });
  expect(reply).not.toHaveProperty('settings.cloudApiKey');
  expect(reply).not.toHaveProperty('settings.caregiver');
});
