// @vitest-environment jsdom
// Checks the content script entry (src/content.ts) together with the service worker entry and
// the chrome fake: page-start, the Watcher's watch-event messages and the Struggle_Signals that
// the service worker saves for them, and the answer to each offer-decision message.
// Criteria: 1.5, 1.9, 3.9, 6.8.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);
const TAB = 7;

/** The flag that the content script sets on its isolated world's global object. */
const STARTED_FLAG = '__kindlyGhostContentStarted';

let removeCheckVisibility: () => void;
let fake: ChromeFake;
let pageKey: string;
let sent: unknown[];                             // every message that the content script sends, in order
/**
 * The MutationObservers that the content script starts. A test cannot stop the content script, so
 * it disconnects them, or they would run when jsdom clears the page after the global
 * requestAnimationFrame is gone.
 */
const observers: MutationObserver[] = [];

function press(id: string): void {
  const target = document.getElementById(id);
  if (!target) throw new Error(`The page has no #${id}.`);
  dispatchTrusted(target, new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 }));
}

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(async () => {
  vi.useFakeTimers({ now: T0 });
  history.replaceState(null, '', '/permits/apply');
  pageKey = `${location.origin}/permits/apply`;
  document.body.innerHTML = '<button id="next" type="button">Next</button>';
  fake = installChromeFake();
  fake.windows.open(1);
  fake.tabs.open({ id: TAB, windowId: 1, url: location.href });
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  // The content script's messages reach the service worker from the top frame of the tab.
  sent = [];
  const deliver = fake.runtime.sendMessage.bind(fake.runtime);
  vi.spyOn(fake.runtime, 'sendMessage').mockImplementation((message: unknown) => {
    sent.push(message);
    return deliver(message, { id: fake.runtime.id, tab: fake.tabs.peek(TAB), frameId: 0, documentLifecycle: 'active' });
  });
  const observe = MutationObserver.prototype.observe;
  vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(function (this: MutationObserver, ...args) {
    observers.push(this);
    observe.apply(this, args);
  });
  vi.resetModules();
  // Each test plays a new isolated world, without the flag of the last test's content script.
  Reflect.deleteProperty(globalThis, STARTED_FLAG);
  await import('../../src/background/index.ts');
  await import('../../src/content.ts');
  await vi.advanceTimersByTimeAsync(0);
});

afterEach(() => {
  for (const observer of observers.splice(0)) observer.disconnect();
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('starts the Watcher, and clears the Speech_Bubble flag of an offer that no Ghost_UI shows yet (1.5, 3.9, 6.8)', async () => {
  expect(sent.slice(0, 3)).toEqual([
    { type: 'page-start', pageKey, domain: 'localhost' },
    { type: 'take-submit' },
    { type: 'watch-event', pageKey, kind: 'sync', typing: false, bubbleShown: false },
  ]);
  for (let count = 0; count < 3; count++) {
    if (count > 0) await vi.advanceTimersByTimeAsync(100);
    press('next');
  }
  const pressed = Date.now();
  await vi.advanceTimersByTimeAsync(0);
  // The Rage_Click was saved, and the offer that it allowed counts against the Offer_Budget.
  expect((await fake.storage.session.get('signals')).signals).toEqual({
    [pageKey]: [{ type: 'rage-click', pageKey, time: pressed, weight: SIGNAL_WEIGHTS['rage-click'] }],
  });
  expect((await fake.storage.local.get('governor')).governor).toEqual({ offerTimes: [pressed], dismissedAt: {}, resetAt: { [pageKey]: pressed } });
  // No Ghost_UI showed the offer, so the content script cleared its Speech_Bubble flag with a sync.
  expect(sent.at(-1)).toEqual({ type: 'watch-event', pageKey, kind: 'sync', typing: false, bubbleShown: false });
  expect((await fake.storage.session.get('tabs')).tabs).toMatchObject({ [TAB]: { pageKey, bubbleShown: false } });
});

it('answers each offer-decision message and each ping with sendResponse(), handles a decision as a reply, and leaves other messages alone (1.9)', async () => {
  const sender = { id: fake.runtime.id };
  const answered = vi.fn();
  const retryAt = Date.now() + 60_000;
  fake.runtime.onMessage.dispatch({ type: 'offer-decision', pageKey, decision: { allow: false, reason: 'budget', retryAt }, visible: true }, sender, answered);
  fake.runtime.onMessage.dispatch({ type: 'offer-decision', pageKey, decision: 'allow' }, sender, answered);
  expect(answered.mock.calls).toEqual([[], []]);
  const other = vi.fn();
  fake.runtime.onMessage.dispatch({ type: 'settings-changed', settings: {} }, sender, other);
  expect(other).not.toHaveBeenCalled();
  // jsdom has no popovers, so no Speech_Bubble can open, and a summon says so.
  const summoned = vi.fn();
  fake.runtime.onMessage.dispatch({ type: 'summon', source: 'toolbar' }, sender, summoned);
  expect(summoned.mock.calls).toEqual([[{ summoned: false, pageKey }]]);
  const before = sent.length;
  const pinged = vi.fn();
  fake.runtime.onMessage.dispatch({ type: 'ping' }, sender, pinged);
  expect(pinged.mock.calls).toEqual([[]]);
  // The ping sent nothing: only the sync at the decision's retryAt follows.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent.slice(before)).toEqual([{ type: 'watch-event', pageKey, kind: 'sync', typing: false, bubbleShown: false }]);
});

it('does nothing when it runs a second time in the same isolated world, as after an injection into a tab that has it', async () => {
  const listeners = vi.spyOn(fake.runtime.onMessage, 'addListener');
  const before = sent.length;
  vi.resetModules();
  await import('../../src/content.ts');
  await vi.advanceTimersByTimeAsync(0);
  expect(sent.slice(before)).toEqual([]);
  expect(listeners).not.toHaveBeenCalled();
});
