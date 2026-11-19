// Per-tab state and Visible_Page tracking in the service worker (design.md "Interruption_Governor",
// the per-tab flags and re-deciding). Each tab's TabRecord lives in chrome.storage.session under
// `tabs`, so a crash or a restart of Chrome cannot leave a typing or Speech_Bubble flag stuck on,
// and neither storage area syncs (3.12, 6.8). The governor host derives Active_Typing and the
// shown-bubble state from these records. This module keeps them current: it saves what each
// tab's content script reports, clears a tab's flags when the tab closes or loads a new document,
// also one with no content script, answers Visible_Page from tab.active and the window state
// (3.8), and decides again for each tab that shows a Visible_Page when a change may let an offer
// through (1.9).
import type { OfferDecisionMessage, PingMessage, WatchEventMessage, WatchEventReply } from '../shared/messages.ts';
import { pageKeyOf } from '../shared/page-key.ts';
import type { TabRecord } from '../shared/types.ts';
import {
  anyBubbleShown,
  anyTyping,
  decideOffer,
  inTurn,
  newTabRecord,
  parseTabRecord,
  parseTabRecords,
  saveDismissal,
} from './governor-host.ts';
import { logError } from './log.ts';
import { reportedSignal, saveSignal } from './signals.ts';
import { readSession, writeSession } from './storage.ts';

/** What a tab's content script reports: its Page_Key, and each flag that the report carries. */
interface Report {
  pageKey: string;
  typing?: boolean;
  bubbleShown?: boolean;
}

// Visible_Page

/**
 * Whether the tab shows a Visible_Page: it is the active tab of a window that is not minimized
 * (3.8). The service worker answers this, and not the Page's visibilityState, because Chrome can
 * report a window that other windows cover as hidden. A tab or window that no longer exists
 * shows no Visible_Page.
 */
export async function isVisiblePage(tabId: number): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId);
    return tab.active && (await chrome.windows.get(tab.windowId)).state !== 'minimized';
  } catch {
    return false;
  }
}

/** The tabs that show a Visible_Page: the active tab of each window that is not minimized. */
async function visibleTabs(): Promise<chrome.tabs.Tab[]> {
  const [windows, active] = await Promise.all([chrome.windows.getAll(), chrome.tabs.query({ active: true })]);
  const shown = new Set(windows.filter((browserWindow) => browserWindow.state !== 'minimized').map(({ id }) => id));
  return active.filter((tab) => shown.has(tab.windowId));
}

/**
 * Whether the tab still shows the Page that its TabRecord names. A tab on another Page has not
 * reported it yet, or has no content script there, as on a chrome:// page, so the record says
 * nothing about that Page.
 */
function showsPage(tab: chrome.tabs.Tab, pageKey: string): boolean {
  const url = tab.url === undefined ? null : URL.parse(tab.url);
  return url !== null && pageKeyOf(url) === pageKey;
}

// Reports from content scripts

/** The tab that sent a message from its top frame, where the content script runs. */
export function senderTab(sender: chrome.runtime.MessageSender): number | undefined {
  return sender.frameId === 0 ? sender.tab?.id : undefined;
}

/**
 * Whether a message comes from the document that the tab shows. A prerendered document, one in
 * the back-forward cache, and one being unloaded do not own the tab's state, so their reports
 * are not saved. Chrome before version 106 sends no lifecycle.
 */
export function fromShownDocument(sender: chrome.runtime.MessageSender): boolean {
  return sender.documentLifecycle === undefined || sender.documentLifecycle === 'active';
}

/**
 * The report in a watch-event, or null when the message is malformed. Content scripts run in the
 * Page's process, so the service worker checks each field that it saves.
 */
