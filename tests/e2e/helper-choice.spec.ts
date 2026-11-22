// Checks the "Try the helper" button with Gemini chosen (task 21.4). context.route() stands in for
// the Gemini API, and the host resolver sends Google's name nowhere, so no request reaches the
// real API. Bundled Chromium has no on-device AI, so a Gemini failure falls back to simple rules.
// Criteria: 7.5, 7.11, 7.14.
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import {
  CLOUD_CONFIRM_LABEL,
  FIELD_LABELS,
  KEY_STATUS,
  MODEL_LABELS,
  MORE_SETTINGS_SUMMARY,
  NEED_KEY_MESSAGE,
  SAVE_KEY_LABEL,
  TEST_HELPER_LABEL,
} from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { ANSWERED_BY_LABELS, ANSWERED_INSTEAD_LABELS } from '../../src/ui/text.ts';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { expect, test } from './fixtures.ts';

test.use({ browserArgs: [`--host-resolver-rules=MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`] });

const KEY = `AIza${'k'.repeat(35)}`;
/** The AI helper is in the closed "More settings" box (task 27.2), so a test opens it with the keyboard-operable summary. */
async function openMoreSettings(page: Page): Promise<void> {
  await page.getByText(MORE_SETTINGS_SUMMARY, { exact: true }).click();
  await expect(page.getByRole('button', { name: TEST_HELPER_LABEL, exact: true })).toBeVisible();
}
const ANSWER = { purpose: 'This page lets you join the library newsletter.', wants: 'It wants your name and email.' };

test('tries the sample with Gemini, then falls back to simple rules when Gemini fails', async ({ context, serviceWorker, page, extensionId }) => {
  let status = 200;
  const keys: (string | undefined)[] = [];
  await context.route(`${GEMINI_ORIGIN}/**`, async (route) => {
    keys.push(route.request().headers()['x-goog-api-key']);
    await route.fulfill(
      status === 200
        ? { json: { responseId: 'stub', candidates: [{ content: { parts: [{ text: JSON.stringify(ANSWER) }] } }] } }
        : { status, body: 'stub failure' },
    );
  });
  await serviceWorker.evaluate(
    (settings) => chrome.storage.local.set({ settings }),
    { ...DEFAULT_SETTINGS, modelLocation: 'cloud' as const, cloudApiKey: KEY },
  );
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  await openMoreSettings(page);
  const tryIt = page.getByRole('button', { name: TEST_HELPER_LABEL, exact: true });
  const result = page.locator('#test-helper-result[role="status"]');

  await tryIt.click();
  await expect(result).toContainText(`${ANSWER.purpose} ${ANSWER.wants}`);
  await expect(result).toContainText(ANSWERED_BY_LABELS.cloud);
  await expect(result).toContainText(/It took \d+\.\d seconds\./);
  await expect(tryIt).toBeEnabled();
  expect(keys).toEqual([KEY]);

  status = 500;
  await tryIt.click();
  // Since task 22.3 the line names why Gemini didn't answer, then the helper used instead.
  await expect(result).toContainText(ANSWERED_INSTEAD_LABELS['local-fallback']);
  await expect(result).not.toContainText(ANSWER.purpose);
  // Gemini retries a failed request (task 23.9), so more than one more request came.
  expect(keys.length).toBeGreaterThan(1);
});

// Task 22.4: the Gemini choice must stay chosen after a reload, in both orders of key and choice.
async function stubGemini(context: BrowserContext): Promise<void> {
  await context.route(`${GEMINI_ORIGIN}/**`, (route) =>
    route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text: JSON.stringify(ANSWER) }] } }] } }),
  );
}

async function expectGeminiKept(page: Page, serviceWorker: Worker): Promise<void> {
  await expect
    .poll(() => serviceWorker.evaluate(async () => ((await chrome.storage.local.get('settings')).settings as { modelLocation?: string } | undefined)?.modelLocation))
    .toBe('cloud');
  await page.reload();
  await openMoreSettings(page);                  // the box is closed again after a reload
  await expect(page.getByRole('radio', { name: MODEL_LABELS.cloud })).toBeChecked();
  await page.getByRole('button', { name: TEST_HELPER_LABEL, exact: true }).click();
  const result = page.locator('#test-helper-result[role="status"]');
  await expect(result).toContainText(ANSWER.purpose);
  await expect(result).toContainText(ANSWERED_BY_LABELS.cloud);
}

test('keeps Gemini chosen after a reload when the key is saved first', async ({ context, serviceWorker, page, extensionId }) => {
  await stubGemini(context);
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  await openMoreSettings(page);
  await page.getByLabel(FIELD_LABELS.cloudApiKey).fill(KEY);
  await page.getByRole('button', { name: SAVE_KEY_LABEL }).click();
  await expect(page.getByText(KEY_STATUS.saved)).toBeVisible();
  await page.getByRole('radio', { name: MODEL_LABELS.cloud }).click();
  await page.getByRole('button', { name: CLOUD_CONFIRM_LABEL }).click();
  await expect(page.getByRole('radio', { name: MODEL_LABELS.cloud })).toBeChecked();
  await expectGeminiKept(page, serviceWorker);
});

test('keeps Gemini chosen after a reload when Gemini is chosen before the key is saved', async ({ context, serviceWorker, page, extensionId }) => {
  await stubGemini(context);
  await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
  await openMoreSettings(page);
  const cloud = page.getByRole('radio', { name: MODEL_LABELS.cloud });
  await cloud.click();
  await page.getByRole('button', { name: CLOUD_CONFIRM_LABEL }).click();
  await expect(page.getByText(NEED_KEY_MESSAGE)).toBeVisible();
  await expect(cloud).not.toBeChecked();
  await page.getByLabel(FIELD_LABELS.cloudApiKey).fill(KEY);
  await page.getByRole('button', { name: SAVE_KEY_LABEL }).click();
  await expect(page.getByText(KEY_STATUS.saved)).toBeVisible();
  // Saving the key finishes the Gemini choice that Confirm already made.
  await expect(cloud).toBeChecked();
  // Choosing Gemini again changes nothing and asks nothing more.
  await cloud.click();
  await expect(page.getByRole('button', { name: CLOUD_CONFIRM_LABEL })).toBeHidden();
  await expect(cloud).toBeChecked();
  await expectGeminiKept(page, serviceWorker);
});
