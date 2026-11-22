// Checks in Chromium that the Speech_Bubble keeps its first text line in view with the question
// box and the buttons under it (task 26.1). The bubble has a main part for the text and a lower
// part for the question group and the buttons, and only the lower part scrolls. The tests use the
// axe test build, whose shadow root is open, and no AI: the steps come from the rule-based helper.
// Task 26.4 adds the summary, an answer with an error explanation, and the message preview at
// 1280 by 720 and 1024 by 600, with the recorded Gemini answers standing in for the real one.
// Criteria: 8.12, 9.2, 14.2, 14.6.
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from '@playwright/test';
import { GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { MAX_COVER_FRACTION, SAFETY_NOTES } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { BUTTON_LABELS } from '../../src/ui/text.ts';
import { stubAnswer } from '../../tools/demo-answers.ts';
import { startFixtureServer } from '../support/fixture-server.ts';
import { expect, test } from './fixtures.ts';
import { AXE_EXTENSION_DIR } from './global-setup.ts';
import { GHOST_HOST, openPanel, pressSummonShortcut } from './ghost-flow.ts';

test.use({ extensionDir: AXE_EXTENSION_DIR });

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Layout {
  viewport: Rect;
  bubble: Rect;
  main: Rect;
  lower: Rect;
  ghost: Rect;
  firstLine: Rect;
  lastButton: Rect;
  mainScrollTop: number;
  mainScrolls: boolean;
  /** The label of the last button, and the order of every button in the bubble. */
  buttons: string[];
}

const long = 'Postcode of the home where you live now, not a work address or an old home from before';

/** Measures the open Ghost_UI. Every rectangle is in viewport pixels. */
async function measure(tab: Page): Promise<Layout> {
  return tab.evaluate((hostSelector) => {
    const root = document.querySelector(hostSelector)?.shadowRoot;
    if (!root) throw new Error('No open shadow root.');
    const rect = (box: DOMRect): Rect => ({ left: box.left, top: box.top, right: box.right, bottom: box.bottom });
    const part = (selector: string): HTMLElement => {
      const node = root.querySelector<HTMLElement>(selector);
      if (!node) throw new Error(`No ${selector}.`);
      return node;
    };
    const main = part('.content > .main');
    const range = document.createRange();
    range.selectNodeContents(main.querySelector('p') as HTMLElement);
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.content button')];
    return {
      viewport: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
      bubble: rect(part('.bubble').getBoundingClientRect()),
      main: rect(main.getBoundingClientRect()),
      lower: rect(part('.content > .lower').getBoundingClientRect()),
      ghost: rect(part('.ghost').getBoundingClientRect()),
      firstLine: rect(range.getClientRects()[0] as DOMRect),
      lastButton: rect((buttons.at(-1) as HTMLElement).getBoundingClientRect()),
      mainScrollTop: main.scrollTop,
      mainScrolls: main.scrollHeight > main.clientHeight,
      buttons: buttons.map((node) => node.textContent ?? ''),
    };
  }, GHOST_HOST);
}

const inside = (inner: Rect, outer: Rect): boolean =>
  inner.left >= outer.left - 1 && inner.top >= outer.top - 1 && inner.right <= outer.right + 1 && inner.bottom <= outer.bottom + 1;
const overlap = (a: Rect, b: Rect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const area = (box: Rect): number => (box.right - box.left) * (box.bottom - box.top);

const button = (tab: Page, name: string) => tab.getByRole('button', { name, exact: true });

/** Opens a fixture, summons the Ghost, and presses "Next step" until the step's text shows. */
async function openStep(context: BrowserContext, url: string, serviceWorker: Parameters<typeof pressSummonShortcut>[0], text: RegExp): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto(url);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  await pressSummonShortcut(serviceWorker, tab);
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  await button(tab, BUTTON_LABELS.next).click();
  const shown = tab.locator('.content > .main > p').filter({ hasText: text }).first();
  for (let count = 0; count < 8 && !(await shown.isVisible()); count++) await button(tab, BUTTON_LABELS.next).click();
  await expect(shown).toBeVisible();
  return tab;
}

/** The first line and the last button are whole inside the viewport and the visible part of the bubble, and the Ghost is clear of the bubble. */
async function expectLayout(tab: Page): Promise<Layout> {
  // The last button gets focus the way a Tab key gives it: the lower part scrolls, and the main part does not.
  await button(tab, BUTTON_LABELS.close).focus();
  const layout = await measure(tab);
  expect(layout.mainScrollTop, 'the main part stays at its top').toBe(0);
  expect(inside(layout.firstLine, layout.viewport), 'first line in the viewport').toBe(true);
  expect(inside(layout.firstLine, layout.main), 'first line in the main part').toBe(true);
  expect(inside(layout.main, layout.bubble), 'main part in the bubble').toBe(true);
  expect(inside(layout.lastButton, layout.viewport), 'last button in the viewport').toBe(true);
  expect(inside(layout.lastButton, layout.lower), 'last button in the lower part').toBe(true);
  expect(inside(layout.lastButton, layout.bubble), 'last button in the bubble').toBe(true);
  expect(overlap(layout.ghost, layout.bubble), 'the Ghost is clear of the bubble').toBe(false);
  expect(area(layout.bubble) + area(layout.ghost)).toBeLessThanOrEqual(MAX_COVER_FRACTION * area(layout.viewport));
  expect(layout.buttons).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.safe, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);
  return layout;
}