function reportOf(message: WatchEventMessage): Report | null {
  const { pageKey } = message;
  if (typeof pageKey !== 'string') return null;
  switch (message.kind) {
    case 'typing':
      return typeof message.typing === 'boolean' ? { pageKey, typing: message.typing } : null;
    case 'bubble':
      return typeof message.shown === 'boolean' ? { pageKey, bubbleShown: message.shown } : null;
    case 'sync':
      return typeof message.typing === 'boolean' && typeof message.bubbleShown === 'boolean'
        ? { pageKey, typing: message.typing, bubbleShown: message.bubbleShown }
        : null;
    case 'signal':
    case 'visibility':
    case 'offer':
      return { pageKey };
    default:
      return null;
  }
}

/**
 * Answers a watch-event from a tab's content script (design.md "Messages between contexts"). It
 * saves the report in the tab's TabRecord, a Struggle_Signal under its Page_Key (signals.ts), and
 * a Dismissal in the Governor_State (2.6), then replies with the offer decision for the Page and
 * whether the Page is a Visible_Page. When the report turned typing or the shown-bubble state off
 * in every tab, and this tab gets no offer, it decides again for the other tabs that show a
 * Visible_Page before it replies (1.9).
 * Returns undefined for a malformed message, or one that does not come from a tab's top frame.
 */
export function answerWatchEvent(
  message: WatchEventMessage,
  sender: chrome.runtime.MessageSender,
): Promise<WatchEventReply> | undefined {
  const tabId = senderTab(sender);
  const report = reportOf(message);
  if (tabId === undefined || report === null) return undefined;
  const signal = message.kind === 'signal' ? reportedSignal(message.signal, report.pageKey) : undefined;
  if (signal === null) return undefined;
  const shown = fromShownDocument(sender);
  // Every change is queued before the first await, so a tab's changes are saved in the order it
  // sent them, a signal is saved before the decision that its reply carries, and a Dismissal is
  // saved before the Speech_Bubble close that follows it.
  const freesOffer = shown ? saveReport(tabId, report) : Promise.resolve(false);
  const saves: Promise<unknown>[] = [freesOffer];
  if (shown && signal !== undefined) saves.push(saveSignal(signal));
  if (shown && message.kind === 'offer' && message.outcome === 'dismissed') saves.push(saveDismissal(report.pageKey));
  return replyTo(tabId, report.pageKey, shown, freesOffer, saves);
}

async function replyTo(
  tabId: number,
  pageKey: string,
  shown: boolean,
  freesOffer: Promise<boolean>,
  saves: Promise<unknown>[],
): Promise<WatchEventReply> {
  // A save that fails fails the reply, so the tab treats it as lost and sends its state again.
  await Promise.all(saves);
  const visible = shown && (await isVisiblePage(tabId));
  const decision = await decideOffer({ tabId, pageKey, visible });
  if ((await freesOffer) && !decision.allow) await redecideVisibleTabs(tabId);
  return { decision, visible };
}

/**
 * Clears the tab's typing and Speech_Bubble flags when its content script starts in a new
 * document and sends page-start, because the old document's typing and Speech_Bubble ended with
 * it (3.4, 3.9). The TabRecord keeps its other fields, such as `guiding`, which the new Page reads
 * (5.14). A prerendered document changes nothing, because the tab still shows the old one.
 */
export async function startDocument(sender: chrome.runtime.MessageSender, pageKey: unknown): Promise<void> {
  const tabId = senderTab(sender);
  if (tabId === undefined || typeof pageKey !== 'string' || !fromShownDocument(sender)) return;
  // The new document cannot show an offer yet, so it is left out, and it asks once it has started.
  if (await saveReport(tabId, { pageKey, typing: false, bubbleShown: false })) await redecideVisibleTabs(tabId);
}

