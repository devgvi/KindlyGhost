// Generators and the host harness for the Interruption_Governor property tests (design.md
// "Correctness Properties", properties 1 to 4 and 10 to 12).
//
// The harness plays the service worker host. It keeps the stored Governor_State with the same
// pure updates as the extension (src/governor/state.ts), plus the per-tab flags, the
// Struggle_Signals, and the settings. It calls decide() after every event for every open tab,
// when typing ends, and at each retryAt, which is more often than the real host asks, so each
// rule is tested at more moments than the extension would test it.
import fc from 'fast-check';
import { decide } from '../../../src/governor/decide.ts';
import { emptyRecord, recordDismissal, recordOffer, recordSummon } from '../../../src/governor/state.ts';
import {
  DISMISS_COOLDOWN_MS,
  ROLLING_HOUR_MS,
  SIGNAL_LIFETIME_MS,
  SIGNAL_WEIGHTS,
  TYPING_WINDOW_MS,
} from '../../../src/shared/constants.ts';
import type { DecideInput, Decision, GovernorRecord, SignalType, StruggleSignal } from '../../../src/shared/types.ts';

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
/** The clock reading when a scenario starts. */
export const T0 = Date.UTC(2026, 10, 13, 9, 0, 0);
export const PAGE_KEYS: readonly string[] = [
  'https://www.gov.example/apply',
  'https://www.gov.example/apply/step-2',
  'https://shop.example/checkout',
  'https://news.example/',
];
export const SIGNAL_TYPES: readonly SignalType[] = ['hesitation', 'rage-click', 'repeated-error', 'abandoned-form'];
const MAX_TABS = 6;
const WINDOWS = 2;

function pageAt(index: number): string {
  const pageKey = PAGE_KEYS[index % PAGE_KEYS.length];
  if (pageKey === undefined) throw new Error('PAGE_KEYS is empty');
  return pageKey;
}

function mapTimes(times: Readonly<Record<string, number>>, change: (time: number) => number): Record<string, number> {
  return Object.fromEntries(Object.entries(times).map(([pageKey, time]) => [pageKey, change(time)]));
}

function withoutPage(times: Readonly<Record<string, number>>, pageKey: string): Record<string, number> {
  return Object.fromEntries(Object.entries(times).filter(([key]) => key !== pageKey));
}

// DecideInput values (properties 2, 10, and 12)

const pageKeyArb = fc.constantFrom(...PAGE_KEYS);

/** An offset from now, with the edges of each time limit more likely than other values. */
const offsetArb = fc.oneof(
  { weight: 4, arbitrary: fc.integer({ min: -2 * HOUR, max: HOUR }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      0,
      1,
      -1,
      -ROLLING_HOUR_MS,
      -ROLLING_HOUR_MS + 1,
      -DISMISS_COOLDOWN_MS,
      -DISMISS_COOLDOWN_MS + 1,
      -SIGNAL_LIFETIME_MS,
      -SIGNAL_LIFETIME_MS + 1,
    ),
  },
);
export interface DecideInputOptions {
  /** The Page_Keys to use, in place of PAGE_KEYS. */
  pageKey?: fc.Arbitrary<string>;
  /** Long lists: up to 300 signals, 50 offer times, and 60 Page_Keys per record, in place of about 12. */
  long?: boolean;
}

/** Any DecideInput, including null state or settings, and times later than now. */
export function anyDecideInputWith(options: DecideInputOptions = {}): fc.Arbitrary<DecideInput> {
  const pageKey = options.pageKey ?? pageKeyArb;
  // `size: 'max'` lets lengths reach the maximum, which fast-check's default size would cap near 10.
  const long = options.long === true;
  const list = <T>(item: fc.Arbitrary<T>, maxLength: number): fc.Arbitrary<T[]> =>
    fc.array(item, long ? { maxLength, size: 'max' } : { maxLength: 12 });
  const timesByPage = fc.dictionary(pageKey, offsetArb, long ? { noNullPrototype: true, maxKeys: 60, size: 'max' } : { noNullPrototype: true });
  // fast-check builds about half its objects without a prototype unless told not to. Real
  // inputs come from chrome.storage and the host, and are plain objects.
  const plain = { noNullPrototype: true } as const;
  return fc
    .record({
      pageKey,
      now: fc.integer({ min: T0 - 24 * HOUR, max: T0 + 24 * HOUR }),
      signals: list(fc.record({ type: fc.constantFrom(...SIGNAL_TYPES), pageKey, offset: offsetArb }, plain), 300),
      state: fc.option(
        fc.record({
          offerTimes: list(offsetArb, 50),
          dismissedAt: timesByPage,
          resetAt: timesByPage,
          activeTyping: fc.boolean(),
        }, plain),
        { freq: 10 },
      ),
      settings: fc.option(fc.record({ offerBudget: fc.integer({ min: 0, max: 10 }), quietMode: fc.boolean() }, plain), { freq: 10 }),
      visible: fc.boolean(),
      speechBubbleShown: fc.boolean(),
    }, plain)
    .map(toDecideInput);
}

