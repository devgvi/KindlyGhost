// Property 4: Quiet mode (design.md "Correctness Properties").
// Validates: Requirements 3.5.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { isDecision, offerBudgetArb, runHost, scenarioArb } from './support/governor.ts';

/** The Property 1 event sequences, with Quiet_Mode turned on and off often, also between bursts of signals. */
const quietScenarios = scenarioArb({
  weights: { settings: 8 },
  settings: fc.record({ offerBudget: offerBudgetArb, quietMode: fc.boolean() }),
});

it('Feature: kindly-ghost, Property 4: Quiet mode', () => {
  fc.assert(
    fc.property(quietScenarios, (scenario) => {
      for (const entry of runHost(scenario)) {
        // The harness can always read its settings, so Quiet_Mode is the first rule that matches.
        if (isDecision(entry) && entry.settings.quietMode) {
          expect(entry.decision).toEqual({ allow: false, reason: 'quiet' });
        }
      }
    }),
  );
});