/**
 * Clears the tab's typing and Speech_Bubble flags when Chrome starts loading a new document in
 * the tab and no started content script answers there, as on a chrome:// page or an error page,
 * where no content script sends page-start (3.4, 3.9). The service worker calls it for each
 * `loading` status from tabs.onUpdated, which needs no permission. Chrome reports that status for
 * same-document navigations and for documents that load in an iframe too, and then the tab's
 * content script answers the ping and the flags stay. A new document's content script answers
 * only once its Watcher has started, after its page-start has cleared the flags, and a
 * prerendered document that the tab shows sends its own flags in a sync. The TabRecord keeps its
 * other fields, as with page-start, and a damaged one stays as it is (3.13). Asks no tab when
 * neither flag is set.
 */
export async function checkLoadingTab(tabId: number): Promise<void> {
  // In turn, so a flag that a report saved just before the navigation is seen.
  const record = await inTurn(() => storedRecord(tabId));
  if (record === null || (!record.typing && !record.bubbleShown)) return;
  if (await tell(tabId, { type: 'ping' })) return;
  // No content script is there to take an offer, so the tab itself is not asked.
  if (await changeTabRecord(tabId, withoutFlags)) await redecideVisibleTabs(tabId);
}

/** Removes the TabRecord, with its flags, of a tab that closed or that Chrome replaced (3.4, 3.9). */
export async function forgetTab(tabId: number): Promise<void> {
  if (await changeTabRecord(tabId, () => undefined)) await redecideVisibleTabs();
}

// Deciding again

/**
 * Decides again for each tab that shows a Visible_Page, after a change that affects every Page,
 * such as typing ending, a Speech_Bubble closing, or a setting changing (1.9). A tab hears its
 * decision in an offer-decision message when it can act on it: an allow, or a denial with
 * retryAt. Once a tab takes an offer, its Speech_Bubble holds back every other tab (3.9), so the
 * rest are not asked. `except` names a tab that gets its decision another way. Errors are logged,
 * never thrown. Never wait for this inside a task run with inTurn(), or it waits forever.
 */
export async function redecideVisibleTabs(except?: number): Promise<void> {
  try {
    const [tabs, { tabs: raw }] = await Promise.all([visibleTabs(), readSession('tabs')]);
    const records = parseTabRecords(raw);
    if (records === null) return;                // every decision would deny with reason unreadable
    for (const tab of tabs) {
      const tabId = tab.id;
      if (tabId === undefined || tabId === except) continue;
      const record = records[tabId];
      if (record === undefined || !showsPage(tab, record.pageKey)) continue;
      const { pageKey } = record;
      const decision = await decideOffer({ tabId, pageKey, visible: true });
      if (!decision.allow && decision.retryAt === undefined) continue;
      const delivered = await tell(tabId, { type: 'offer-decision', pageKey, decision, visible: true });
      if (!decision.allow) continue;
      if (delivered) return;
      // No content script took the offer. It still counts against the Offer_Budget, as after a
      // lost reply, but its Speech_Bubble flag must not hold back every other tab (3.1, 3.9).
      await saveReport(tabId, { pageKey, bubbleShown: false });
    }
  } catch (error) {
    logError(error);
  }
}

/** Whether a started content script in the tab's top frame answers the ping. */
export function answersPing(tabId: number): Promise<boolean> {
  return tell(tabId, { type: 'ping' });
}

/** Sends a message to the content script in the tab's top frame, and tells whether it answered. */
async function tell(tabId: number, message: OfferDecisionMessage | PingMessage): Promise<boolean> {
  try {
    await chrome.tabs.sendMessage<OfferDecisionMessage | PingMessage, void>(tabId, message, { frameId: 0 });
    return true;
  } catch {
    return false;
  }
}

// Saving TabRecords

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameRecord(a: TabRecord, b: TabRecord): boolean {
  return (
    a.pageKey === b.pageKey &&
    a.typing === b.typing &&
    a.bubbleShown === b.bubbleShown &&
    a.consentPageKey === b.consentPageKey &&
    a.guiding === b.guiding &&
    a.errorPrints.length === b.errorPrints.length &&
    a.errorPrints.every((print, index) => print === b.errorPrints[index]) &&
    a.formSent === b.formSent
  );
}