/** Turns generated offsets into times around the generated now. */
function toDecideInput({
  now,
  signals,
  state,
  ...rest
}: {
  pageKey: string;
  now: number;
  signals: { type: SignalType; pageKey: string; offset: number }[];
  state: { offerTimes: number[]; dismissedAt: Record<string, number>; resetAt: Record<string, number>; activeTyping: boolean } | null;
  settings: { offerBudget: number; quietMode: boolean } | null;
  visible: boolean;
  speechBubbleShown: boolean;
}): DecideInput {
  return {
    ...rest,
    now,
    signals: signals.map(({ type, pageKey, offset }) => ({ type, pageKey, time: now + offset, weight: SIGNAL_WEIGHTS[type] })),
    state:
      state === null
        ? null
        : {
            offerTimes: state.offerTimes.map((offset) => now + offset),
            dismissedAt: mapTimes(state.dismissedAt, (offset) => now + offset),
            resetAt: mapTimes(state.resetAt, (offset) => now + offset),
            activeTyping: state.activeTyping,
          },
  };
}

/** Any DecideInput from PAGE_KEYS, with lists of up to about 12 items. */
export const anyDecideInput: fc.Arbitrary<DecideInput> = anyDecideInputWith();

/** Changes an input as little as needed for every rule to pass, with the given Offer_Budget. */
function makeAllowable(input: DecideInput, offerBudget: number): DecideInput {
  const { pageKey, now } = input;
  const state = input.state ?? { ...emptyRecord(), activeTyping: false };
  const isRecent = (time: number): boolean => now - time < ROLLING_HOUR_MS;
  return {
    ...input,
    // A Rage_Click now lifts the Page above the Confidence_Threshold on its own.
    signals: [...input.signals, { type: 'rage-click', pageKey, time: now, weight: SIGNAL_WEIGHTS['rage-click'] }],
    state: {
      offerTimes: [...state.offerTimes.filter((time) => !isRecent(time)), ...state.offerTimes.filter(isRecent).slice(0, offerBudget - 1)],
      dismissedAt: withoutPage(state.dismissedAt, pageKey),
      resetAt: withoutPage(state.resetAt, pageKey),
      activeTyping: false,
    },
    settings: { offerBudget, quietMode: false },
    visible: true,
    speechBubbleShown: false,
  };
}

/** Inputs that every rule passes, so that a property can force one condition and expect a denial. */
export const allowableDecideInput: fc.Arbitrary<DecideInput> = fc
  .tuple(anyDecideInput, fc.integer({ min: 1, max: 10 }))
  .map(([input, offerBudget]) => makeAllowable(input, offerBudget));

/** Mostly inputs that would otherwise be allowed, plus any input. */
export const decideInput: fc.Arbitrary<DecideInput> = fc.oneof(
  { weight: 3, arbitrary: allowableDecideInput },
  { weight: 1, arbitrary: anyDecideInput },
);

// Event sequences for the host harness (properties 1, 3, 4, and 11)

/**
 * One event. `tab` is an index into the open tabs, taken modulo their number, so every event
 * targets a tab that exists. A signal goes to a Visible_Page, as the Watcher records signals
 * only there. `page` indexes PAGE_KEYS, and `window` is 0 or 1.
 */
