// Replays each recorded "stuck" session in tests/sessions/ against the built extension, at the
// shortest Hesitation_Time and Abandon_Time, and compares the Struggle_Signals that the service
// worker keeps in chrome.storage.session with the session file (design.md "Recorded "stuck"
// sessions"). The steps arrive as trusted mouse and keyboard input, as a person's would. A
// session stores only how many keys were pressed, so each key press types the digit 1, which
// every text-like field takes. Criteria: 1.1, 1.2, 1.3, 1.4, 1.6, 16.9.
import { setTimeout as sleep } from 'node:timers/promises';
import type { Locator, Page } from '@playwright/test';
import { ABANDON_RANGE_MS, HESITATION_RANGE_MS } from '../../src/shared/constants.ts';
import { pageKeyOf } from '../../src/shared/page-key.ts';
import type { SignalType } from '../../src/shared/types.ts';
import { loadSessions, SIGNAL_TYPES, type SessionStep } from '../support/sessions.ts';
import { expect, test } from './fixtures.ts';

/** The key that a replay presses for each key press in a session. */
const FILLER_KEY = '1';
/** The time between key presses, as for a slow typist. */
const KEY_DELAY_MS = 100;
/** Time for the browser to start, pages to load, and the last signal to reach storage. */
const SLACK_MS = 60_000;

// Each session waits out real pauses, so the sessions run side by side.
test.describe.configure({ mode: 'parallel' });

/** How long the steps take when replayed, without page loads. */
function plannedMs(steps: readonly SessionStep[]): number {
  let total = 0;
  for (const step of steps) {
    if (step.do === 'pause') total += step.ms;
    else if (step.do === 'click') total += (step.times - 1) * step.everyMs;
    else if (step.do === 'keys') total += step.count * KEY_DELAY_MS;
  }
  return total;
}

/**
 * Sets the shortest Hesitation_Time and Abandon_Time that the Caregiver_Panel allows, once the
 * install has saved DEFAULT_SETTINGS. The content script reads them in page-start, so this must
 * come before the fixture page opens. It turns Quiet_Mode on too, so no Unsolicited_Offer opens
 * during the replay: the Watcher drops each signal that comes while a Speech_Bubble is shown,
 * and a session file lists what the Watcher records without one.
 */
async function useShortestTimes(panel: Page): Promise<void> {
  await expect
    .poll(() => panel.evaluate(async () => (await chrome.storage.local.get('settings')).settings !== undefined))
    .toBe(true);
  await panel.evaluate(
    async (times) => {
      const { settings } = await chrome.storage.local.get<{ settings: object }>('settings');
      await chrome.storage.local.set({ settings: { ...settings, ...times } });
    },
    { hesitationMs: HESITATION_RANGE_MS.min, abandonMs: ABANDON_RANGE_MS.min, quietMode: true },
  );
}

/**
 * Presses the main mouse button at the middle of the target, times times, everyMs apart. Each
 * press lands on whatever is on top there, as a person's would: a disabled button gets only a
 * pointerdown, and a cookie wall over the target gets the press itself.
 */
async function press(tab: Page, target: Locator, times: number, everyMs: number): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error(`${target.toString()} is not shown`);
  for (let count = 0; count < times; count++) {
    if (count > 0) await sleep(everyMs);
    await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  }
}

/** Does what the person did in each step, in order. */
async function replay(tab: Page, steps: readonly SessionStep[]): Promise<void> {
  for (const step of steps) {
    if (step.do === 'pause') {
      await sleep(step.ms);
      continue;
    }
    // A click or a submit in an earlier step may have loaded a new document.
    await tab.waitForLoadState();
    const target = tab.locator(step.target);
    if (step.do === 'click') await press(tab, target, step.times, step.everyMs);
    else if (step.do === 'keys') await target.pressSequentially(FILLER_KEY.repeat(step.count), { delay: KEY_DELAY_MS });
    else await target.press('Enter');
  }
}

/**
 * The stored Struggle_Signals, read on the Caregiver_Panel page as the MCP replay does: how many
 * of each type the page has, and which other Page_Keys have any.
 */
async function storedSignals(panel: Page, pageKey: string): Promise<{ counts: Record<SignalType, number>; otherPages: string[] }> {
  const { signals = {} } = await panel.evaluate(() =>
    chrome.storage.session.get<{ signals?: Record<string, { type: SignalType }[]> }>('signals'),
  );
  const counts = Object.fromEntries(SIGNAL_TYPES.map((type) => [type, 0])) as Record<SignalType, number>;
  for (const { type } of signals[pageKey] ?? []) counts[type] += 1;
  return { counts, otherPages: Object.keys(signals).filter((key) => key !== pageKey) };
}

for (const { file, session } of loadSessions()) {
  test(`${file}: ${session.title}`, async ({ context, page, extensionId, fixtureOrigin }) => {
    test.setTimeout(plannedMs(session.steps) + SLACK_MS);
    // The test's page shows the Caregiver_Panel, an extension page that can use chrome.storage.
    await page.goto(`chrome-extension://${extensionId}/panel/index.html`);
    await useShortestTimes(page);

    // The session's page opens in a tab of its own, which stays the Visible_Page throughout.
    const url = new URL(session.page, fixtureOrigin);
    const tab = await context.newPage();
    await tab.bringToFront();
    await tab.goto(url.href);
    await replay(tab, session.steps);

    await expect
      .poll(() => storedSignals(page, pageKeyOf(url)), { timeout: 10_000 })
      .toEqual({ counts: session.signals, otherPages: [] });
  });
}