/**
 * The tab's TabRecord after a report, from its stored entry. A tab without a record gets a new
 * one. A damaged record is replaced only by a report of both flags, because the flag that a
 * report leaves out could be set (3.13), so for any other report the result is null.
 */
function reportedRecord(stored: unknown, report: Report): TabRecord | null {
  const current = stored === undefined ? newTabRecord(report.pageKey) : parseTabRecord(stored);
  if (current === null && (report.typing === undefined || report.bubbleShown === undefined)) return null;
  const base = current ?? newTabRecord(report.pageKey);
  return {
    ...base,
    pageKey: report.pageKey,
    typing: report.typing ?? base.typing,
    bubbleShown: report.bubbleShown ?? base.bubbleShown,
  };
}

/** The tab's stored TabRecord, or null when it has none or its record is damaged. */
async function storedRecord(tabId: number): Promise<TabRecord | null> {
  const { tabs: raw } = await readSession('tabs');
  const key = String(tabId);
  return isRecord(raw) && Object.hasOwn(raw, key) ? parseTabRecord(raw[key]) : null;
}

/** The tab's stored TabRecord with neither flag set, or null to leave a missing or damaged entry as it is. */
function withoutFlags(stored: unknown): TabRecord | null {
  const record = stored === undefined ? null : parseTabRecord(stored);
  return record === null ? null : { ...record, typing: false, bubbleShown: false };
}

/** Whether a change to the stored `tabs` record may let a held-back offer through. */
function mayFreeOffer(before: Record<number, TabRecord> | null, after: Record<number, TabRecord> | null): boolean {
  if (after === null) return false;
  if (before === null) return true;              // the record can be read again (3.13)
  return (anyTyping(before) && !anyTyping(after)) || (anyBubbleShown(before) && !anyBubbleShown(after));
}

function saveReport(tabId: number, report: Report): Promise<boolean> {
  return changeTabRecord(tabId, (stored) => reportedRecord(stored, report));
}

/**
 * Changes one tab's entry in the stored `tabs` record, in turn with every decision
 * (governor-host.ts). `change` gets the stored entry, or undefined when there is none, and
 * returns, or resolves to, the new TabRecord, undefined to remove the entry, or null to leave it
 * as it is. It runs inside the queue, so it must not wait for decideOffer(), saveSummon(),
 * saveDismissal(), replaceDamagedRecord(), or inTurn().
 *
 * Every other tab's entry is written back exactly as it was read, even a damaged one, because it
 * could hide typing or a shown Speech_Bubble. Decisions then keep failing closed until that tab
 * reports both flags, loads a new document with a content script, or closes (3.13). A `tabs`
 * value that is not a record at all is left alone for the same reason.
 *
 * Resolves to whether the change may let a held-back offer through: it turned Active_Typing or
 * the shown-bubble state off, or made the stored `tabs` record readable again.
 */
export function changeTabRecord(
  tabId: number,
  change: (stored: unknown) => TabRecord | null | undefined | Promise<TabRecord | null | undefined>,
): Promise<boolean> {
  return inTurn(async () => {
    const { tabs: raw } = await readSession('tabs');
    const entries = raw === undefined ? {} : isRecord(raw) ? { ...raw } : null;
    if (entries === null) return false;
    const key = String(tabId);
    const stored = Object.hasOwn(entries, key) ? entries[key] : undefined;
    const next = await change(stored);
    if (next === null) return false;
    if (next === undefined) {
      if (stored === undefined) return false;
      delete entries[key];
    } else {
      const current = stored === undefined ? null : parseTabRecord(stored);
      if (current !== null && sameRecord(current, next)) return false;
      entries[key] = next;
    }
    // The cast covers the other tabs' entries, which go back as they were read.
    await writeSession({ tabs: entries as Record<number, TabRecord> });
    return mayFreeOffer(parseTabRecords(raw), parseTabRecords(entries));
  });
}