export type EventBody =
  | { kind: 'signal'; tab: number; type: SignalType; count: number }  // a burst of Struggle_Signals on a Visible_Page
  | { kind: 'typing'; tab: number }                                    // a key press in a field, typing for TYPING_WINDOW_MS
  | { kind: 'focus'; tab: number }                                     // the tab becomes its window's active tab
  | { kind: 'minimize'; window: number; minimized: boolean }
  | { kind: 'open-tab'; window: number; page: number }
  | { kind: 'navigate'; tab: number; page: number }                    // a new document, or a reload of the same Page
  | { kind: 'close-tab'; tab: number }
  | { kind: 'respond'; response: 'accept' | 'dismiss' | 'ignore' }     // the User answers the shown offer
  | { kind: 'close-bubble'; tab: number }                              // the User closes a bubble that holds no offer
  | { kind: 'summon'; tab: number; source: 'toolbar' | 'shortcut' }
  | { kind: 'scam-warning'; tab: number }
  | { kind: 'settings'; offerBudget: number; quietMode: boolean }
  | { kind: 'restart' }                                                // Chrome restarts and restores the tabs
  | { kind: 'tick' }                                                   // time passes
  | { kind: 'clock-jump'; by: number };                                // the computer's clock is set back by `by` ms (see runHost)
export type EventKind = EventBody['kind'];
/** An event, `after` ms of real time after the previous one. */
export type HostEvent = EventBody & { after: number };

export interface Scenario {
  tabs: { window: number; page: number }[];
  settings: { offerBudget: number; quietMode: boolean };
  events: HostEvent[];
}

export interface ScenarioOptions {
  /** Changes to DEFAULT_WEIGHTS, such as { 'clock-jump': 3 }. A weight of 0 leaves the event out. */
  weights?: Partial<Record<EventKind, number>>;
  maxEvents?: number;
  /** Real time between events, in place of the default mix of the same instant up to 70 minutes. */
  after?: fc.Arbitrary<number>;
  /** How many of PAGE_KEYS the tabs use, from the first. Fewer Pages put the same Page in more tabs. */
  pages?: number;
  /** The starting settings and those that settings events choose, in place of the default mix. */
  settings?: fc.Arbitrary<{ offerBudget: number; quietMode: boolean }>;
}

/** How often each event kind is generated. Clock jumps are off, so times never go down. */
export const DEFAULT_WEIGHTS: Readonly<Record<EventKind, number>> = {
  signal: 12,
  respond: 8,
  'close-bubble': 6,
  tick: 4,
  typing: 4,
  focus: 4,
  summon: 2,
  'scam-warning': 2,
  settings: 2,
  minimize: 1,
  'open-tab': 2,
  navigate: 2,
  'close-tab': 1,
  restart: 1,
  'clock-jump': 0,
};

const tabIndex = fc.nat(2 * MAX_TABS);
const windowIndex = fc.nat(WINDOWS - 1);
/** Small budgets are reached often, so they are the most likely. */
export const offerBudgetArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(0) },
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 3 }) },
  { weight: 2, arbitrary: fc.integer({ min: 4, max: 10 }) },
);
const quietModeArb = fc.oneof({ weight: 7, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) });
/** Real time since the previous event, from the same instant up to more than an hour. */
const afterArb = fc.oneof(
  { weight: 2, arbitrary: fc.constant(0) },
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 5 * SECOND }) },
  { weight: 4, arbitrary: fc.integer({ min: 5 * SECOND, max: 3 * MINUTE }) },
  { weight: 2, arbitrary: fc.integer({ min: 3 * MINUTE, max: 20 * MINUTE }) },
  { weight: 1, arbitrary: fc.integer({ min: 20 * MINUTE, max: 70 * MINUTE }) },
);

const defaultSettings = fc.record({ offerBudget: offerBudgetArb, quietMode: quietModeArb });

