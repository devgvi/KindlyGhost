// The three rule-based scam warnings (task 27.8) end to end: a made-up gift-card scam page shows
// the payment warning and the code warning, even in Quiet_Mode, and the shop checkout and a bank
// page where the reader types a code show none. Every page is local, and the Ghost only warns.
// The axe test build has an open shadow root, so locators reach the Ghost_UI.
// Criteria: 11.2, 11.4, 11.9, 11.10, 8.16, 16.11.
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { WARNING_TEXT } from '../../src/shared/constants.ts';
import { startFixtureServer } from '../support/fixture-server.ts';
import { expect, test as base } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, openPanel } from './ghost-flow.ts';

/** Never published: only the local test server serves these pages. */
const SCAM_PAGES = join(import.meta.dirname, '..', 'scam-pages');
const test = base.extend<object, { scamPort: string }>({
  scamPort: [
    // eslint-disable-next-line no-empty-pattern -- Playwright reads fixture dependencies from this pattern.
    async ({}, use) => {
      const server = await startFixtureServer(0, SCAM_PAGES);
      await use(new URL(server.origin).port);
      await server.close();
    },
    { scope: 'worker' },
  ],
});
test.use({ extensionDir: AXE_EXTENSION_DIR });

const PAYMENT_TEXT = WARNING_TEXT['scam-payment'].replace('<method>', 'gift cards');
const CODE_TEXT = WARNING_TEXT['one-time-code'];
/** The text as shown, not as copied into the role="status" or role="alert" region with more after it. */
const shows = (tab: Page, text: string) =>
  tab.locator(':not([role="status"]):not([role="alert"]) > p', { hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });
/** Any of the three cards' own words. */
const anyRuleCard = (tab: Page) => tab.getByText(/Real shops rarely do|Your bank will never ask you for this code|trying to rush you/);

/** Opens a page and waits for the content script, which puts the overlay host on the Page. */
async function openPage(context: BrowserContext, url: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(url);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  return tab;
}

test('a gift-card scam page shows the payment warning and the code warning', async ({ context, scamPort }) => {
  const tab = await openPage(context, `http://127.0.0.1:${scamPort}/gift-card-scam.html`);
  await expect(shows(tab, PAYMENT_TEXT)).toBeVisible({ timeout: 10_000 });
  await expect(shows(tab, CODE_TEXT)).toBeVisible();
  await expect(tab.getByRole('button', { name: 'Ask someone I trust', exact: true })).toHaveCount(2);
});

test('the shop checkout and a bank page that asks for a code in the page show no rule warning', async ({ context, fixtureOrigin }) => {
  for (const name of ['shop-checkout.html', 'bank-code-entry.html']) {
    const tab = await openPage(context, new URL(name, fixtureOrigin).href);
    await tab.waitForTimeout(1_500);
    await expect(anyRuleCard(tab), name).toHaveCount(0);
  }
});

test('Quiet_Mode does not hide the warning', async ({ context, extensionId, scamPort }) => {
  const panel = await context.newPage();
  await openPanel(panel, extensionId);
  await panel.evaluate(async () => {
    const { settings } = await chrome.storage.local.get<{ settings: object }>('settings');
    await chrome.storage.local.set({ settings: { ...settings, quietMode: true } });
  });
  const tab = await openPage(context, `http://127.0.0.1:${scamPort}/gift-card-scam.html`);
  await expect(shows(tab, PAYMENT_TEXT)).toBeVisible({ timeout: 10_000 });
});
