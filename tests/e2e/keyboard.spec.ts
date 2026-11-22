// A keyboard-only pass through the offer, the Page_Summary, and Show_Me_Mode, in the axe test
// build, so locators can tell which control in the open shadow root has focus. The User uses only
// Tab, Enter, Esc, and the Summon shortcut. The offer never takes focus, the shortcut moves focus
// to it, and focus goes back to the Page element that had it when the bubble closes.
// A second test covers the small Ghost button in the corner (task 27.1).
// Criteria: 3.10, 14.2, 14.8, 14.13, 16.12.
import { ERROR_SETTLE_MS } from '../../src/shared/constants.ts';
import { ASK_LABEL, BUTTON_LABELS, CORNER_BUTTON_NAME, OFFER_MESSAGE } from '../../src/ui/text.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { openForm, openPanel, pressSummonShortcut } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR });

test('the User goes through the offer, the summary, and Show_Me_Mode with keys only, and focus comes back on close', async ({
  context,
  page,
  extensionId,
  serviceWorker,
  fixtureOrigin,
}) => {
  await openPanel(page, extensionId);
  const tab = await openForm(context, fixtureOrigin);

  // Tab to the first field and send the empty form with Enter, twice. Each time the form moves
  // focus to its error summary, which has a link for each of the three fields. The same errors
  // again are Repeated_Errors, enough for an offer.
  const fullName = tab.locator('#full-name');
  const errorSummary = tab.locator('.error-summary');
  await tab.keyboard.press('Tab');
  await expect(fullName).toBeFocused();
  await tab.keyboard.press('Enter');
  await expect(errorSummary).toBeFocused();
  await tab.waitForTimeout(ERROR_SETTLE_MS + 500);
  for (let count = 0; count < 4; count++) await tab.keyboard.press('Tab');
  await expect(fullName).toBeFocused();
  await tab.keyboard.press('Enter');
  await expect(errorSummary).toBeFocused();

  // The offer appears without taking focus (3.10), and the shortcut moves focus to it (14.8).
  await expect(tab.getByText(OFFER_MESSAGE, { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(errorSummary).toBeFocused();
  await pressSummonShortcut(serviceWorker, tab);
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.accept })).toBeFocused();

  // Enter accepts, and the Page_Summary comes with its question group and its buttons in the Tab
  // order (task 24.10, 26.1): the box, Send, "Is this safe?" (task 27.4), "Ask someone I trust", then the Next_Step_Button.
  await tab.keyboard.press('Enter');
  const next = tab.getByRole('button', { name: BUTTON_LABELS.next });
  await expect(next).toBeVisible({ timeout: 15_000 });
  // A main part that scrolls by itself is the first Tab stop, so its text can be scrolled with the keys.
  await tab.keyboard.press('Tab');
  const box = tab.getByRole('textbox', { name: ASK_LABEL });
  if (!(await box.evaluate((node) => node.getRootNode() instanceof ShadowRoot && (node.getRootNode() as ShadowRoot).activeElement === node))) await tab.keyboard.press('Tab');
  await expect(box).toBeFocused();
  await tab.keyboard.press('Tab');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.send, exact: true })).toBeFocused();
  await tab.keyboard.press('Tab');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.safe, exact: true })).toBeFocused();
  await tab.keyboard.press('Tab');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.askSomeone })).toBeFocused();
  await tab.keyboard.press('Tab');
  await expect(next).toBeFocused();

  // Enter starts Show_Me_Mode, and its first step shows the Stop button.
  await tab.keyboard.press('Enter');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.stop })).toBeVisible({ timeout: 15_000 });

  // Esc closes the bubble, and focus goes back to the error summary (14.13).
  await tab.keyboard.press('Escape');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.stop })).toBeHidden();
  await expect(errorSummary).toBeFocused();
});

test('Tab reaches the corner button last, Enter and Space press it, focus goes into the bubble, and Esc brings focus back to it', async ({
  context,
  page,
  extensionId,
  fixtureOrigin,
}) => {
  await openPanel(page, extensionId);
  const tab = await openForm(context, fixtureOrigin);
  const corner = tab.getByRole('button', { name: CORNER_BUTTON_NAME });
  await expect(corner).toBeVisible({ timeout: 15_000 });

  // It is the last focusable part of the Ghost_UI, and it comes after every control of the Page.
  expect(
    await corner.evaluate((node) => {
      const stops = [...(node.getRootNode() as ShadowRoot).querySelectorAll('button, input, a[href], [tabindex]')];
      return stops.at(-1) === node;
    }),
  ).toBe(true);
  await tab.locator('#continue').focus();
  for (let count = 0; count < 10 && !(await corner.evaluate((node) => (node.getRootNode() as ShadowRoot).activeElement === node)); count++) {
    await tab.keyboard.press('Tab');
  }
  await expect(corner).toBeFocused();

  // Enter presses it. Focus goes into the bubble, and the button hides while the bubble is shown.
  const inBubble = (): Promise<boolean> => tab.evaluate(() => (document.querySelector('html > div[popover]')?.shadowRoot?.activeElement?.closest('.bubble') ?? null) !== null);
  await tab.keyboard.press('Enter');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.next })).toBeVisible({ timeout: 15_000 });
  await expect(corner).toBeHidden();
  expect(await inBubble()).toBe(true);

  // Esc closes the bubble, and focus goes back to the button (14.13). Space presses it again.
  await tab.keyboard.press('Escape');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.next })).toBeHidden();
  await expect(corner).toBeFocused();
  await tab.keyboard.press(' ');
  await expect(tab.getByRole('button', { name: BUTTON_LABELS.next })).toBeVisible({ timeout: 15_000 });
  expect(await inBubble()).toBe(true);
});