/** The events, with Page indexes from pageIndex and settings from settingsArb. */
const bodies = (
  pageIndex: fc.Arbitrary<number>,
  settingsArb: fc.Arbitrary<{ offerBudget: number; quietMode: boolean }>,
): { readonly [K in EventKind]: fc.Arbitrary<Extract<EventBody, { kind: K }>> } => ({
  signal: fc.record({
    kind: fc.constant('signal' as const),
    tab: tabIndex,
    type: fc.constantFrom(...SIGNAL_TYPES),
    count: fc.integer({ min: 1, max: 3 }),
  }),
  typing: fc.record({ kind: fc.constant('typing' as const), tab: tabIndex }),
  focus: fc.record({ kind: fc.constant('focus' as const), tab: tabIndex }),
  minimize: fc.record({ kind: fc.constant('minimize' as const), window: windowIndex, minimized: fc.boolean() }),
  'open-tab': fc.record({ kind: fc.constant('open-tab' as const), window: windowIndex, page: pageIndex }),
  navigate: fc.record({ kind: fc.constant('navigate' as const), tab: tabIndex, page: pageIndex }),
  'close-tab': fc.record({ kind: fc.constant('close-tab' as const), tab: tabIndex }),
  respond: fc.record({ kind: fc.constant('respond' as const), response: fc.constantFrom('accept' as const, 'dismiss' as const, 'ignore' as const) }),
  'close-bubble': fc.record({ kind: fc.constant('close-bubble' as const), tab: tabIndex }),
  summon: fc.record({ kind: fc.constant('summon' as const), tab: tabIndex, source: fc.constantFrom('toolbar' as const, 'shortcut' as const) }),
  'scam-warning': fc.record({ kind: fc.constant('scam-warning' as const), tab: tabIndex }),
  settings: settingsArb.map((settings) => ({ kind: 'settings' as const, ...settings })),
  restart: fc.record({ kind: fc.constant('restart' as const) }),
  tick: fc.record({ kind: fc.constant('tick' as const) }),
  'clock-jump': fc.record({
    kind: fc.constant('clock-jump' as const),
    // Small changes stay inside a 10-minute cooldown, and large ones go back past its start.
    by: fc.oneof(fc.integer({ min: -10 * MINUTE, max: -1 }), fc.integer({ min: -3 * HOUR, max: -10 * MINUTE })),
  }),
});

/** A starting set of tabs and settings, then a sequence of events. */
export function scenarioArb(options: ScenarioOptions = {}): fc.Arbitrary<Scenario> {
  const weights = { ...DEFAULT_WEIGHTS, ...options.weights };
  const pageIndex = fc.nat(Math.min(options.pages ?? PAGE_KEYS.length, PAGE_KEYS.length) - 1);
  const settingsArb = options.settings ?? defaultSettings;
  const arbitraries = bodies(pageIndex, settingsArb);
  const kinds = (Object.keys(weights) as EventKind[]).filter((kind) => weights[kind] > 0);
  const body = fc.oneof(...kinds.map((kind): fc.WeightedArbitrary<EventBody> => ({ weight: weights[kind], arbitrary: arbitraries[kind] })));
  return fc.record({
    tabs: fc.array(fc.record({ window: windowIndex, page: pageIndex }), { minLength: 1, maxLength: 4 }),
    settings: settingsArb,
    // `size: 'max'` lets lengths reach maxLength, which fast-check's default size would cap near 10.
    events: fc.array(
      fc.tuple(options.after ?? afterArb, body).map(([after, event]): HostEvent => ({ ...event, after })),
      { minLength: 1, maxLength: options.maxEvents ?? 120, size: 'max' },
    ),
  });
}

// The host harness

export interface DecisionEntry {
  type: 'decision';
  tab: number;
  /** The settings in force, which the harness can always read. */
  settings: { offerBudget: number; quietMode: boolean };
  input: DecideInput;
  decision: Decision;
}

export interface EventEntry {
  type: 'event';
  event: HostEvent;
  /** The clock reading once the event has happened. */
  now: number;
  /** The Page the event happened on, when it has one. */
  pageKey?: string;
  /** What the event wrote to the Governor_State. */
  recorded?: 'dismissal' | 'summon';
  /** The stored record before and after the event, before any decision that follows it. */
  before: GovernorRecord;
  after: GovernorRecord;
}

export type LogEntry = EventEntry | DecisionEntry;

export function isDecision(entry: LogEntry): entry is DecisionEntry {
  return entry.type === 'decision';
}

interface TabModel {
  id: number;
  window: number;
  pageKey: string;
  typingUntil: number; // the real time when typing ends
  offer: boolean;      // the Speech_Bubble shows an Unsolicited_Offer
  content: boolean;    // it shows help after an accept or a Summon
  warnings: number;    // Scam_Warning cards in the Speech_Bubble
}

