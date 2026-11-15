// Pure updates to the stored Governor_State, the `governor` record in chrome.storage.local
// (design.md "Interruption_Governor"). The service worker host and the property-test harness
// both use them, so the tests check the same updates that the extension makes.
import { DISMISS_COOLDOWN_MS, ROLLING_HOUR_MS, SIGNAL_LIFETIME_MS } from '../shared/constants.ts';
import type { GovernorRecord } from '../shared/types.ts';

type Times = Readonly<Record<string, number>>;

export function emptyRecord(): GovernorRecord {
  return { offerTimes: [], dismissedAt: {}, resetAt: {} };
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function ownField(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}

function parseTimeList(raw: unknown): number[] | null {
  if (!Array.isArray(raw)) return null;
  const times: number[] = [];
  // An index loop, so a gap in the list counts as a bad time.
  for (let index = 0; index < raw.length; index++) {
    const time: unknown = raw[index];
    if (!isTime(time)) return null;
    times.push(time);
  }
  return times;
}

function parseTimesByPage(raw: unknown): Record<string, number> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const entries: [string, number][] = [];
  for (const [pageKey, time] of Object.entries(raw)) {
    if (!isTime(time)) return null;
    entries.push([pageKey, time]);
  }
  return Object.fromEntries(entries);
}

/**
 * Reads the stored `governor` record. A missing record, as before the first offer, reads as
 * an empty one. Anything else that is not a record of finite times reads as null, so decide()
 * denies every Unsolicited_Offer until the host can read it again (3.13). The result is a copy
 * without unknown keys.
 */
export function parseGovernorRecord(raw: unknown): GovernorRecord | null {
  if (raw === undefined) return emptyRecord();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const offerTimes = parseTimeList(ownField(raw, 'offerTimes'));
  const dismissedAt = parseTimesByPage(ownField(raw, 'dismissedAt'));
  const resetAt = parseTimesByPage(ownField(raw, 'resetAt'));
  if (offerTimes === null || dismissedAt === null || resetAt === null) return null;
  return { offerTimes, dismissedAt, resetAt };
}

function recentTimes(times: Times, now: number, limit: number): Record<string, number> {
  return Object.fromEntries(Object.entries(times).filter(([, time]) => now - time < limit));
}

/**
 * Drops each time that can no longer change a decision at now or later: offers an hour old,
 * Dismissals past their cooldown, and resets past the signal lifetime. A time later than now
 * is kept, because decide() still counts it after the clock is set back. A time already
 * dropped stays dropped if the clock is set back later, but its real-time limit had passed.
 */
export function pruneRecord(record: GovernorRecord, now: number): GovernorRecord {
  return {
    offerTimes: record.offerTimes.filter((time) => now - time < ROLLING_HOUR_MS),
    dismissedAt: recentTimes(record.dismissedAt, now, DISMISS_COOLDOWN_MS),
    resetAt: recentTimes(record.resetAt, now, SIGNAL_LIFETIME_MS),
  };
}

/**
 * Sets the Page_Key's time to now, or keeps the stored time when it is later, as after the
 * clock is set back. Replacing it with the earlier time would end that limit early.
 */
function withLaterTime(times: Times, pageKey: string, now: number): Record<string, number> {
  const stored = Object.hasOwn(times, pageKey) ? times[pageKey] : undefined;
  return { ...times, [pageKey]: stored !== undefined && stored > now ? stored : now };
}

/**
 * After an allowed Unsolicited_Offer: it counts against the Offer_Budget in every tab, and
 * the Page's earlier Struggle_Signals stop counting (1.10, 3.1, 3.7).
 */
export function recordOffer(record: GovernorRecord, pageKey: string, now: number): GovernorRecord {
  return pruneRecord(
    {
      offerTimes: [...record.offerTimes, now],
      dismissedAt: record.dismissedAt,
      resetAt: withLaterTime(record.resetAt, pageKey, now),
    },
    now,
  );
}

/**
 * After a Summon: the Page's earlier Struggle_Signals stop counting, and nothing counts
 * against the Offer_Budget (1.10, 3.7).
 */
export function recordSummon(record: GovernorRecord, pageKey: string, now: number): GovernorRecord {
  return pruneRecord({ ...record, resetAt: withLaterTime(record.resetAt, pageKey, now) }, now);
}

/** After a Dismissal: the Page_Key gets no Unsolicited_Offer for DISMISS_COOLDOWN_MS (2.6). */
export function recordDismissal(record: GovernorRecord, pageKey: string, now: number): GovernorRecord {
  return pruneRecord({ ...record, dismissedAt: withLaterTime(record.dismissedAt, pageKey, now) }, now);
}
