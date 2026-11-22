// Presses "Is this safe?" on a fake webmail page with Gemini chosen (task 27.4). context.route()
// stands in for the Gemini API, and the host resolver sends Google's name nowhere, so no request
// reaches the real API. The webmail pages come from tests/scam-pages/ on a local server, under the
// made-up host webmail.test. The Ghost only explains: nothing on the Page changes, and no click,
// input, change, or submit reaches it. The axe test build's open shadow root lets locators reach the bubble.
// Criteria: 6.4, 8.9, 8.10, 5.15, 5.16, 16.10.
import { join } from 'node:path';
import type { BrowserContext, Page, Route } from '@playwright/test';
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { BUTTON_LABELS, SAFETY_NO_SIGNS_SUMMARY, SAFETY_VERDICT_LINES } from '../../src/ui/text.ts';
import { startFixtureServer } from '../support/fixture-server.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, openPanel, pressSummonShortcut } from './ghost-flow.ts';

const WEBMAIL_HOST = 'webmail.test';
const KEY = `AIza${'k'.repeat(35)}`;
const SCAM_PAGES = join(import.meta.dirname, '..', 'scam-pages');
const SAFETY_MARKER = 'know if this page is safe';

test.use({
  extensionDir: AXE_EXTENSION_DIR,
  browserArgs: [`--host-resolver-rules=MAP ${WEBMAIL_HOST} 127.0.0.1, MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`],
});
const withPages = test.extend<object, { scamPort: string }>({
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

const SUMMARY = { purpose: 'This page shows one email.', wants: 'It wants you to read the message.' };
const SCAM_ANSWER = {
  verdict: 'looks-like-a-scam',
  summary: 'This email looks like a scam. Do not pay or click the link. It is OK to ask someone you trust.',
  signs: [
    { sign: 'It asks you to pay with gift cards.', evidence: 'pay with gift cards' },
    { sign: 'It sets a short deadline.', evidence: 'goes back in 24 hours' },
  ],
};
const CALM_ANSWER = {
  verdict: 'looks-ok',
  summary: 'This email looks OK. It is a newsletter from a library. If you are not sure, ask someone you trust.',
  signs: [],
};

/** Answers each Gemini request: the safety check with the given answer, anything else with a summary. Returns the kinds asked. */
async function stubGemini(context: BrowserContext, safety: object): Promise<string[]> {
  const asked: string[] = [];
  await context.route(`${GEMINI_ORIGIN}/**`, async (route: Route) => {
    const isSafety = (route.request().postData() ?? '').includes(SAFETY_MARKER);
    asked.push(isSafety ? 'safety' : 'summary');
    const text = JSON.stringify(isSafety ? safety : SUMMARY);
    await route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text }] } }] } });
  });
  return asked;
}

async function chooseGemini(page: Page, extensionId: string, serviceWorker: Parameters<typeof pressSummonShortcut>[0]): Promise<void> {
  await openPanel(page, extensionId);
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, modelLocation: 'cloud' as const, cloudApiKey: KEY });
}

/** Opens a webmail page, starts watching for events that reach the Page, and opens the bubble. */
async function openMail(context: BrowserContext, serviceWorker: Parameters<typeof pressSummonShortcut>[0], url: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.bringToFront();
  await tab.goto(url);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  await tab.evaluate((host) => {
    const seen: string[] = [];
    (window as unknown as { seenEvents: string[] }).seenEvents = seen;
    for (const type of ['click', 'input', 'change', 'submit']) {
      document.addEventListener(type, (event) => {
        if (!(event.target instanceof Element && event.target.matches(host))) seen.push(type);
      }, true);
    }
  }, GHOST_HOST);
  await pressSummonShortcut(serviceWorker, tab);
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true })).toBeVisible({ timeout: 15_000 });
  return tab;
}

const seenEvents = (tab: Page): Promise<string[]> => tab.evaluate(() => (window as unknown as { seenEvents: string[] }).seenEvents);

withPages('shows a scam verdict with a quoted sign on the scam email, and changes nothing on the Page', async ({ context, page, extensionId, serviceWorker, scamPort }) => {
  const asked = await stubGemini(context, SCAM_ANSWER);
  await chooseGemini(page, extensionId, serviceWorker);
  const tab = await openMail(context, serviceWorker, `http://${WEBMAIL_HOST}:${scamPort}/scam-email.html`);
  const before = await tab.evaluate(() => document.body.outerHTML);
  await tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true }).click();
  await expect(tab.locator('.verdict')).toHaveText(SAFETY_VERDICT_LINES['looks-like-a-scam'], { timeout: 15_000 });
  await expect(tab.locator('ul.signs li').first()).toContainText('"pay with gift cards"');
  await expect(tab.locator('.answered-by')).toContainText('Gemini');
  // The help group is back, with no second "Is this safe?", and "Back" returns to the summary with focus on "Is this safe?".
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true })).toHaveCount(0);
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.askSomeone, exact: true })).toBeVisible();
  await tab.getByRole('button', { name: BUTTON_LABELS.back, exact: true }).click();
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true })).toBeFocused();
  expect(asked).toContain('safety');
  expect(await seenEvents(tab)).toEqual([]);
  expect(await tab.evaluate(() => document.body.outerHTML)).toBe(before);
});

withPages('shows a calm verdict on the newsletter', async ({ context, page, extensionId, serviceWorker, scamPort }) => {
  await stubGemini(context, CALM_ANSWER);
  await chooseGemini(page, extensionId, serviceWorker);
  const tab = await openMail(context, serviceWorker, `http://${WEBMAIL_HOST}:${scamPort}/newsletter-email.html`);
  await tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true }).click();
  await expect(tab.locator('.verdict')).toHaveText(SAFETY_VERDICT_LINES['looks-ok'], { timeout: 15_000 });
  await expect(tab.locator('ul.signs')).toHaveCount(0);
});

withPages('says the no-AI sentence when Gemini is not chosen', async ({ context, page, extensionId, serviceWorker, scamPort }) => {
  await openPanel(page, extensionId);
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, modelLocation: 'on-device' as const });
  const tab = await openMail(context, serviceWorker, `http://${WEBMAIL_HOST}:${scamPort}/scam-email.html`);
  await tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true }).click();
  await expect(tab.locator('.main')).toContainText(SAFETY_NO_SIGNS_SUMMARY, { timeout: 30_000 });
  await expect(tab.locator('.verdict')).toHaveText(SAFETY_VERDICT_LINES['not-sure']);
  expect(await seenEvents(tab)).toEqual([]);
});