/**
 * Plays a scenario and returns everything that happened, in order. Like the extension, it keeps
 * the governor record and the settings across restarts (chrome.storage.local) and loses the
 * signals and the per-tab flags (chrome.storage.session and the content scripts).
 *
 * Two times move separately: real time, which runs the content scripts' timers, and the
 * computer's clock, which gives `now`. They differ by `offset`, which changes only when the
 * clock is set back, so a retry waits the real time it planned, as a setTimeout() would.
 *
 * Setting the clock back never goes past the end of a cooldown that has already ended. The
 * properties cover clock changes during a cooldown (Property 3), and once a cooldown has ended
 * the host may prune its Dismissal (src/governor/state.ts), so an older clock reading could
 * no longer find it.
 */
export function runHost(scenario: Scenario): LogEntry[] {
  const log: LogEntry[] = [];
  let real = 0;
  let offset = T0;
  const clock = (): number => real + offset;
  /** The clock time of each Dismissal whose cooldown has not ended yet. */
  let running: number[] = [];
  /** The latest end of a cooldown that has ended, which the clock never goes back past. */
  let floor = Number.NEGATIVE_INFINITY;
  const noteClock = (now: number): void => {
    for (const dismissedAt of running) {
      if (now >= dismissedAt + DISMISS_COOLDOWN_MS) floor = Math.max(floor, dismissedAt + DISMISS_COOLDOWN_MS);
    }
    running = running.filter((dismissedAt) => now < dismissedAt + DISMISS_COOLDOWN_MS);
  };
  let record: GovernorRecord = emptyRecord();
  let settings = { ...scenario.settings };
  let signals: Record<string, StruggleSignal[]> = {};
  const tabs: TabModel[] = [];
  const activeTab = new Map<number, number>(); // window → active tab id
  const minimized = new Set<number>();
  const wakeups: { real: number; tab: number }[] = []; // when a tab asks again
  let nextTabId = 1;

  const openTab = (window: number, page: number): void => {
    if (tabs.length >= MAX_TABS) return;
    const tab: TabModel = {
      id: nextTabId++,
      window,
      pageKey: pageAt(page),
      typingUntil: Number.NEGATIVE_INFINITY,
      offer: false,
      content: false,
      warnings: 0,
    };
    tabs.push(tab);
    activeTab.set(window, tab.id);
  };
  const pick = (index: number, from: TabModel[] = tabs): TabModel | undefined => from[index % Math.max(from.length, 1)];
  const isVisible = (tab: TabModel): boolean => activeTab.get(tab.window) === tab.id && !minimized.has(tab.window);
  const showsBubble = (tab: TabModel): boolean => tab.offer || tab.content || tab.warnings > 0;
  const wakeAt = (at: number, tabId: number): void => {
    if (!wakeups.some((wakeup) => wakeup.real === at && wakeup.tab === tabId)) wakeups.push({ real: at, tab: tabId });
  };
  /** A new document, or a restart: the content script starts again with nothing shown. */
  const clearFlags = (tab: TabModel): void => {
    Object.assign(tab, { typingUntil: Number.NEGATIVE_INFINITY, offer: false, content: false, warnings: 0 });
  };

  const ask = (tab: TabModel): void => {
    const now = clock();
    noteClock(now);
    const input: DecideInput = {
      pageKey: tab.pageKey,
      signals: signals[tab.pageKey] ?? [],
      state: { ...record, activeTyping: tabs.some((other) => real < other.typingUntil) },
      settings: { ...settings },
      visible: isVisible(tab),
      speechBubbleShown: tabs.some(showsBubble),
      now,
    };
    const decision = decide(input);
    log.push({ type: 'decision', tab: tab.id, settings: { ...settings }, input, decision });
    if (decision.allow) {
      record = recordOffer(record, tab.pageKey, now);
      tab.offer = true;
    } else if (decision.retryAt !== undefined) {
      wakeAt(real + (decision.retryAt - now), tab.id);
    }
  };

  /** Lets each tab whose wakeup comes up to the given real time ask again, in time order. */
  const runWakeups = (until: number): void => {
    for (;;) {
      let next: { real: number; tab: number } | undefined;
      for (const wakeup of wakeups) if (wakeup.real <= until && (next === undefined || wakeup.real < next.real)) next = wakeup;
      if (next === undefined) return;
      wakeups.splice(wakeups.indexOf(next), 1);
      const tab = tabs.find((candidate) => candidate.id === next.tab);
      if (tab === undefined) continue;
      real = next.real;
      ask(tab);
    }
  };

  for (const tab of scenario.tabs) openTab(tab.window, tab.page);

  for (const event of scenario.events) {
    const target = real + event.after;
    runWakeups(target);
    real = target;
    const now = clock();
    noteClock(now);
    const before = record;
    let pageKey: string | undefined;
    let recorded: EventEntry['recorded'];

    switch (event.kind) {
      case 'signal': {
        const tab = pick(event.tab, tabs.filter(isVisible));
        if (tab === undefined) break;
        pageKey = tab.pageKey;
        // The host keeps signals per Page_Key and prunes them at SIGNAL_LIFETIME_MS.
        const kept = (signals[pageKey] ?? []).filter((signal) => now - signal.time < SIGNAL_LIFETIME_MS);
        const burst = Array.from({ length: event.count }, () => ({
          type: event.type,
          pageKey: tab.pageKey,
          time: now,
          weight: SIGNAL_WEIGHTS[event.type],
        }));
        signals = { ...signals, [pageKey]: [...kept, ...burst] };
        break;
      }
      case 'typing': {
        const tab = pick(event.tab);
        if (tab === undefined) break;
        tab.typingUntil = real + TYPING_WINDOW_MS;
        // When typing ends, the host decides again for every tab.
        for (const other of tabs) wakeAt(tab.typingUntil, other.id);
        break;
      }
      case 'focus': {
        const tab = pick(event.tab);
        if (tab !== undefined) activeTab.set(tab.window, tab.id);
        break;
      }
      case 'minimize':
        if (event.minimized) minimized.add(event.window);
        else minimized.delete(event.window);
        break;
      case 'open-tab':
        openTab(event.window, event.page);
        break;
      case 'navigate': {
        const tab = pick(event.tab);
        if (tab === undefined) break;
        // A new document closes the offer and every other part of the Speech_Bubble (2.10).
        clearFlags(tab);
        tab.pageKey = pageAt(event.page);
        pageKey = tab.pageKey;
        break;
      }
      case 'close-tab': {
        const tab = pick(event.tab);
        if (tab === undefined) break;
        tabs.splice(tabs.indexOf(tab), 1);
        if (activeTab.get(tab.window) === tab.id) {
          const other = tabs.filter((candidate) => candidate.window === tab.window).at(-1);
          if (other === undefined) activeTab.delete(tab.window);
          else activeTab.set(tab.window, other.id);
        }
        break;
      }
      case 'respond': {
        const tab = tabs.find((candidate) => candidate.offer);
        if (tab === undefined || event.response === 'ignore') break;
        pageKey = tab.pageKey;
        tab.offer = false;
        if (event.response === 'accept') tab.content = true;
        if (event.response === 'dismiss') {
          record = recordDismissal(record, tab.pageKey, now);
          recorded = 'dismissal';
          running.push(now);
        }
        break;
      }
      case 'close-bubble': {
        const tab = pick(event.tab, tabs.filter((candidate) => candidate.content || candidate.warnings > 0));
        if (tab === undefined) break;
        pageKey = tab.pageKey;
        tab.content = false;
        tab.warnings = 0;
        break;
      }
      case 'summon': {
        const tab = pick(event.tab);
        if (tab === undefined) break;
        pageKey = tab.pageKey;
        // While an offer or a warning is shown, the shortcut only moves focus (14.8).
        if (event.source === 'shortcut' && (tab.offer || tab.warnings > 0)) break;
        // A toolbar Summon replaces a shown offer, as accepting it would.
        tab.offer = false;
        tab.content = true;
        record = recordSummon(record, tab.pageKey, now);
        recorded = 'summon';
        break;
      }
      case 'scam-warning': {
        const tab = pick(event.tab);
        if (tab === undefined) break;
        pageKey = tab.pageKey;
        tab.warnings += 1;
        break;
      }
      case 'settings':
        settings = { offerBudget: event.offerBudget, quietMode: event.quietMode };
        break;
      case 'restart':
        signals = {};
        wakeups.length = 0;
        for (const tab of tabs) clearFlags(tab);
        break;
      case 'tick':
        break;
      case 'clock-jump':
        offset = Math.max(offset + event.by, Math.min(offset, floor - real));
        break;
    }

    log.push({ type: 'event', event, now: clock(), pageKey, recorded, before, after: record });
    for (const tab of [...tabs]) ask(tab);
  }
  return log;
}
