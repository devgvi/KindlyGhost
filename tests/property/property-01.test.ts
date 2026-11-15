// Property 1: Budget (design.md "Correctness Properties").
// Validates: Requirements 3.1, 3.7.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { ROLLING_HOUR_MS } from '../../src/shared/constants.ts';
import { isDecision, runHost, scenarioArb } from './support/governor.ts';

/** Whether each time in part also appears in whole, at least as often. */
function isPartOf(part: readonly number[], whole: readonly number[]): boolean {
  const counts = new Map<number, number>();
  for (const time of whole) counts.set(time, (counts.get(time) ?? 0) + 1);
  for (const time of part) {
    const count = counts.get(time) ?? 0;
    if (count === 0) return false;
    counts.set(time, count - 1);
  }
  return true;
}

it('Feature: kindly-ghost, Property 1: Budget', () => {
  fc.assert(
    fc.property(scenarioArb(), (scenario) => {
      const log = runHost(scenario);
      const offers = log.filter(isDecision).filter((entry) => entry.decision.allow);

      // Each offer is allowed only while fewer offers than the Offer_Budget then in force were
      // allowed less than 60 minutes earlier, in any tab, before or after any restart, and
      // whether the User accepted, dismissed, or ignored them.
      offers.forEach((offer, index) => {
        const lastHour = offers.slice(0, index).filter((earlier) => offer.input.now - earlier.input.now < ROLLING_HOUR_MS);
        expect(lastHour.length).toBeLessThan(offer.settings.offerBudget);
      });

      // Summons and Scam_Warnings add nothing to offerTimes.
      for (const entry of log) {
        if (entry.type === 'event' && (entry.event.kind === 'summon' || entry.event.kind === 'scam-warning')) {
          expect(isPartOf(entry.after.offerTimes, entry.before.offerTimes)).toBe(true);
        }
      }
    }),
    // About 1 run in 6 reaches the point where the budget holds back an offer, so 500 runs
    // test that point about 85 times.
    { numRuns: 500 },
  );
});
