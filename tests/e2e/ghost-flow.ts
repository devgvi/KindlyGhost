// Shared steps for axe.spec.ts and keyboard.spec.ts, which load the axe test build, whose Ghost_UI
// has an open shadow root, so Playwright locators reach inside it.
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect } from './fixtures.ts';

/** The WCAG 2.2 A and AA rule tags (design.md "Accessibility checks"). */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** The Ghost_UI's host: the only popover element that the fixture page has. */
export const GHOST_HOST = 'html > div[popover]';

/** Waits until the install has saved DEFAULT_SETTINGS, on the Caregiver_Panel page. */
export async function openPanel(page: Page, extensionId: string): Promise<void> {
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  await expect
    .poll(() => page.evaluate(async () => (await chrome.storage.local.get('settings')).settings !== undefined))
    .toBe(true);
}

/** Opens the government form in a tab of its own, which becomes the Visible_Page. */
export async function openForm(context: BrowserContext, fixtureOrigin: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.bringToFront();
  await tab.goto(new URL('government-form.html', fixtureOrigin).href);
  return tab;
}

/**
 * Does what the Summon shortcut does. Playwright's key presses reach the Page, not Chrome's own
 * shortcut handling, so this sends the tab the summon message that the service worker sends for
 * the shortcut (src/background/summon.ts).
 */
export async function pressSummonShortcut(serviceWorker: Worker, tab: Page): Promise<void> {
  await serviceWorker.evaluate(async (url) => {
    const found = (await chrome.tabs.query({})).find((each) => each.url === url);
    if (found?.id === undefined) throw new Error('No tab has the form.');
    await chrome.tabs.sendMessage(found.id, { type: 'summon', source: 'shortcut' }, { frameId: 0 });
  }, tab.url());
}