test('the checkout card step shows its first line and its last button at 1280 by 720', async ({ context, serviceWorker, fixtureOrigin }) => {
  const tab = await openStep(context, new URL('shop-checkout.html', fixtureOrigin).href, serviceWorker, /Card number/);
  // With one wrapped row of buttons, the lower part of this short step needs no scrolling.
  expect(await tab.evaluate((host) => {
    const lower = document.querySelector(host)?.shadowRoot?.querySelector<HTMLElement>('.content > .lower');
    return (lower?.scrollHeight ?? 0) - (lower?.clientHeight ?? 0);
  }, GHOST_HOST)).toBeLessThanOrEqual(1);
  await expectLayout(tab);
});

test('the government form step with a long instruction keeps its first line in view', async ({ context, serviceWorker, fixtureOrigin }) => {
  const tab = await context.newPage();
  await tab.goto(new URL('government-form.html', fixtureOrigin).href);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  await tab.locator('label[for="postcode"]').evaluate((label, text) => {
    label.textContent = text;
  }, long);
  await pressSummonShortcut(serviceWorker, tab);
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  await button(tab, BUTTON_LABELS.next).click();
  const shown = tab.locator('.content > .main > p').filter({ hasText: /Postcode of the home/ }).first();
  for (let count = 0; count < 8 && !(await shown.isVisible()); count++) await button(tab, BUTTON_LABELS.next).click();
  await expect(shown).toBeVisible();
  await expectLayout(tab);
});

test('at Text_Size 200% in a window 320 px wide, the main text shows first and the bubble scrolls inside', async ({
  context,
  page,
  extensionId,
  serviceWorker,
  fixtureOrigin,
}) => {
  await openPanel(page, extensionId);
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get<{ settings: object }>('settings');
    await chrome.storage.local.set({ settings: { ...settings, textSize: 200 } });
  });
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 320, height: 800 });
  await tab.goto(new URL('shop-checkout.html', fixtureOrigin).href);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  await pressSummonShortcut(serviceWorker, tab);
  await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
  const layout = await measure(tab);
  expect(layout.mainScrollTop).toBe(0);
  expect(inside(layout.firstLine, layout.viewport), 'first line in the viewport').toBe(true);
  expect(inside(layout.firstLine, layout.main), 'first line in the main part').toBe(true);
  expect(overlap(layout.ghost, layout.bubble)).toBe(false);
  // The lower part scrolls to the last button, and the first line stays where it was.
  await button(tab, BUTTON_LABELS.close).focus();
  const after = await measure(tab);
  expect(after.mainScrollTop).toBe(0);
  expect(inside(after.firstLine, after.main)).toBe(true);
  expect(inside(after.lastButton, after.lower), 'last button in the lower part').toBe(true);
  expect(inside(after.lastButton, after.viewport), 'last button in the viewport').toBe(true);
});

