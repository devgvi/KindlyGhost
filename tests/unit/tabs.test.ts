// Checks per-tab state, Struggle_Signal saving, and Visible_Page tracking in the service worker
// (src/background/tabs.ts and signals.ts) with the chrome fake.
// Criteria: 1.5, 1.9, 2.6, 3.1, 3.4, 3.8, 3.9, 3.13, 6.8.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideOffer } from '../../src/background/governor-host.ts';
import { answerWatchEvent, checkLoadingTab, forgetTab, isVisiblePage, startDocument } from '../../src/background/tabs.ts';
import {
  DISMISS_COOLDOWN_MS,
  PAGE_SIGNALS_MAX,
  ROLLING_HOUR_MS,
  SIGNAL_LIFETIME_MS,
  SIGNAL_WEIGHTS,
} from '../../src/shared/constants.ts';
import type { OfferDecisionMessage, WatchEventMessage, WatchEventReply } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { Decision, SignalType, StruggleSignal, TabRecord } from '../../src/shared/types.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
const MINUTE = 60_000;
const FORM = 'https://www.gov.example/apply';
const SHOP = 'https://shop.example/checkout';
const NEWS = 'https://news.example/';
const ALLOW: Decision = { allow: true };
const HIDDEN: WatchEventReply = { decision: { allow: false, reason: 'hidden' }, visible: false };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type WatchBody = DistributiveOmit<WatchEventMessage, 'type' | 'pageKey'>;

let fake: ChromeFake;

function record(pageKey: string, fields: Partial<TabRecord> = {}): TabRecord {
  return { pageKey, typing: false, bubbleShown: false, consentPageKey: null, guiding: false, errorPrints: [], formSent: false, ...fields };
}

function rageClick(pageKey: string): StruggleSignal {
  return { type: 'rage-click', pageKey, time: NOW - 1, weight: SIGNAL_WEIGHTS['rage-click'] };
}

/** One record per open tab, with no flag set. */
const RECORDS: Readonly<Record<number, TabRecord>> = { 1: record(FORM), 2: record(SHOP), 3: record(NEWS), 4: record(NEWS) };

function senderOf(tabId: number, documentLifecycle: chrome.extensionTypes.DocumentLifecycle = 'active'): chrome.runtime.MessageSender {
  return { id: fake.runtime.id, tab: fake.tabs.peek(tabId), frameId: 0, documentLifecycle };
}

function watch(
  tabId: number,
  pageKey: string,
  body: WatchBody,
  lifecycle?: chrome.extensionTypes.DocumentLifecycle,
): Promise<WatchEventReply> | undefined {
  return answerWatchEvent({ type: 'watch-event', pageKey, ...body } as WatchEventMessage, senderOf(tabId, lifecycle));
}

function offerTo(pageKey: string, decision: Decision): OfferDecisionMessage {
  return { type: 'offer-decision', pageKey, decision, visible: true };
}

async function storedTabs(): Promise<unknown> {
  return (await fake.storage.session.get('tabs')).tabs;
}

async function saveTabs(changes: Record<number, TabRecord>): Promise<void> {
  await fake.storage.session.set({ tabs: { ...RECORDS, ...changes } });
}

beforeEach(async () => {
  fake = installChromeFake();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  // Window 1 shows tab 1 in front of tab 3, window 2 shows tab 2, and window 3 is minimized.
  fake.windows.open(1);
  fake.windows.open(2);
  fake.windows.open(3, 'minimized');
  fake.tabs.open({ id: 1, windowId: 1, url: FORM });
  fake.tabs.open({ id: 3, windowId: 1, url: NEWS, active: false });
  fake.tabs.open({ id: 2, windowId: 2, url: `${SHOP}?step=2` });
  fake.tabs.open({ id: 4, windowId: 3, url: NEWS });
  // Every rule passes on every Page: each has a Rage_Click just before NOW.
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS, governor: { offerTimes: [], dismissedAt: {}, resetAt: {} } });
  await fake.storage.session.set({
    signals: { [FORM]: [rageClick(FORM)], [SHOP]: [rageClick(SHOP)], [NEWS]: [rageClick(NEWS)] },
    tabs: RECORDS,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Visible_Page (3.8)', () => {
  it.each([
    ['normal', true],
    ['maximized', true],
    ['fullscreen', true],
    ['minimized', false],
  ] as const)('counts the active tab of a %s window as a Visible_Page: %s', async (state, visible) => {
    fake.windows.setState(1, state);
    expect(await isVisiblePage(1)).toBe(visible);
  });

  it('counts no inactive tab, tab in a minimized window, or closed tab, and tells the tab in its reply', async () => {
    expect(await Promise.all([isVisiblePage(3), isVisiblePage(4), isVisiblePage(99)])).toEqual([false, false, false]);
    expect(await watch(3, NEWS, { kind: 'visibility' })).toEqual(HIDDEN);
    expect(await watch(1, FORM, { kind: 'visibility' })).toEqual({ decision: ALLOW, visible: true });
  });
});

