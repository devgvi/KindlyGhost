// Property 2: Typing (design.md "Correctness Properties").
// Validates: Requirements 3.4.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { decide } from '../../src/governor/decide.ts';
import { emptyRecord } from '../../src/governor/state.ts';
import { SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import type { DecideInput } from '../../src/shared/types.ts';
import { decideInput } from './support/governor.ts';

/**
 * Inputs from the shared generator, mostly ones that every rule would otherwise allow, with the
 * User typing and up to 20 more Rage_Clicks, so the Struggle_Confidence can be far above the
 * threshold.
 */
const typingInput: fc.Arbitrary<DecideInput> = fc.tuple(decideInput, fc.nat(20)).map(([input, extra]) => ({
  ...input,
  signals: [
    ...input.signals,
    ...Array.from({ length: extra }, () => ({
      type: 'rage-click' as const,
      pageKey: input.pageKey,
      time: input.now,
      weight: SIGNAL_WEIGHTS['rage-click'],
    })),
  ],
  state: { ...(input.state ?? emptyRecord()), activeTyping: true },
}));

it('Feature: kindly-ghost, Property 2: Typing', () => {
  fc.assert(
    fc.property(typingInput, (input) => {
      const decision = decide(input);
      expect(decision.allow).toBe(false);
      // Only the two rules before the typing rule can give another reason.
      if (input.settings !== null && !input.settings.quietMode) {
        expect(decision).toEqual({ allow: false, reason: 'typing' });
      }
    }),
  );
});