// ---------------------------------------------------------------------------------------------
// Task 26.4: the bubble grows before it scrolls, and nothing rests half cut.

/** Never published: only the local test server serves these pages. */
const SCAM_PAGES = join(import.meta.dirname, '..', 'scam-pages');
const LOOKALIKE_HOST = 'paypa1.com';
const WEBMAIL_HOST = 'webmail.test';
const KEY = `AIza${'k'.repeat(35)}`;
const SIZES = [
  { width: 1280, height: 720 },
  { width: 1024, height: 600 },
] as const;

const layoutTest = test.extend<object, { scamPort: string }>({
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

layoutTest.use({
  extensionDir: AXE_EXTENSION_DIR,
  browserArgs: [`--host-resolver-rules=MAP ${LOOKALIKE_HOST} 127.0.0.1, MAP ${WEBMAIL_HOST} 127.0.0.1, MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`],
});

/**
 * Looks at every line of text and every button, link, and box of the bubble. An item is fine when it
 * is whole inside the visible part of each scroll area around it, and whole inside the viewport.
 * One that a scroll area cuts off is fine only when that area shows its scrollbar and rests at its top.
 */
async function clippedItems(tab: Page): Promise<{ problems: string[]; scrollers: string[]; ghostOnButton: boolean; bubbleInViewport: boolean }> {
  return tab.evaluate((hostSelector) => {
    const root = document.querySelector(hostSelector)?.shadowRoot;
    const bubble = root?.querySelector<HTMLElement>('.bubble');
    const ghost = root?.querySelector<HTMLElement>('.ghost');
    if (!root || !bubble || !ghost) throw new Error('No open Ghost_UI.');
    const items: { name: string; rect: DOMRect; owner: HTMLElement }[] = [];
    const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (text === '' || !node.parentElement) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0 && rect.height > 0) items.push({ name: `a line of "${text.slice(0, 40)}"`, rect, owner: node.parentElement });
      }
    }
    for (const control of bubble.querySelectorAll<HTMLElement>('button, a, input')) {
      const rect = control.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) items.push({ name: `the ${control.localName} "${control.textContent?.trim() ?? ''}"`, rect, owner: control });
    }
    const problems: string[] = [];
    const scrollers = new Set<HTMLElement>();
    const whole = (inner: DOMRect, outer: { left: number; top: number; right: number; bottom: number }): boolean =>
      inner.left >= outer.left - 1 && inner.top >= outer.top - 1 && inner.right <= outer.right + 1 && inner.bottom <= outer.bottom + 1;
    for (const { name, rect, owner } of items) {
      let clipped = false;
      for (let element: HTMLElement | null = owner; element && element !== bubble.parentElement; element = element.parentElement) {
        if (!['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) continue;
        scrollers.add(element);
        const box = element.getBoundingClientRect();
        const left = box.left + element.clientLeft;
        const top = box.top + element.clientTop;
        if (whole(rect, { left, top, right: left + element.clientWidth, bottom: top + element.clientHeight })) continue;
        clipped = true;
        const scrollbar = element.offsetWidth - element.clientWidth - 2 * element.clientLeft > 0 && element.scrollHeight > element.clientHeight;
        if (!scrollbar) problems.push(`${name} is cut off by .${element.className}, which shows no scrollbar`);
        if (element.scrollTop !== 0) problems.push(`${name} is cut off by .${element.className}, which is not at its top`);
        // The innermost area that hides the item decides. The areas around it hide nothing more.
        break;
      }
      const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      if (!clipped && !whole(rect, viewport)) problems.push(`${name} is outside the viewport`);
    }
    for (const element of scrollers) if (element.scrollTop !== 0) problems.push(`.${element.className} rests at scrollTop ${element.scrollTop}`);
    const ghostBox = ghost.getBoundingClientRect();
    const hits = (control: Element): boolean => {
      const box = control.getBoundingClientRect();
      return box.width > 0 && box.left < ghostBox.right && ghostBox.left < box.right && box.top < ghostBox.bottom && ghostBox.top < box.bottom;
    };
    return {
      problems,
      scrollers: [...scrollers].map((element) => `.${element.className}: ${element.scrollHeight > element.clientHeight ? 'scrolls' : 'fits'}`),
      ghostOnButton: [...bubble.querySelectorAll('button, a, input')].some(hits),
      bubbleInViewport: whole(bubble.getBoundingClientRect(), { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }),
    };
  }, GHOST_HOST);
}

