// The Interruption_Governor host in the service worker (design.md "Interruption_Governor host"
// and "Interruption_Governor"). It runs decide() over the stored state one decision at a time,
// and on allow it saves the offer before it replies, so two tabs cannot both take the last
// place in the Offer_Budget (3.1). Chrome stops the worker when it is idle, so each decision
// reads its inputs from storage again, and only the queue lives in memory.
import { decide } from '../governor/decide.ts';
import { emptyRecord, parseGovernorRecord, recordDismissal, recordOffer, recordSummon } from '../governor/state.ts';
import { SIGNAL_WEIGHTS } from '../shared/constants.ts';
import { SETTING_RULES } from '../shared/settings.ts';
import type { DecideInput, Decision, GovernorRecord, SignalType, StruggleSignal, TabRecord } from '../shared/types.ts';
import { readLocal, readSession, writeLocal, writeSession } from './storage.ts';

/** A tab asks whether it may show an Unsolicited_Offer on its Page now. */
export interface OfferRequest {
  tabId: number;
  pageKey: string;
  /** Whether the Page is a Visible_Page, which tabs.ts works out from tab.active and the window state (3.8). */
  visible: boolean;
}

type GovernorSettings = NonNullable<DecideInput['settings']>;

/** The stored inputs of a decision, once every part has passed its check. */
interface Stored {
  record: GovernorRecord;
  tabs: Record<number, TabRecord>;
  signals: StruggleSignal[];
}

// One decision at a time

let queueEnd: Promise<unknown> = Promise.resolve();

/**
 * Runs a task once every task queued before it has ended, so no two tasks read and write the
 * stored state at the same time. decideOffer(), saveSummon(), saveDismissal(), and
 * replaceDamagedRecord() run this way. tabs.ts and the watch-event handler should run their
 * changes to the `tabs` and `signals` session keys this way too. A task must not wait for any
 * of these five functions, because the call it waits for starts only after the task itself ends.
 */
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const result = queueEnd.then(() => task());
  queueEnd = result.catch(() => undefined);
  return result;
}

/**
 * Decides whether the tab may show an Unsolicited_Offer on its Page now. On allow, it first
 * saves the offer time and the Page's resetAt in the `governor` record and the tab's
 * Speech_Bubble flag in its TabRecord, so every later decision, in any tab, counts the offer
 * and sees the Speech_Bubble (1.10, 3.1, 3.9). A save that fails turns the allow into a denial
 * with reason unreadable. A denial that ends with time carries retryAt, when the tab should ask
 * again, because Chrome drops the worker's timers when it stops the worker.
 */
export function decideOffer(request: OfferRequest): Promise<Decision> {
  return inTurn(() => decideNow(request));
}

/**
 * Saves a Summon on the Page: its resetAt, so the Struggle_Signals recorded up to now stop
 * counting (1.10). A Summon adds nothing to the Offer_Budget (3.7). Rejects when storage fails.
 */
export function saveSummon(pageKey: string): Promise<void> {
  return inTurn(() => saveChange((record, now) => recordSummon(record, pageKey, now)));
}

/**
 * Saves a Dismissal on the Page: its dismissedAt, which holds back offers for that Page_Key in
 * every tab for DISMISS_COOLDOWN_MS, also after a restart (2.6). Rejects when storage fails.
 */
export function saveDismissal(pageKey: string): Promise<void> {
  return inTurn(() => saveChange((record, now) => recordDismissal(record, pageKey, now)));
}

/**
 * Replaces a damaged `governor` record with an empty one. The service worker calls it at each
 * browser start (runtime.onStartup), in turn with every decision. Until then every decision
 * denies with reason unreadable, and Summons and Dismissals leave the record as it is (3.13).
 * The empty record forgets the offers and Dismissals that the damaged one held, which no one can
 * read anyway. A readable or missing record stays as it is. Rejects when storage fails, and
 * then changes nothing.
 */
export function replaceDamagedRecord(): Promise<void> {
  return inTurn(async () => {
    const { governor } = await readLocal('governor');
    if (parseGovernorRecord(governor) === null) await writeLocal({ governor: emptyRecord() });
  });
}

/** Active_Typing: true while any tab's typing flag is set (3.4). tabs.ts reads it this way too. */
export function anyTyping(tabs: Readonly<Record<number, TabRecord>>): boolean {
  return Object.values(tabs).some((tab) => tab.typing);
}

/** Whether the Ghost_UI shows a Speech_Bubble on any Page, visible or not (3.9). */
export function anyBubbleShown(tabs: Readonly<Record<number, TabRecord>>): boolean {
  return Object.values(tabs).some((tab) => tab.bubbleShown);
}

async function decideNow({ tabId, pageKey, visible }: OfferRequest): Promise<Decision> {
  const { stored, settings } = await readInputs(pageKey);
  const now = Date.now();
  const decision = decide({
    pageKey,
    signals: stored?.signals ?? [],
    state: stored === null ? null : { ...stored.record, activeTyping: anyTyping(stored.tabs) },
    settings,
    visible,
    speechBubbleShown: stored !== null && anyBubbleShown(stored.tabs),
    now,
  });
  if (!decision.allow || stored === null) return decision;
  try {
    // The offer time goes first. If the Speech_Bubble flag then fails to save, the offer
    // counts against the Offer_Budget but is never shown, which fails closed.
    await writeLocal({ governor: recordOffer(stored.record, pageKey, now) });
    await writeSession({
      tabs: { ...stored.tabs, [tabId]: { ...(stored.tabs[tabId] ?? newTabRecord(pageKey)), pageKey, bubbleShown: true } },
    });
  } catch {
    return { allow: false, reason: 'unreadable' };
  }
  return decision;
}

