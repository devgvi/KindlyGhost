// Checks the Interruption_Governor host (src/background/governor-host.ts) with the chrome fake.
// Criteria: 1.9, 1.10, 2.6, 3.1, 3.7, 3.12, 3.13.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decideOffer,
  replaceDamagedRecord,
  saveDismissal,
  saveSummon,
  type OfferRequest,
} from '../../src/background/governor-host.ts';
import { DISMISS_COOLDOWN_MS, ROLLING_HOUR_MS, SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { GovernorRecord, SignalType, StruggleSignal, TabRecord } from '../../src/shared/types.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
const MINUTE = 60_000;
const PAGE = 'https://www.gov.example/apply';
const OTHER_PAGE = 'https://shop.example/checkout';
const ASK: OfferRequest = { tabId: 1, pageKey: PAGE, visible: true };
const ASK_OTHER: OfferRequest = { tabId: 2, pageKey: OTHER_PAGE, visible: true };
const EMPTY: GovernorRecord = { offerTimes: [], dismissedAt: {}, resetAt: {} };

let fake: ChromeFake;

function signal(type: SignalType, time: number, pageKey = PAGE): StruggleSignal {
  return { type, pageKey, time, weight: SIGNAL_WEIGHTS[type] };
}

function tab(pageKey: string, flags: Partial<TabRecord> = {}): TabRecord {
  return { pageKey, typing: false, bubbleShown: false, consentPageKey: null, guiding: false, errorPrints: [], formSent: false, ...flags };
}

const TABS = { 1: tab(PAGE), 2: tab(OTHER_PAGE) };

/** Saves state in which every rule passes for both tabs: a Rage_Click on each Page just before NOW. */
async function saveAllowable(governor: GovernorRecord = EMPTY, offerBudget = 3): Promise<void> {
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, offerBudget }, governor });
  await fake.storage.session.set({
    signals: { [PAGE]: [signal('rage-click', NOW - 1)], [OTHER_PAGE]: [signal('rage-click', NOW - 1, OTHER_PAGE)] },
    tabs: TABS,
  });
}

async function saved(): Promise<{ governor: unknown; tabs: unknown }> {
  const [{ governor }, { tabs }] = await Promise.all([fake.storage.local.get('governor'), fake.storage.session.get('tabs')]);
  return { governor, tabs };
}

beforeEach(() => {
  fake = installChromeFake();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('decideOffer', () => {
  it('gives the last place in the Offer_Budget to only one of two tabs that ask at once (1.9, 3.1)', async () => {
    const earlier = NOW - 10 * MINUTE;
    await saveAllowable({ ...EMPTY, offerTimes: [earlier] }, 2);
    const decisions = await Promise.all([decideOffer(ASK), decideOffer(ASK_OTHER)]);
    // Tab 1 asked first. Its offer and Speech_Bubble flag were saved before it got its reply,
    // so tab 2 found a Speech_Bubble shown.
    expect(decisions).toEqual([{ allow: true }, { allow: false, reason: 'bubble' }]);
    expect(await saved()).toEqual({
      governor: { offerTimes: [earlier, NOW], dismissedAt: {}, resetAt: { [PAGE]: NOW } },
      tabs: { ...TABS, 1: tab(PAGE, { bubbleShown: true }) },
    });
    // Once the User closes the offer, the Offer_Budget holds tab 2 back until the earlier offer leaves the hour.
    await fake.storage.session.set({ tabs: TABS });
    expect(await decideOffer(ASK_OTHER)).toEqual({ allow: false, reason: 'budget', retryAt: earlier + ROLLING_HOUR_MS });
  });

  it.each([
    ['another tab is typing', { typing: true }, 'typing'],
    ['another tab shows a Speech_Bubble', { bubbleShown: true }, 'bubble'],
  ] as const)('denies while %s', async (_, flags, reason) => {
    await saveAllowable();
    await fake.storage.session.set({ tabs: { ...TABS, 2: tab(OTHER_PAGE, flags) } });
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason });
  });

  it('saves a TabRecord with the Speech_Bubble flag for a tab that has none yet', async () => {
    await saveAllowable();
    expect(await decideOffer({ tabId: 3, pageKey: PAGE, visible: true })).toEqual({ allow: true });
    expect((await saved()).tabs).toEqual({ ...TABS, 3: tab(PAGE, { bubbleShown: true }) });
  });
});

