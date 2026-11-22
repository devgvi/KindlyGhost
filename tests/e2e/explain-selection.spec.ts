// Asks the Ghost about selected words with Gemini chosen (task 27.5). Playwright cannot click Chrome's
// own context menu, so the test fires the service worker's own contextMenus.onClicked listeners, the
// same handler that a click on "Ask the Ghost about this" runs. context.route() stands in for the
// Gemini API, and the host resolver sends Google's name nowhere, so no request reaches the real API.
// The axe test build's open shadow root lets locators reach the bubble. Criteria: 4.1, 6.2, 6.4, 14.2.
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { EXPLAIN_QUESTION, SELECT_FIRST_MESSAGE } from '../../src/ui/text.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { openPanel } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR, browserArgs: [`--host-resolver-rules=MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`] });

const KEY = `AIza${'k'.repeat(35)}`;
const PARAGRAPH = 'Your winter fuel payment will be paid automatically unless you opt out before the deadline.';
const ANSWER = { evidence: 'winter fuel payment will be paid automatically', answer: 'It means you get the money without asking, unless you say no in time.' };

test('explains the selected paragraph from the menu action, and says to select words when there are none', async ({ context, page, extensionId, serviceWorker, fixtureOrigin }) => {
  const bodies: string[] = [];
  await context.route(`${GEMINI_ORIGIN}/**`, async (route) => {
    bodies.push(route.request().postData() ?? '');
    await route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text: JSON.stringify(ANSWER) }] } }] } });
  });
  await openPanel(page, extensionId);
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, modelLocation: 'cloud' as const, cloudApiKey: KEY });
  const tab = await context.newPage();
  await tab.bringToFront();
  await tab.goto(new URL('explain-selection.html', fixtureOrigin).href);

  // The menu click runs the service worker's own listeners with the selected text, as Chrome gives it.
  const clickMenu = async (selectionText: string): Promise<void> => {
    await serviceWorker.evaluate(
      async ({ url, text }) => {
        const found = (await chrome.tabs.query({})).find((each) => each.url === url);
        if (found === undefined) throw new Error('No tab has the letter.');
        (chrome.contextMenus.onClicked as unknown as { dispatch(info: object, tab: chrome.tabs.Tab): void }).dispatch({ menuItemId: 'ask-ghost-selection', selectionText: text }, found);
      },
      { url: tab.url(), text: selectionText },
    );
  };

  // No words are selected, so the bubble says to select some, and nothing goes to Gemini.
  await clickMenu('');
  await expect(tab.getByText(SELECT_FIRST_MESSAGE).first()).toBeVisible({ timeout: 15_000 });
  expect(bodies).toEqual([]);

  // A selected paragraph gets the question "What does this mean?" and an answer in the bubble.
  await tab.locator('#letter').selectText();
  const selected = await tab.evaluate(() => window.getSelection()?.toString() ?? '');
  expect(selected).toBe(PARAGRAPH);
  await clickMenu(selected);
  await expect(tab.getByText(ANSWER.answer).first()).toBeVisible({ timeout: 15_000 });
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain(EXPLAIN_QUESTION);
  expect(bodies[0]).toContain(PARAGRAPH);
  // The words are not saved: no storage area holds them.
  const stored = await serviceWorker.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]));
  expect(stored).not.toContain('winter fuel');
});
