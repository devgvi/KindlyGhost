// Asks the Ghost a typed question with Gemini chosen (task 23.4). context.route() stands in for
// the Gemini API, and the host resolver sends Google's name nowhere, so no request reaches the
// real API. The axe test build's open shadow root lets locators reach the "Ask me" box and the
// Spotlight. The Ghost only points: no click, input, or change reaches the Page, and no value changes.
// Criteria: 5.2, 5.15, 5.16, 16.10.
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { ASK_LABEL } from '../../src/ui/text.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, openForm, openPanel, pressSummonShortcut } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR, browserArgs: [`--host-resolver-rules=MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`] });

const KEY = `AIza${'k'.repeat(35)}`;
const QUESTION = 'Where do I put my postcode?';
const SUMMARY = { purpose: 'This page asks for your details for a bus pass.', wants: 'It wants your name, your number, and your postcode.' };
const ANSWER = { answer: 'Type your postcode in the "Postcode" box.', target: '#postcode' };

test('answers a typed question and puts the Spotlight on the postcode box without touching the Page', async ({
  context,
  page,
  extensionId,
  serviceWorker,
  fixtureOrigin,
}) => {
  const asked: string[] = [];
  await context.route(`${GEMINI_ORIGIN}/**`, async (route) => {
    const body = route.request().postData() ?? '';
    const isQuestion = body.includes(QUESTION);
    asked.push(isQuestion ? 'question' : 'summary');
    const text = JSON.stringify(isQuestion ? ANSWER : SUMMARY);
    await route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text }] } }] } });
  });
  await openPanel(page, extensionId);
  await serviceWorker.evaluate(
    (settings) => chrome.storage.local.set({ settings }),
    { ...DEFAULT_SETTINGS, modelLocation: 'cloud' as const, cloudApiKey: KEY },
  );
  const tab = await openForm(context, fixtureOrigin);

  // Every click, input, change, and submit that reaches the Page outside the Ghost_UI.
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
  const box = tab.getByLabel(ASK_LABEL, { exact: true });
  await expect(box).toBeVisible({ timeout: 15_000 });
  await box.fill(QUESTION);
  await box.press('Enter');

  // The bubble shows the answer, and the status region reads it out too.
  await expect(tab.getByText(ANSWER.answer).first()).toBeVisible({ timeout: 15_000 });
  expect(asked).toEqual(['summary', 'question']);

  // The Spotlight is shown and surrounds the postcode box.
  const spotlight = tab.locator('.spotlight');
  await expect(spotlight).toBeVisible();
  const spot = await spotlight.boundingBox();
  const field = await tab.locator('#postcode').boundingBox();
  if (spot === null || field === null) throw new Error('The Spotlight or the postcode box has no box.');
  expect(spot.x).toBeLessThanOrEqual(field.x);
  expect(spot.y).toBeLessThanOrEqual(field.y);
  expect(spot.x + spot.width).toBeGreaterThanOrEqual(field.x + field.width);
  expect(spot.y + spot.height).toBeGreaterThanOrEqual(field.y + field.height);

  // Nothing was clicked, typed, or changed on the Page.
  expect(await tab.evaluate(() => (window as unknown as { seenEvents: string[] }).seenEvents)).toEqual([]);
  const values = await tab.locator('#details-form input').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  expect(values).toEqual(['', '', '']);
});
