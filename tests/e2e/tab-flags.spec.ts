// Checks in Chromium how the service worker keeps a tab's typing flag across navigations
// (design.md "Interruption_Governor", per-tab flags). Chrome reports the loading status for a
// same-document navigation too, so the flag must stay then, and go when the tab moves to a page
// that has no content script. Criteria: 3.4, 3.9.
import type { Worker } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/** The typing flag of each TabRecord in chrome.storage.session. */
function typingFlags(serviceWorker: Worker): Promise<boolean[]> {
  return serviceWorker.evaluate(async () => {
    const { tabs = {} } = await chrome.storage.session.get<{ tabs?: Record<string, { typing: boolean }> }>('tabs');
    return Object.values(tabs).map(({ typing }) => typing);
  });
}

test("keeps a tab's typing flag through a same-document navigation, and clears it on a chrome:// page", async ({
  page,
  serviceWorker,
  fixtureOrigin,
}) => {
  await page.goto(new URL('government-form.html', fixtureOrigin).href);
  await expect.poll(() => typingFlags(serviceWorker)).toEqual([false]);
  await page.locator('#full-name').pressSequentially('11');
  await expect.poll(() => typingFlags(serviceWorker)).toEqual([true]);
  // Well inside TYPING_WINDOW_MS of the last key, so only a wrong clear could turn the flag off.
  await page.evaluate(() => history.pushState(null, '', `${location.pathname}/step-2`));
  await page.waitForTimeout(1_000);
  expect(await typingFlags(serviceWorker)).toEqual([true]);
  // The old document's typing timer ends with it, so without the loading check the flag would stay.
  await page.goto('chrome://version');
  await expect.poll(() => typingFlags(serviceWorker)).toEqual([false]);
});