/** Saves Gemini as the helper, with the recorded answers of tools/demo-answers.ts standing in for it, and Anna as the contact. */
async function useRecordedGemini(context: BrowserContext, page: Page, extensionId: string, serviceWorker: Worker): Promise<void> {
  await context.route(`${GEMINI_ORIGIN}/**`, async (route) => {
    const answer = stubAnswer(route.request().postDataJSON());
    if (answer === null) await route.fulfill({ status: 404, body: 'No recorded answer' });
    else await route.fulfill({ json: { responseId: 'stub', candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] } });
  });
  await openPanel(page, extensionId);
  const caregiver = { name: 'Anna', email: 'anna@example.com', phone: '' };
  await serviceWorker.evaluate((settings) => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, caregiver, modelLocation: 'cloud' as const, cloudApiKey: KEY });
}

async function openAt(context: BrowserContext, size: { width: number; height: number }, url: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.setViewportSize(size);
  await tab.goto(url);
  await expect(tab.locator(GHOST_HOST)).toBeAttached();
  return tab;
}

for (const size of SIZES) {
  const at = `at ${size.width} by ${size.height}`;

  layoutTest(`the Page_Summary with its Safety_Note shows whole ${at}`, async ({ context, page, extensionId, serviceWorker, fixtureOrigin }) => {
    await useRecordedGemini(context, page, extensionId, serviceWorker);
    const tab = await openAt(context, size, new URL('government-form.html', fixtureOrigin).href);
    await pressSummonShortcut(serviceWorker, tab);
    await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
    await expect(tab.locator('.main > p', { hasText: 'bus pass' })).toBeVisible();
    await expect(tab.locator('.main > p', { hasText: SAFETY_NOTES.sensitive })).toBeVisible();
    await expect(tab.locator('.main > p.answered-by')).toContainText('Gemini');
    const result = await clippedItems(tab);
    expect(result.problems).toEqual([]);
    expect(result.bubbleInViewport).toBe(true);
    // The bubble has room to grow, so nothing scrolls.
    expect(result.scrollers.filter((line) => line.endsWith('scrolls'))).toEqual([]);
  });

  layoutTest(`an answer with an error explanation shows whole ${at}`, async ({ context, page, extensionId, serviceWorker, fixtureOrigin }) => {
    await useRecordedGemini(context, page, extensionId, serviceWorker);
    const tab = await openAt(context, size, new URL('email-signup.html', fixtureOrigin).href);
    await pressSummonShortcut(serviceWorker, tab);
    await expect(button(tab, BUTTON_LABELS.next)).toBeVisible({ timeout: 15_000 });
    await button(tab, BUTTON_LABELS.next).click();
    await expect(tab.locator('.main > p', { hasText: 'Type your email address' })).toBeVisible({ timeout: 15_000 });
    // The User types, as a person does: the page then says the address is not available.
    await tab.locator('#email').click();
    await tab.keyboard.type('margaret@example.com');
    await tab.keyboard.press('Tab');
    await expect(tab.locator('.main > p', { hasText: 'Someone may already use this email address.' })).toBeVisible({ timeout: 15_000 });
    await expect(tab.locator('.main > p', { hasText: 'This email address is not available.' })).toBeVisible();
    const result = await clippedItems(tab);
    expect(result.problems).toEqual([]);
    expect(result.bubbleInViewport).toBe(true);
    expect(result.ghostOnButton).toBe(false);
    expect(result.scrollers.filter((line) => line.endsWith('scrolls'))).toEqual([]);
  });

  layoutTest(`the "Is this safe?" result shows whole ${at}`, async ({ context, page, extensionId, serviceWorker, scamPort }) => {
    await useRecordedGemini(context, page, extensionId, serviceWorker);
    const tab = await openAt(context, size, `http://${WEBMAIL_HOST}:${scamPort}/scam-email.html`);
    await pressSummonShortcut(serviceWorker, tab);
    await expect(button(tab, BUTTON_LABELS.safe)).toBeVisible({ timeout: 15_000 });
    await button(tab, BUTTON_LABELS.safe).click();
    await expect(tab.locator('.main > p.verdict')).toBeVisible({ timeout: 15_000 });
    await expect(tab.locator('.main > ul.signs > li')).toHaveCount(2);
    const result = await clippedItems(tab);
    expect(result.problems).toEqual([]);
    expect(result.bubbleInViewport).toBe(true);
    expect(result.ghostOnButton).toBe(false);
    // The first line stays in view, with the help group and "Back" under it.
    await button(tab, BUTTON_LABELS.close).focus();
    const layout = await measure(tab);
    expect(layout.mainScrollTop, 'the main part stays at its top').toBe(0);
    expect(inside(layout.firstLine, layout.main), 'first line in the main part').toBe(true);
    expect(inside(layout.lastButton, layout.viewport), 'last button in the viewport').toBe(true);
    expect(inside(layout.lastButton, layout.lower), 'last button in the lower part').toBe(true);
    expect(overlap(layout.ghost, layout.bubble), 'the Ghost is clear of the bubble').toBe(false);
    expect(area(layout.bubble) + area(layout.ghost)).toBeLessThanOrEqual(MAX_COVER_FRACTION * area(layout.viewport));
    expect(layout.buttons).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.askSomeone, BUTTON_LABELS.back, BUTTON_LABELS.close]);
  });
  layoutTest(`the Message_Preview shows whole ${at}`, async ({ context, page, extensionId, serviceWorker, scamPort }) => {
    await useRecordedGemini(context, page, extensionId, serviceWorker);
    const tab = await openAt(context, size, `http://${LOOKALIKE_HOST}:${scamPort}/phishing-login.html`);
    await expect(tab.locator('.card')).toBeVisible();
    await button(tab, BUTTON_LABELS.askSomeone).click();
    await expect(button(tab, BUTTON_LABELS.copy)).toBeVisible();
    // After Copy, a note says what happened, which makes the preview as long as it gets.
    await button(tab, BUTTON_LABELS.copy).click();
    await expect(tab.locator('.lower > p').last()).not.toBeEmpty();
    const result = await clippedItems(tab);
    expect(result.problems).toEqual([]);
    expect(result.bubbleInViewport).toBe(true);
    expect(result.ghostOnButton).toBe(false);
    expect(result.scrollers.filter((line) => line.endsWith('scrolls'))).toEqual([]);
    // The warning card keeps its own close button and "Ask someone I trust".
    await expect(tab.locator('.card').getByRole('button', { name: BUTTON_LABELS.askSomeone, exact: true })).toBeVisible();
    await expect(tab.locator('.lower a').first()).toBeVisible();
  });
}