describe('TabRecords in chrome.storage.session (3.4, 3.9, 6.8)', () => {
  it.each([
    ['typing', { kind: 'typing', typing: true }, { typing: true }, 'typing'],
    ['a Speech_Bubble', { kind: 'bubble', shown: true }, { bubbleShown: true }, 'bubble'],
  ] as const)('saves %s that a hidden tab reports, which holds back offers in every tab', async (_, body, flags, reason) => {
    await watch(3, NEWS, body);
    expect(await storedTabs()).toEqual({ ...RECORDS, 3: record(NEWS, flags) });
    expect(await decideOffer({ tabId: 1, pageKey: FORM, visible: true })).toEqual({ allow: false, reason });
    expect(await fake.storage.local.get(null)).not.toHaveProperty('tabs');
  });

  it("saves a tab's reports in the order it sent them, keeps the rest of its record, and starts a record for a new tab", async () => {
    const kept = { consentPageKey: NEWS, guiding: true, errorPrints: ['a1'], formSent: true };
    await saveTabs({ 3: record(NEWS, kept) });
    fake.tabs.open({ id: 5, windowId: 1, url: SHOP, active: false });
    await Promise.all([
      watch(3, NEWS, { kind: 'typing', typing: true }),
      watch(3, NEWS, { kind: 'typing', typing: false }),
      watch(5, SHOP, { kind: 'bubble', shown: true }),
    ]);
    expect(await storedTabs()).toEqual({ ...RECORDS, 3: record(NEWS, kept), 5: record(SHOP, { bubbleShown: true }) });
  });

  it('saves nothing that a prerendered document sends, because the tab still shows the old one', async () => {
    await saveTabs({ 1: record(FORM, { bubbleShown: true }) });
    await startDocument(senderOf(1, 'prerender'), FORM);
    expect(await watch(1, FORM, { kind: 'sync', typing: false, bubbleShown: false }, 'prerender')).toEqual(HIDDEN);
    expect(await storedTabs()).toEqual({ ...RECORDS, 1: record(FORM, { bubbleShown: true }) });
  });

  it('keeps a damaged TabRecord until its tab reports both flags, then decides normally again (3.13)', async () => {
    const damaged = { pageKey: NEWS, typing: 'yes' };
    await fake.storage.session.set({ tabs: { ...RECORDS, 3: damaged } });
    await watch(3, NEWS, { kind: 'bubble', shown: false });
    expect(await storedTabs()).toEqual({ ...RECORDS, 3: damaged });
    expect(await decideOffer({ tabId: 2, pageKey: SHOP, visible: true })).toEqual({ allow: false, reason: 'unreadable' });
    await watch(3, NEWS, { kind: 'sync', typing: false, bubbleShown: false });
    expect(fake.tabs.sent).toEqual([{ tabId: 1, message: offerTo(FORM, ALLOW) }]);
  });
});

