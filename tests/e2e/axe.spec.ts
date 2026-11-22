// Scans the Ghost_UI and the Caregiver_Panel with axe-core and the WCAG 2.2 A and AA rule tags, in
// the axe test build, whose shadow root is open (design.md "Accessibility checks"). The Ghost_UI is
// judged only on what it adds to the Page, so its scans include only the overlay host. This run
// covers the corner button, the offer, the Page_Summary, one Show_Me_Mode step with the Spotlight, and the settings
// page with "More settings" closed and open, and every step of the first-run welcome, at Text_Size 100%. axe can't work out the contrast of text in the top layer over a Page,
// so it reports the bubble's color-contrast as incomplete; overlay.spec.ts measures that contrast.
// Criteria: 14.1, 14.5, 16.6.
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { MORE_SETTINGS_SUMMARY, REMOVE_DETAILS_LABEL, SECTION_TITLES, WELCOME_NEXT_LABEL, WELCOME_STEP_TITLES } from '../../src/panel/text.ts';
import { ERROR_SETTLE_MS } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { BUTTON_LABELS, CORNER_BUTTON_NAME, OFFER_MESSAGE, SAFETY_WAITING_MESSAGE } from '../../src/ui/text.ts';
import { startFixtureServer } from '../support/fixture-server.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, WCAG_TAGS, openForm, openPanel, pressSummonShortcut } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR, browserArgs: [`--host-resolver-rules=MAP webmail.test 127.0.0.1, MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`] });

/** The rule ids and targets of the axe violations, so a failure shows what to fix. */
async function violations(page: Page, include?: string): Promise<{ id: string; targets: string[] }[]> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (include !== undefined) builder.include(include);
  const { violations: found, passes } = await builder.analyze();
  // Each bubble state has buttons, and the settings page has labelled fields, so a scan that
  // checked none of them never reached inside the shadow root or the page.
  expect(passes.map(({ id }) => id)).toContain(include === undefined ? 'label' : 'button-name');
  return found.map(({ id, nodes }) => ({ id, targets: nodes.map((node) => JSON.stringify(node.target)) }));
}

test('the offer, the Page_Summary, a Show_Me_Mode step, and the settings page have no axe violations', async ({
  context,
  page,
  extensionId,
  fixtureOrigin,
}) => {
  await openPanel(page, extensionId);
  const tab = await openForm(context, fixtureOrigin);

  // The small Ghost button in the corner (task 27.1) is there from the start, before any bubble.
  await expect(tab.getByRole('button', { name: CORNER_BUTTON_NAME })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'corner button').toEqual([]);

  // An empty form sent twice shows the same errors again, Repeated_Errors enough for an offer.
  await tab.click('#continue');
  await tab.waitForTimeout(ERROR_SETTLE_MS + 500);
  await tab.click('#continue');
  await expect(tab.getByText(OFFER_MESSAGE, { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'offer').toEqual([]);

  await tab.getByRole('button', { name: BUTTON_LABELS.accept }).click();
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.next })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'summary').toEqual([]);

  await tab.getByRole('button', { name: BUTTON_LABELS.next }).click();
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.stop })).toBeVisible({ timeout: 15_000 });
  expect(await violations(tab, GHOST_HOST), 'step').toEqual([]);

  await page.bringToFront();
  expect(await violations(page), 'settings page, More settings closed').toEqual([]);
  // The advanced part is scanned too, with "More settings" open (task 27.2).
  await page.getByText(MORE_SETTINGS_SUMMARY, { exact: true }).click();
  await expect(page.locator('#setting-cloudApiKey')).toBeVisible();
  expect(await violations(page), 'settings page, More settings open').toEqual([]);
});

