// Property 3: Cooldown (design.md "Correctness Properties").
// Validates: Requirements 2.6.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { DISMISS_COOLDOWN_MS } from '../../src/shared/constants.ts';
import { MINUTE, SECOND, isDecision, runHost, scenarioArb } from './support/governor.ts';

/**
 * More Dismissals, Summons (which write the record and prune it), reloads, restarts, and clock
 * changes, with two Pages shared by up to six tabs. Budgets are large, so the budget rule rarely
 * hides the cooldown, and most gaps between events are short enough that several events fall
 * inside each cooldown.
 */
const cooldownScenarios = scenarioArb({
  weights: { respond: 12, summon: 4, navigate: 4, 'open-tab': 3, restart: 3, 'clock-jump': 4 },
  pages: 2,
  settings: fc.record({
    offerBudget: fc.integer({ min: 4, max: 10 }),
    quietMode: fc.oneof({ weight: 9, arbitrary: fc.constant(false) }, { weight: 1, arbitrary: fc.constant(true) }),
  }),
  after: fc.oneof(
    { weight: 2, arbitrary: fc.constant(0) },
    { weight: 5, arbitrary: fc.integer({ min: 1, max: 5 * SECOND }) },
    { weight: 5, arbitrary: fc.integer({ min: 5 * SECOND, max: 2 * MINUTE }) },
    { weight: 3, arbitrary: fc.integer({ min: 2 * MINUTE, max: 8 * MINUTE }) },
    { weight: 1, arbitrary: fc.integer({ min: 8 * MINUTE, max: 15 * MINUTE }) },
  ),
});

it('Feature: kindly-ghost, Property 3: Cooldown', () => {
  fc.assert(
    fc.property(cooldownScenarios, (scenario) => {
      const dismissals: { pageKey: string; at: number }[] = [];
      for (const entry of runHost(scenario)) {
        if (entry.type === 'event' && entry.recorded === 'dismissal' && entry.pageKey !== undefined) {
          dismissals.push({ pageKey: entry.pageKey, at: entry.now });
        }
        if (!isDecision(entry)) continue;
        // From any tab, after any reload or restart, and at times before the Dismissal once the
        // clock is set back, the Page gets no offer while now - d < DISMISS_COOLDOWN_MS.
        for (const dismissal of dismissals) {
          if (entry.input.pageKey === dismissal.pageKey && entry.input.now - dismissal.at < DISMISS_COOLDOWN_MS) {
            expect(entry.decision.allow).toBe(false);
          }
        }
      }
    }),
    // The hardest cooldown bug found so far, pruning Dismissals too early, took 184 to 881 runs to
    // show up, so 2,000 runs miss it about 1 time in 100.
    { numRuns: 2_000 },
  );
});