describe('Struggle_Signals in chrome.storage.session (1.5, 1.9, 6.8)', () => {
  function signal(type: SignalType, pageKey: string, time: number): StruggleSignal {
    return { type, pageKey, time, weight: SIGNAL_WEIGHTS[type] };
  }

  async function storedSignals(): Promise<unknown> {
    return (await fake.storage.session.get('signals')).signals;
  }

  it('saves each signal under its Page_Key before the decision in its reply, and drops signals past SIGNAL_LIFETIME_MS on every Page', async () => {
    const live = signal('hesitation', NEWS, NOW - SIGNAL_LIFETIME_MS + 1);
    await fake.storage.session.set({ signals: { [SHOP]: [signal('rage-click', SHOP, NOW - SIGNAL_LIFETIME_MS)], [NEWS]: [live] } });
    const abandoned = signal('abandoned-form', FORM, NOW - 2);
    const rageClick = signal('rage-click', FORM, NOW - 1);
    expect(await watch(1, FORM, { kind: 'signal', signal: abandoned })).toEqual({
      decision: { allow: false, reason: 'confidence' },
      visible: true,
    });
    expect(await watch(1, FORM, { kind: 'signal', signal: rageClick })).toEqual({ decision: ALLOW, visible: true });
    expect(await storedSignals()).toEqual({ [FORM]: [abandoned, rageClick], [NEWS]: [live] });
  });

  it('keeps the newest PAGE_SIGNALS_MAX signals per Page_Key, dropping the oldest first', async () => {
    const stored = Array.from({ length: PAGE_SIGNALS_MAX }, (_, index) => signal('hesitation', FORM, NOW - 1_000 + index));
    const other = signal('hesitation', NEWS, NOW - 1);
    await fake.storage.session.set({ signals: { [FORM]: stored, [NEWS]: [other] } });
    const newest = signal('rage-click', FORM, NOW);
    await watch(1, FORM, { kind: 'signal', signal: newest });
    expect(await storedSignals()).toEqual({ [FORM]: [...stored.slice(1), newest], [NEWS]: [other] });
  });

  it('takes no signal that is malformed, names another Page_Key, or has another weight, and saves none from a prerendered document', async () => {
    const before = await storedSignals();
    const malformed = [
      { type: 'rage-click', pageKey: FORM, time: NOW - 1, weight: 5 },
      { type: 'rage-click', pageKey: SHOP, time: NOW - 1, weight: SIGNAL_WEIGHTS['rage-click'] },
      { type: 'sigh', pageKey: FORM, time: NOW - 1, weight: 1 },
      { type: 'hesitation', pageKey: FORM, time: 'now', weight: SIGNAL_WEIGHTS.hesitation },
    ];
    for (const raw of malformed) {
      expect(watch(1, FORM, { kind: 'signal', signal: raw as unknown as StruggleSignal })).toBeUndefined();
    }
    expect(await watch(1, FORM, { kind: 'signal', signal: signal('rage-click', FORM, NOW - 1) }, 'prerender')).toEqual(HIDDEN);
    expect(await storedSignals()).toEqual(before);
  });
});

describe("clearing a tab's flags (3.4, 3.9)", () => {
  it('removes the TabRecord of a closed tab, and offers the help that its Speech_Bubble held back (1.9)', async () => {
    await saveTabs({ 3: record(NEWS, { bubbleShown: true }) });
    fake.tabs.close(3);
    await forgetTab(3);
    expect(await storedTabs()).toEqual({ 1: record(FORM, { bubbleShown: true }), 2: record(SHOP), 4: record(NEWS) });
    // Tab 1 takes the offer, and its Speech_Bubble holds back tab 2, which is not asked.
    expect(fake.tabs.sent).toEqual([{ tabId: 1, message: offerTo(FORM, ALLOW) }]);
  });

  it('clears the typing and Speech_Bubble flags when a tab loads a new document, and keeps the rest', async () => {
    const kept = { consentPageKey: FORM, guiding: true, errorPrints: ['a1'], formSent: true };
    await saveTabs({ 1: record(FORM, { typing: true, bubbleShown: true, ...kept }) });
    await startDocument(senderOf(1), FORM);
    expect(await storedTabs()).toEqual({ ...RECORDS, 1: record(FORM, kept), 2: record(SHOP, { bubbleShown: true }) });
    // The new document asks for itself once it has started, so only the other Visible_Page hears.
    expect(fake.tabs.sent).toEqual([{ tabId: 2, message: offerTo(SHOP, ALLOW) }]);
  });

  it('clears the flags when a tab starts loading a page with no content script, such as an error page, and keeps the rest', async () => {
    const kept = { consentPageKey: FORM, guiding: true, errorPrints: ['a1'], formSent: true };
    await saveTabs({ 1: record(FORM, { typing: true, bubbleShown: true, ...kept }) });
    fake.tabs.silent.add(1);                     // a reload that failed shows Chrome's error page, at the same address
    await checkLoadingTab(1);
    expect(await storedTabs()).toEqual({ ...RECORDS, 1: record(FORM, kept), 2: record(SHOP, { bubbleShown: true }) });
    // No content script answered the ping, so the offer that the flags held back goes to the other Visible_Page.
    expect(fake.tabs.sent).toEqual([
      { tabId: 1, message: { type: 'ping' } },
      { tabId: 2, message: offerTo(SHOP, ALLOW) },
    ]);
  });

  it("keeps the flags on a same-document navigation or an iframe load, which the tab's content script answers", async () => {
    await saveTabs({ 1: record(FORM, { typing: true }), 3: record(NEWS, { bubbleShown: true }) });
    fake.tabs.navigate(1, `${FORM}#step-2`);
    await checkLoadingTab(1);
    await checkLoadingTab(3);                    // an iframe in tab 3 loads a document
    await checkLoadingTab(2);                    // a tab with no flag set is not asked
    expect(await storedTabs()).toEqual({ ...RECORDS, 1: record(FORM, { typing: true }), 3: record(NEWS, { bubbleShown: true }) });
    expect(fake.tabs.sent).toEqual([
      { tabId: 1, message: { type: 'ping' } },
      { tabId: 3, message: { type: 'ping' } },
    ]);
  });

  it('leaves a damaged TabRecord as it is when its tab moves to a chrome:// page, so decisions keep failing closed (3.13)', async () => {
    const damaged = { pageKey: NEWS, typing: 'yes' };
    await fake.storage.session.set({ tabs: { ...RECORDS, 3: damaged } });
    fake.tabs.navigate(3, undefined);
    fake.tabs.silent.add(3);
    await checkLoadingTab(3);
    expect(await storedTabs()).toEqual({ ...RECORDS, 3: damaged });
    expect(fake.tabs.sent).toEqual([]);
  });
});

