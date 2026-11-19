// The demo flows end to end (design.md "End-to-end tests"; the demo story in the project spec).
// Margaret gets stuck on a government form, accepts the offer, reads the summary, and follows
// Show_Me_Mode to the end. The checkout and the cookie wall with a login show their Safety_Notes.
// Then a lookalike site and a fake tech-support page show their Scam_Warnings, and a real brand
// host shows none. Every page is local, and no flow sends a real form or payment. The axe test
// build has an open shadow root, so locators reach the Ghost_UI. No timing is measured here.
// Criteria: 1.1, 2.1, 4.5, 5.1, 6.6, 8.1, 8.2, 8.3, 9.2, 16.10, 16.11.
import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { ERROR_SETTLE_MS, SAFETY_NOTES, WARNING_TEXT } from '../../src/shared/constants.ts';
import { BUTTON_LABELS, NO_MORE_STEPS_MESSAGE, OFFER_MESSAGE } from '../../src/ui/text.ts';
import { startFixtureServer } from '../support/fixture-server.ts';
import { expect, test as base } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, openForm, openPanel, pressSummonShortcut } from './ghost-flow.ts';

/** A lookalike host, sent to the local server (8.1), and a real brand host (8.2). */
/** Never published: only the local test server serves these pages. */
const SCAM_PAGES = join(import.meta.dirname, '..', 'scam-pages');
const LOOKALIKE_HOST = 'paypa1.com';
const REAL_HOST = 'www.paypal.com';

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

test.use({
  extensionDir: AXE_EXTENSION_DIR,
  browserArgs: [`--host-resolver-rules=MAP ${LOOKALIKE_HOST} 127.0.0.1`],
});

const button = (tab: Page, name: string) => tab.getByRole('button', { name, exact: true });
/** The text as shown, not as copied into the role="status" or role="alert" region with more after it. */
const shows = (tab: Page, text: string) =>
  tab.locator(':not([role="status"]):not([role="alert"]) > p', { hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });

/** Presses the Next_Step_Button until the step's text shows. */
async function nextUntil(tab: Page, text: string): Promise<void> {
  for (let count = 0; count < 8; count++) {
    if (await shows(tab, text).isVisible()) return;
    await button(tab, BUTTON_LABELS.next).click();
  }
  await expect(shows(tab, text)).toBeVisible();
}

/** Opens a page and waits for the content script, which listens once the overlay host is on the Page. */
async function openPage(context: BrowserContext, url: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(url);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  return tab;
}

test('government form: the offer, the summary, and Show_Me_Mode to the end', async ({ context, page, extensionId, fixtureOrigin }) => {
  await openPanel(page, extensionId);
  const tab = await openForm(context, fixtureOrigin);
  // Two tries with empty fields give the same errors twice, Repeated_Errors (1.1).
  await tab.locator('#continue').click();
  await expect(tab.locator('.error-summary')).toBeVisible();
  await tab.waitForTimeout(ERROR_SETTLE_MS + 500);
  await tab.locator('#continue').click();
  await expect(tab.getByText(OFFER_MESSAGE, { exact: true })).toBeVisible({ timeout: 15_000 });
  await button(tab, BUTTON_LABELS.accept).click();
  // The summary, with the Safety_Note for the National Insurance number (4.5, 6.5).
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  await expect(shows(tab, SAFETY_NOTES.sensitive)).toBeVisible();
  // Show_Me_Mode walks every step and ends with the 5.8 message, before "Continue" is pressed.
  await button(tab, BUTTON_LABELS.next).click();
  await expect(button(tab, BUTTON_LABELS.stop)).toBeVisible({ timeout: 15_000 });
  await nextUntil(tab, NO_MORE_STEPS_MESSAGE);
  expect(new URL(tab.url()).search).toBe('');
});

test('shop checkout: the card field step has a Safety_Note', async ({ context, serviceWorker, fixtureOrigin }) => {
  const tab = await openPage(context, new URL('shop-checkout.html', fixtureOrigin).href);
  await pressSummonShortcut(serviceWorker, tab);
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  await button(tab, BUTTON_LABELS.next).click();
  await nextUntil(tab, 'Type your answer in the "Card number" box.');
  // autocomplete="cc-number" makes it a Sensitive_Field, which wins over a Payment_Field.
  await expect(shows(tab, SAFETY_NOTES.sensitive)).toBeVisible();
});

test('cookie wall and login: the first step is "Reject all", and the password gets a Safety_Note', async ({ context, serviceWorker, fixtureOrigin }) => {
  const tab = await openPage(context, new URL('cookie-login.html', fixtureOrigin).href);
  await pressSummonShortcut(serviceWorker, tab);
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  await expect(shows(tab, SAFETY_NOTES.sensitive)).toBeVisible();
  await button(tab, BUTTON_LABELS.next).click();
  await expect(shows(tab, 'Press "Reject all" to close this message.')).toBeVisible({ timeout: 15_000 });
  // The User presses it, and the walk moves on, stopping before "Sign in".
  await tab.locator('#reject-all').click();
  await expect(tab.locator('#cookie-wall')).toBeHidden();
  await expect(shows(tab, 'Press "Reject all" to close this message.')).toBeHidden();
});

test('lookalike site: the warning card and the Ask_Someone_Button preview', async ({ context, scamPort }) => {
  const tab = await openPage(context, `http://${LOOKALIKE_HOST}:${scamPort}/phishing-login.html`);
  await expect(shows(tab, WARNING_TEXT['lookalike-site'].replace('<brand>', 'PayPal'))).toBeVisible();
  await button(tab, BUTTON_LABELS.askSomeone).click();
  await expect(tab.getByText(/It might not be the real PayPal\. Is it OK to go on\?$/)).toBeVisible();
  await expect(button(tab, BUTTON_LABELS.copy)).toBeVisible();
});

test('fake tech-support page: the warning', async ({ context, scamPort }) => {
  const tab = await openPage(context, `http://127.0.0.1:${scamPort}/tech-support.html`);
  await expect(shows(tab, WARNING_TEXT['tech-support'])).toBeVisible({ timeout: 10_000 });
});

test('real brand host: no lookalike-site warning', async ({ context }) => {
  // Chromium's HSTS preload list sends www.paypal.com to https, which the local server does not
  // speak, so the request is answered with the same saved page from tests/scam-pages/.
  await context.route(`https://${REAL_HOST}/**`, (route) => route.fulfill({ path: join(SCAM_PAGES, 'phishing-login.html') }));
  const tab = await openPage(context, `https://${REAL_HOST}/login`);
  await expect(tab.locator('#password')).toBeVisible();
  await tab.waitForTimeout(1_000);
  await expect(tab.getByText('might not be the real')).toHaveCount(0);
});
