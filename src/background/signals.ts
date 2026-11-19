// Struggle_Signals in the service worker (design.md "Storage keys"). The `signals` key in
// chrome.storage.session holds each Page's signals by Page_Key, so they outlast a reload and a
// stop of the worker, and they never sync or leave the User's computer (6.8). Each save drops
// the signals on every Page that have outlived SIGNAL_LIFETIME_MS, which no decision counts,
// and keeps at most PAGE_SIGNALS_MAX signals per Page, dropping the oldest first.
import { PAGE_SIGNALS_MAX, SIGNAL_LIFETIME_MS, SIGNAL_WEIGHTS } from '../shared/constants.ts';
import type { StruggleSignal } from '../shared/types.ts';
import { inTurn, parseSignal } from './governor-host.ts';
import { readSession, writeSession } from './storage.ts';

/**
 * The Struggle_Signal in a watch-event, or null when it is malformed. A content script runs in
 * the Page's process, so the signal must belong to the Page_Key that the message names and
 * carry the weight that SIGNAL_WEIGHTS sets for its type (1.5).
 */
export function reportedSignal(raw: unknown, pageKey: string): StruggleSignal | null {
  const signal = parseSignal(raw);
  if (signal === null || signal.pageKey !== pageKey || signal.weight !== SIGNAL_WEIGHTS[signal.type]) return null;
  return signal;
}

/**
 * Whether a decision at now or later can still count the signal. A time later than now is kept,
 * because a decision counts it once the clock reaches it again, as after the clock is set back.
 */
function isLive(signal: StruggleSignal, now: number): boolean {
  return now - signal.time < SIGNAL_LIFETIME_MS;
}

/** The newest PAGE_SIGNALS_MAX of a Page's signals, which are kept in the order they were saved. */
function newest(signals: StruggleSignal[]): StruggleSignal[] {
  return signals.slice(-PAGE_SIGNALS_MAX);
}

/**
 * The live signals in the stored `signals` record, by Page_Key, at most PAGE_SIGNALS_MAX per
 * Page. A damaged entry is dropped, not kept, and so is each signal past the limit, oldest first:
 * a missing signal can only lower a Page's Struggle_Confidence, so dropping it never lets an
 * offer through that the signals would hold back (3.13).
 */
function liveSignals(raw: unknown, now: number): Map<string, StruggleSignal[]> {
  const pages = new Map<string, StruggleSignal[]>();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return pages;
  for (const [pageKey, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const live = list
      .map(parseSignal)
      .filter((signal): signal is StruggleSignal => signal !== null && signal.pageKey === pageKey && isLive(signal, now));
    if (live.length > 0) pages.set(pageKey, newest(live));
  }
  return pages;
}

/**
 * Saves a Struggle_Signal under its Page_Key, in turn with every decision (governor-host.ts),
 * so a decision queued after the save counts it. When the Page already has PAGE_SIGNALS_MAX
 * signals, its oldest one makes room. Rejects when storage fails.
 */
export function saveSignal(signal: StruggleSignal): Promise<void> {
  return inTurn(async () => {
    const { signals: raw } = await readSession('signals');
    const now = Date.now();
    const pages = liveSignals(raw, now);
    if (isLive(signal, now)) pages.set(signal.pageKey, newest([...(pages.get(signal.pageKey) ?? []), signal]));
    await writeSession({ signals: Object.fromEntries(pages) });
  });
}
