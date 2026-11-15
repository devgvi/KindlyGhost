// The Interruption_Governor's decision rules (design.md "Interruption_Governor"). Both
// functions are pure: they read only their arguments, never the clock, storage, or chrome,
// so the same input always gives the same Decision (Requirement 3 criterion 11).
import { CONFIDENCE_THRESHOLD, DISMISS_COOLDOWN_MS, ROLLING_HOUR_MS, SIGNAL_LIFETIME_MS } from '../shared/constants.ts';
import type { DecideInput, Decision, DenyReason, StruggleSignal } from '../shared/types.ts';

/** The time stored for a Page_Key, ignoring names that come from the object's prototype. */
function timeFor(times: Readonly<Record<string, number>>, pageKey: string): number | undefined {
  return Object.hasOwn(times, pageKey) ? times[pageKey] : undefined;
}

function deny(reason: DenyReason, retryAt?: number): Decision {
  return retryAt === undefined ? { allow: false, reason } : { allow: false, reason, retryAt };
}

/**
 * A Page's Struggle_Confidence: the sum of the weights of its signals recorded after resetAt
 * and up to now, and less than SIGNAL_LIFETIME_MS ago (Requirement 1 criteria 7 and 10).
 * resetAt is the time of the latest Unsolicited_Offer or Summon on the Page, or -Infinity
 * when there has been neither.
 */
export function struggleConfidence(
  signals: readonly StruggleSignal[],
  pageKey: string,
  resetAt: number,
  now: number,
): number {
  let sum = 0;
  for (const signal of signals) {
    if (
      signal.pageKey === pageKey &&
      resetAt < signal.time &&
      signal.time <= now &&
      now - signal.time < SIGNAL_LIFETIME_MS
    ) {
      sum += signal.weight;
    }
  }
  return sum;
}

/**
 * Decides whether the Ghost may make an Unsolicited_Offer on a Page now. The rules apply in
 * order, and the first one that matches gives the denial and its reason. A denial that ends
 * with time carries retryAt, when the host should ask again, because Chrome drops the service
 * worker's timers when it stops the worker.
 *
 * A time in offerTimes or dismissedAt that is later than now still counts as recent, so
 * setting the clock back frees no budget and ends no cooldown early. The host passes state
 * and settings only after checking them, and null when it cannot read them.
 */
export function decide(input: DecideInput): Decision {
  const { pageKey, signals, state, settings, visible, speechBubbleShown, now } = input;

  // 1. Fail closed when the Governor_State or the settings cannot be read (3.13).
  if (state === null || settings === null) return deny('unreadable');
  // 2. Quiet_Mode turns off every Unsolicited_Offer (3.5).
  if (settings.quietMode) return deny('quiet');
  // 3. Never interrupt while the User is typing (3.4).
  if (state.activeTyping) return deny('typing');
  // 4. Only on a Visible_Page (3.8).
  if (!visible) return deny('hidden');
  // 5. Never while a Speech_Bubble is shown on any Page (3.9).
  if (speechBubbleShown) return deny('bubble');

  // 6. The Offer_Budget, over Unsolicited_Offers in every tab less than an hour ago (3.1, 3.7).
  //    A time later than now gives a negative difference, so it counts as recent.
  const recent = state.offerTimes.filter((time) => now - time < ROLLING_HOUR_MS).sort((a, b) => a - b);
  const budget = settings.offerBudget;
  // Written as "not below" so that a budget that is not a number denies.
  if (!(recent.length < budget)) {
    // The oldest offers leave the hour first. The count is below the budget once all but
    // budget - 1 of them have left. With a budget of 0 that never happens.
    const freeing = recent[recent.length - budget];
    return deny('budget', budget > 0 && freeing !== undefined ? freeing + ROLLING_HOUR_MS : undefined);
  }

  // 7. The Dismissal cooldown for this Page_Key (2.6).
  const dismissedAt = timeFor(state.dismissedAt, pageKey);
  if (dismissedAt !== undefined && now - dismissedAt < DISMISS_COOLDOWN_MS) {
    return deny('cooldown', dismissedAt + DISMISS_COOLDOWN_MS);
  }

  // 8. Only above the Confidence_Threshold (1.8). Written as "not above" so that a weight
  //    that is not a number denies.
  const resetAt = timeFor(state.resetAt, pageKey) ?? Number.NEGATIVE_INFINITY;
  if (!(struggleConfidence(signals, pageKey, resetAt, now) > CONFIDENCE_THRESHOLD)) return deny('confidence');

  // 9. Every rule passes (1.9).
  return { allow: true };
}