describe('saveSummon and saveDismissal', () => {
  it("saves resetAt on a Summon, so the Page's earlier signals stop counting, and adds no offer time (1.10, 3.7)", async () => {
    await saveAllowable();
    await saveSummon(PAGE);
    expect((await saved()).governor).toEqual({ ...EMPTY, resetAt: { [PAGE]: NOW } });
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'confidence' });
  });

  it('saves dismissedAt on a Dismissal and holds back offers on that Page_Key until the cooldown ends (2.6)', async () => {
    await saveAllowable();
    await saveDismissal(PAGE);
    expect((await saved()).governor).toEqual({ ...EMPTY, dismissedAt: { [PAGE]: NOW } });
    const ends = NOW + DISMISS_COOLDOWN_MS;
    vi.setSystemTime(ends - 1);
    await fake.storage.session.set({ signals: { [PAGE]: [signal('rage-click', ends - 1)] } });
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'cooldown', retryAt: ends });
    vi.setSystemTime(ends);
    expect(await decideOffer(ASK)).toEqual({ allow: true });
  });
});

describe('when the stored state cannot be read (3.13)', () => {
  it.each([
    ['an Offer_Budget above 10', 'local', { settings: { ...DEFAULT_SETTINGS, offerBudget: 11 } }],
    ['an Offer_Budget saved as text', 'local', { settings: { ...DEFAULT_SETTINGS, offerBudget: '3' } }],
    ['a Quiet_Mode that is not true or false', 'local', { settings: { ...DEFAULT_SETTINGS, quietMode: 'off' } }],
    ['settings without Quiet_Mode', 'local', { settings: { offerBudget: 3 } }],
    ['a damaged governor record', 'local', { governor: { ...EMPTY, offerTimes: [String(NOW)] } }],
    ['a damaged TabRecord', 'session', { tabs: { ...TABS, 2: { pageKey: OTHER_PAGE, bubbleShown: false } } }],
    ['a damaged Struggle_Signal', 'session', { signals: { [PAGE]: [{ type: 'rage-click', pageKey: PAGE, time: 'now' }] } }],
  ] as const)('denies with reason unreadable for %s, and decides normally once it is valid again', async (_, area, damage) => {
    await saveAllowable();
    const valid = await fake.storage[area].get(Object.keys(damage));
    await fake.storage[area].set(damage);
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
    await fake.storage[area].set(valid);
    expect(await decideOffer(ASK)).toEqual({ allow: true });
  });

  it.each(['local', 'session'] as const)(
    'denies with reason unreadable while a chrome.storage.%s read fails, and decides normally once it works',
    async (area) => {
      await saveAllowable();
      vi.spyOn(fake.storage[area], 'get').mockRejectedValueOnce(new Error('Read failed'));
      expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
      expect(await decideOffer(ASK)).toEqual({ allow: true });
    },
  );

  it('turns an allow into a denial when the offer cannot be saved, so no Speech_Bubble is shown', async () => {
    await saveAllowable();
    vi.spyOn(fake.storage.local, 'set').mockRejectedValueOnce(new Error('Write failed'));
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
    expect(await saved()).toEqual({ governor: EMPTY, tabs: TABS });
    // When only the Speech_Bubble flag fails to save, the offer counts against the Offer_Budget but is never shown.
    vi.spyOn(fake.storage.session, 'set').mockRejectedValueOnce(new Error('Write failed'));
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
    expect(await saved()).toEqual({ governor: { offerTimes: [NOW], dismissedAt: {}, resetAt: { [PAGE]: NOW } }, tabs: TABS });
  });

  it('leaves a damaged governor record as it is after a Summon or a Dismissal, so offers stay denied', async () => {
    const damaged = { ...EMPTY, offerTimes: [String(NOW)] };
    await saveAllowable();
    await fake.storage.local.set({ governor: damaged });
    await saveSummon(PAGE);
    await saveDismissal(PAGE);
    expect((await saved()).governor).toEqual(damaged);
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
  });

  it('replaces a damaged governor record with an empty one at the next browser start, and then decides normally', async () => {
    await saveAllowable();
    await fake.storage.local.set({ governor: { ...EMPTY, dismissedAt: [NOW] } });
    expect(await decideOffer(ASK)).toEqual({ allow: false, reason: 'unreadable' });
    await replaceDamagedRecord();
    expect((await saved()).governor).toEqual(EMPTY);
    expect(await decideOffer(ASK)).toEqual({ allow: true });
  });

  it('leaves a readable or missing governor record as it is at a browser start', async () => {
    const readable = { offerTimes: [NOW - MINUTE], dismissedAt: { [OTHER_PAGE]: NOW - MINUTE }, resetAt: {} };
    await saveAllowable(readable);
    await replaceDamagedRecord();
    expect((await saved()).governor).toEqual(readable);
    await fake.storage.local.remove('governor');
    await replaceDamagedRecord();
    expect(await fake.storage.local.get('governor')).toEqual({});
  });
});