/**
 * Saves one change to the `governor` record. A damaged record stays as it is: replacing it
 * would forget the offers it holds and free places in the Offer_Budget, so decisions keep
 * failing closed instead (3.1, 3.13), until replaceDamagedRecord() replaces it at the next
 * browser start.
 */
async function saveChange(change: (record: GovernorRecord, now: number) => GovernorRecord): Promise<void> {
  const { governor } = await readLocal('governor');
  const record = parseGovernorRecord(governor);
  if (record === null) return;
  await writeLocal({ governor: change(record, Date.now()) });
}

// Reading the stored state

/**
 * Reads what a decision needs. A read that fails, or a stored value that fails its check,
 * gives null, so decide() denies with reason unreadable (3.13). Nothing is kept from one
 * decision to the next, so the host decides normally again as soon as it can read everything.
 */
async function readInputs(pageKey: string): Promise<{ stored: Stored | null; settings: GovernorSettings | null }> {
  const [local, session] = await Promise.all([
    readLocal('governor', 'settings').catch(() => null),
    readSession('signals', 'tabs').catch(() => null),
  ]);
  const record = local === null ? null : parseGovernorRecord(local.governor);
  const tabs = session === null ? null : parseTabRecords(session.tabs);
  const signals = session === null ? null : parsePageSignals(session.signals, pageKey);
  return {
    stored: record !== null && tabs !== null && signals !== null ? { record, tabs, signals } : null,
    settings: local === null ? null : governorSettings(local.settings),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownField(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isSignalType(value: unknown): value is SignalType {
  return typeof value === 'string' && Object.hasOwn(SIGNAL_WEIGHTS, value);
}

function isKeyOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * The Offer_Budget and Quiet_Mode from the stored settings, or null when either is missing or
 * is not a value that the Caregiver_Panel may save (3.13). Install saves DEFAULT_SETTINGS and
 * each update fills in missing keys, so a missing value means the settings are damaged.
 * readSettings() would put the default in its place, which could turn Quiet_Mode off.
 */
function governorSettings(raw: unknown): GovernorSettings | null {
  if (!isObject(raw)) return null;
  const offerBudget = ownField(raw, 'offerBudget');
  const quietMode = ownField(raw, 'quietMode');
  return SETTING_RULES.offerBudget(offerBudget) && SETTING_RULES.quietMode(quietMode) ? { offerBudget, quietMode } : null;
}

/** One stored or reported Struggle_Signal, or null when it is damaged. signals.ts reads signals with this too. */
export function parseSignal(raw: unknown): StruggleSignal | null {
  if (!isObject(raw)) return null;
  const type = ownField(raw, 'type');
  const pageKey = ownField(raw, 'pageKey');
  const time = ownField(raw, 'time');
  const weight = ownField(raw, 'weight');
  if (!isSignalType(type) || typeof pageKey !== 'string' || !isTime(time) || !isTime(weight)) return null;
  return { type, pageKey, time, weight };
}

/**
 * The Page's Struggle_Signals from the stored `signals` record, or null when the record or any
 * of the Page's signals is damaged. A missing record or Page reads as no signals.
 */
function parsePageSignals(raw: unknown, pageKey: string): StruggleSignal[] | null {
  if (raw === undefined) return [];
  if (!isObject(raw)) return null;
  const list = ownField(raw, pageKey);
  if (list === undefined) return [];
  if (!Array.isArray(list)) return null;
  const signals: StruggleSignal[] = [];
  for (const item of list) {
    const signal = parseSignal(item);
    if (signal === null) return null;
    signals.push(signal);
  }
  return signals;
}

/** One tab's TabRecord, or null when it is damaged. */
export function parseTabRecord(raw: unknown): TabRecord | null {
  if (!isObject(raw)) return null;
  const pageKey = ownField(raw, 'pageKey');
  const typing = ownField(raw, 'typing');
  const bubbleShown = ownField(raw, 'bubbleShown');
  const consentPageKey = ownField(raw, 'consentPageKey');
  const guiding = ownField(raw, 'guiding');
  const errorPrints = ownField(raw, 'errorPrints');
  const formSent = ownField(raw, 'formSent');
  if (
    typeof pageKey !== 'string' ||
    typeof typing !== 'boolean' ||
    typeof bubbleShown !== 'boolean' ||
    !isKeyOrNull(consentPageKey) ||
    typeof guiding !== 'boolean' ||
    !isTextList(errorPrints) ||
    typeof formSent !== 'boolean'
  ) {
    return null;
  }
  return { pageKey, typing, bubbleShown, consentPageKey, guiding, errorPrints: [...errorPrints], formSent };
}

/**
 * Every tab's TabRecord from the stored `tabs` record, by tab id, or null when any record is
 * damaged, because a damaged record could hide typing or a shown Speech_Bubble (3.4, 3.9).
 * A missing `tabs` key, as before any tab has a record, reads as no tabs. tabs.ts (task 3.11)
 * can read the key with this too.
 */
export function parseTabRecords(raw: unknown): Record<number, TabRecord> | null {
  if (raw === undefined) return {};
  if (!isObject(raw)) return null;
  const entries: [string, TabRecord][] = [];
  for (const [tabId, value] of Object.entries(raw)) {
    const record = parseTabRecord(value);
    if (record === null) return null;
    entries.push([tabId, record]);
  }
  return Object.fromEntries(entries);
}

/** A TabRecord with no flag set, for a tab that has no record yet. */
export function newTabRecord(pageKey: string): TabRecord {
  return { pageKey, typing: false, bubbleShown: false, consentPageKey: null, guiding: false, errorPrints: [], formSent: false };
}