test('each step of the first-run welcome has no axe violations (task 27.3)', async ({ page, extensionId }) => {
  await page.goto(`chrome-extension://${extensionId}/panel/index.html?welcome=1`);
  const welcome = page.locator('#welcome');
  await expect(welcome).toBeVisible();
  for (let step = 1; step <= 5; step += 1) {
    await expect(welcome.getByRole('heading', { level: 3, name: WELCOME_STEP_TITLES[step - 1] })).toBeVisible();
    expect(await violations(page), `welcome step ${step}`).toEqual([]);
    await welcome.getByRole('button', { name: WELCOME_NEXT_LABEL, exact: true }).click();
  }
  await expect(welcome.getByRole('heading', { level: 3 })).toHaveCount(1);
  expect(await violations(page), 'welcome, last panel').toEqual([]);
});

test('the "Is this safe?" bubble, waiting and with its verdict and signs, has no axe violations (task 27.4)', async ({ context, page, extensionId, serviceWorker }) => {
  const answer = {
    verdict: 'looks-like-a-scam',
    summary: 'This email looks like a scam. Do not pay or click the link. It is OK to ask someone you trust.',
    signs: [{ sign: 'It asks you to pay with gift cards.', evidence: 'pay with gift cards' }],
  };
  // The safety answer waits until the waiting state (the thinking Ghost) has been scanned (task 27.7).
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route(`${GEMINI_ORIGIN}/**`, async (route) => {
    if ((route.request().postData() ?? '').includes('know if this page is safe')) await gate;
    const text = JSON.stringify((route.request().postData() ?? '').includes('know if this page is safe') ? answer : { purpose: 'This page shows one email.', wants: 'It wants you to read it.' });
    await route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text }] } }] } });
  });
  await openPanel(page, extensionId);
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, modelLocation: 'cloud' as const, talkToMe: true, cloudApiKey: `AIza${'k'.repeat(35)}` });
  const server = await startFixtureServer(0, join(import.meta.dirname, '..', 'scam-pages'));
  try {
    const tab = await context.newPage();
    await tab.bringToFront();
    await tab.goto(`http://webmail.test:${new URL(server.origin).port}/scam-email.html`);
    await expect(tab.locator(GHOST_HOST)).toBeAttached();
    await pressSummonShortcut(serviceWorker, tab);
    await expect(tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true })).toBeVisible({ timeout: 15_000 });
    // The microphone button, with its icon and its visible label (task 27.7).
    await expect(tab.getByRole('button', { name: BUTTON_LABELS.talk, exact: true })).toBeVisible();
    expect(await violations(tab, GHOST_HOST), 'summary with "Is this safe?" and the microphone button').toEqual([]);
    await tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true }).click();
    await expect(tab.getByText(SAFETY_WAITING_MESSAGE, { exact: true }).first()).toBeVisible();
    expect(await violations(tab, GHOST_HOST), 'safety waiting, with the thinking Ghost').toEqual([]);
    release();
    await expect(tab.locator('.verdict')).toBeVisible({ timeout: 15_000 });
    await expect(tab.locator('ul.signs li')).toHaveCount(1);
    expect(await violations(tab, GHOST_HOST), 'safety, with the careful Ghost').toEqual([]);
  } finally {
    await server.close();
  }
});
test('the "My details" section and its confirmation have no axe violations (task 27.6)', async ({ page, extensionId, serviceWorker }) => {
  await openPanel(page, extensionId);
  const myDetails = { fullName: 'Sam Lee', street: '1 High Street', city: 'Leeds', postcode: 'SW1A 1AA', phone: '020 7946 0958', email: 'sam@example.com' };
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, myDetails });
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: SECTION_TITLES.details })).toBeVisible();
  await expect(page.getByLabel('Your postcode')).toHaveValue('SW1A 1AA');
  expect(await violations(page), 'settings page with My details').toEqual([]);
  await page.getByRole('button', { name: REMOVE_DETAILS_LABEL }).click();
  await expect(page.locator('#remove-details-dialog')).toBeVisible();
  expect(await violations(page, '#remove-details-dialog'), 'remove details dialog').toEqual([]);
});
