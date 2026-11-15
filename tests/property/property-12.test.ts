// Property 12: Bubble-shown denial and fail-closed reads (design.md "Correctness Properties").
// Validates: Requirements 3.8, 3.9, 3.13.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { decide } from '../../src/governor/decide.ts';
import type { DecideInput, DenyReason } from '../../src/shared/types.ts';
import { decideInput } from './support/governor.ts';

type Condition = 'bubble' | 'hidden' | 'no-state' | 'no-settings';
const CONDITIONS: Condition[] = ['bubble', 'hidden', 'no-state', 'no-settings'];

function force(input: DecideInput, conditions: readonly Condition[]): DecideInput {
  return {
    ...input,
    speechBubbleShown: input.speechBubbleShown || conditions.includes('bubble'),
    visible: input.visible && !conditions.includes('hidden'),
    state: conditions.includes('no-state') ? null : input.state,
    settings: conditions.includes('no-settings') ? null : input.settings,
  };
}

type LaterRule = 'budget' | 'cooldown' | 'confidence';
const LATER_RULES: LaterRule[] = ['budget', 'cooldown', 'confidence'];

/** Makes some of the later rules 6 to 8 match too, which must not change the reason. */
function alsoMatch(input: DecideInput, rules: readonly LaterRule[]): DecideInput {
  const { pageKey, now, state, settings } = input;
  return {
    ...input,
    settings: rules.includes('budget') && settings !== null ? { ...settings, offerBudget: 0 } : settings,
    state:
      rules.includes('cooldown') && state !== null
        ? { ...state, dismissedAt: { ...state.dismissedAt, [pageKey]: now - 1 } }
        : state,
    signals: rules.includes('confidence') ? input.signals.filter((signal) => signal.pageKey !== pageKey) : input.signals,
  };
}

/** The first of the design's rules 2 to 5 that matches, for an input whose state and settings can be read. */
function firstReason(input: DecideInput): DenyReason | undefined {
  if (input.settings?.quietMode) return 'quiet';
  if (input.state?.activeTyping) return 'typing';
  if (!input.visible) return 'hidden';
  if (input.speechBubbleShown) return 'bubble';
  return undefined;
}

it('Feature: kindly-ghost, Property 12: Bubble-shown denial and fail-closed reads', () => {
  fc.assert(
    // Mostly inputs that every rule would otherwise allow, each with one or more conditions forced,
    // and sometimes later rules made to match as well.
    fc.property(decideInput, fc.subarray(CONDITIONS, { minLength: 1 }), fc.subarray(LATER_RULES), (generated, conditions, later) => {
      const input = force(alsoMatch(generated, later), conditions);
      const decision = decide(input);
      expect(decision.allow).toBe(false);
      if (input.state === null || input.settings === null) {
        expect(decision).toEqual({ allow: false, reason: 'unreadable' });
      } else {
        expect(decision).toEqual({ allow: false, reason: firstReason(input) });
      }
    }),
    { numRuns: 300 },
  );
});