describe('deciding again for each Visible_Page tab (1.9)', () => {
  it('offers help as soon as typing ends, skipping hidden tabs and a tab on a Page it has not reported', async () => {
    await saveTabs({ 3: record(NEWS, { typing: true }) });
    fake.tabs.navigate(1, `${FORM}/step-2`);
    expect(await watch(3, NEWS, { kind: 'typing', typing: false })).toEqual(HIDDEN);
    expect(fake.tabs.sent).toEqual([{ tabId: 2, message: offerTo(SHOP, ALLOW) }]);
  });

  it('tells each Visible_Page tab when to ask again after a denial that ends with time', async () => {
    const earlier = NOW - 10 * MINUTE;
    await fake.storage.local.set({
      settings: { ...DEFAULT_SETTINGS, offerBudget: 1 },
      governor: { offerTimes: [earlier], dismissedAt: {}, resetAt: {} },
    });
    await saveTabs({ 3: record(NEWS, { bubbleShown: true }) });
    await watch(3, NEWS, { kind: 'bubble', shown: false });
    const budget: Decision = { allow: false, reason: 'budget', retryAt: earlier + ROLLING_HOUR_MS };
    expect(fake.tabs.sent).toEqual([
      { tabId: 1, message: offerTo(FORM, budget) },
      { tabId: 2, message: offerTo(SHOP, budget) },
    ]);
  });

  it('offers help in the next Visible_Page tab when no content script takes an offer, and clears its flag (3.1)', async () => {
    fake.tabs.silent.add(1);
    await saveTabs({ 3: record(NEWS, { bubbleShown: true }) });
    await watch(3, NEWS, { kind: 'bubble', shown: false });
    expect(fake.tabs.sent).toEqual([
      { tabId: 1, message: offerTo(FORM, ALLOW) },
      { tabId: 2, message: offerTo(SHOP, ALLOW) },
    ]);
    expect(await storedTabs()).toEqual({ ...RECORDS, 2: record(SHOP, { bubbleShown: true }) });
    // The offer that tab 1 never showed still counts against the Offer_Budget.
    expect((await fake.storage.local.get('governor')).governor).toMatchObject({ offerTimes: [NOW, NOW] });
  });

  it('saves a Dismissal, which holds back the Page_Key in another window once the Speech_Bubble closes (2.6)', async () => {
    fake.tabs.navigate(2, FORM);
    await saveTabs({ 1: record(FORM, { bubbleShown: true }), 2: record(FORM) });
    const replies = [watch(1, FORM, { kind: 'offer', outcome: 'dismissed' }), watch(1, FORM, { kind: 'bubble', shown: false })];
    const cooldown: Decision = { allow: false, reason: 'cooldown', retryAt: NOW + DISMISS_COOLDOWN_MS };
    expect(await Promise.all(replies)).toEqual([
      { decision: cooldown, visible: true },
      { decision: cooldown, visible: true },
    ]);
    expect((await fake.storage.local.get('governor')).governor).toMatchObject({ dismissedAt: { [FORM]: NOW } });
    expect(fake.tabs.sent).toEqual([{ tabId: 2, message: offerTo(FORM, cooldown) }]);
  });
});
