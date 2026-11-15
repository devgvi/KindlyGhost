// Property 11: Offers follow live Struggle_Confidence (design.md "Correctness Properties").
// Validates: Requirements 1.7, 1.8, 1.9, 1.10.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { decide, struggleConfidence } from '../../src/governor/decide.ts';
import { CONFIDENCE_THRESHOLD, SIGNAL_LIFETIME_MS, SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import type { DecideInput, Decision, StruggleSignal } from '../../src/shared/types.ts';
import { HOUR, MINUTE, SIGNAL_TYPES, T0, decideInput, runHost, scenarioArb } from './support/governor.ts';

const PAGE = 'https://www.gov.example/apply';
const OTHER_PAGE = 'https://shop.example/checkout';

/**
 * The rule in design.md, written out separately from the code: the sum of the weights of the
 * Page's signals recorded after resetAt and up to now, less than SIGNAL_LIFETIME_MS ago.
 */
function expectedConfidence(signals: readonly StruggleSignal[], pageKey: string, resetAt: number, now: number): number {
  return signals
    .filter((signal) => signal.pageKey === pageKey)
    .filter((signal) => resetAt < signal.time && signal.time <= now)
    .filter((signal) => now - signal.time < SIGNAL_LIFETIME_MS)
    .reduce((sum, signal) => sum + signal.weight, 0);
}

/** The stored time of the latest offer or Summon on the input's Page, or -Infinity. */
function storedResetAt(input: DecideInput): number {
  const times = input.state?.resetAt ?? {};
  return (Object.hasOwn(times, input.pageKey) ? times[input.pageKey] : undefined) ?? Number.NEGATIVE_INFINITY;
}

/** No offer at or below the threshold, and a confidence denial only at or below it. */
function expectDecisionFollows(decision: Decision, confidence: number): void {
  if (confidence <= CONFIDENCE_THRESHOLD) expect(decision.allow).toBe(false);
  if (!decision.allow && decision.reason === 'confidence') expect(confidence).toBeLessThanOrEqual(CONFIDENCE_THRESHOLD);
}

/**
 * Inputs that pass every rule but the confidence rule, with the latest offer or Summon at the
 * lifetime edge or near now, and signal times just before, at, and after resetAt and the edge.
 */
const edgeInput: fc.Arbitrary<DecideInput> = fc
  .record({
    now: fc.integer({ min: T0 - 24 * HOUR, max: T0 + 24 * HOUR }),
    resetAgo: fc.option(
      fc.oneof(
        fc.constantFrom(0, 1, SIGNAL_LIFETIME_MS - 1, SIGNAL_LIFETIME_MS, SIGNAL_LIFETIME_MS + 1),
        fc.integer({ min: -MINUTE, max: 2 * SIGNAL_LIFETIME_MS }),
      ),
      { nil: undefined },
    ),
    signals: fc.array(
      fc.record({
        type: fc.constantFrom(...SIGNAL_TYPES),
        onPage: fc.oneof({ weight: 4, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }),
        at: fc.oneof(
          fc.record({ from: fc.constant('reset' as const), by: fc.constantFrom(-1, 0, 1) }),
          fc.record({ from: fc.constant('now' as const), by: fc.constantFrom(-SIGNAL_LIFETIME_MS, -SIGNAL_LIFETIME_MS + 1, 0, 1) }),
          fc.record({ from: fc.constant('now' as const), by: fc.integer({ min: -15 * MINUTE, max: MINUTE }) }),
        ),
      }),
      { maxLength: 8 },
    ),
    offerBudget: fc.integer({ min: 1, max: 10 }),
  })
  .map(({ now, resetAgo, signals, offerBudget }): DecideInput => {
    const resetAt = resetAgo === undefined ? undefined : now - resetAgo;
    return {
      pageKey: PAGE,
      now,
      signals: signals.map(({ type, onPage, at }) => ({
        type,
        pageKey: onPage ? PAGE : OTHER_PAGE,
        time: (at.from === 'reset' && resetAt !== undefined ? resetAt : now) + at.by,
        weight: SIGNAL_WEIGHTS[type],
      })),
      state: { offerTimes: [], dismissedAt: {}, resetAt: resetAt === undefined ? {} : { [PAGE]: resetAt }, activeTyping: false },
      settings: { offerBudget, quietMode: false },
      visible: true,
      speechBubbleShown: false,
    };
  });

it('Feature: kindly-ghost, Property 11: Offers follow live Struggle_Confidence', () => {
  // 1. When every other rule passes, the offer follows the confidence exactly (1.8, 1.9).
  fc.assert(
    fc.property(edgeInput, (input) => {
      const confidence = expectedConfidence(input.signals, input.pageKey, storedResetAt(input), input.now);
      expect(struggleConfidence(input.signals, input.pageKey, storedResetAt(input), input.now)).toBe(confidence);
      expect(decide(input)).toEqual(confidence > CONFIDENCE_THRESHOLD ? { allow: true } : { allow: false, reason: 'confidence' });
    }),
    { numRuns: 300 },
  );

  // 2. For any input, the confidence follows the rule, and decide() follows the confidence (1.7, 1.8).
  fc.assert(
    fc.property(decideInput, (input) => {
      const confidence = expectedConfidence(input.signals, input.pageKey, storedResetAt(input), input.now);
      expect(struggleConfidence(input.signals, input.pageKey, storedResetAt(input), input.now)).toBe(confidence);
      expectDecisionFollows(decide(input), confidence);
    }),
  );

  // 3. In the host harness, the stored resetAt leaves out exactly the signals recorded up to the
  //    latest offer or Summon on the Page, also after the host prunes old times (1.10).
  fc.assert(
    fc.property(scenarioArb({ weights: { summon: 4 } }), (scenario) => {
      const latest = new Map<string, number>();
      const note = (pageKey: string, time: number): void => {
        latest.set(pageKey, Math.max(latest.get(pageKey) ?? Number.NEGATIVE_INFINITY, time));
      };
      for (const entry of runHost(scenario)) {
        if (entry.type === 'event') {
          if (entry.recorded === 'summon' && entry.pageKey !== undefined) note(entry.pageKey, entry.now);
          continue;
        }
        const { input, decision } = entry;
        const confidence = expectedConfidence(input.signals, input.pageKey, latest.get(input.pageKey) ?? Number.NEGATIVE_INFINITY, input.now);
        expect(struggleConfidence(input.signals, input.pageKey, storedResetAt(input), input.now)).toBe(confidence);
        expectDecisionFollows(decision, confidence);
        if (decision.allow) note(input.pageKey, input.now);
      }
    }),
    { numRuns: 200 },
  );
});
