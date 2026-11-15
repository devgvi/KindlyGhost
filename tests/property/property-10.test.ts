// Property 10: Governor determinism (design.md "Correctness Properties").
// Validates: Requirements 3.11.
import fc from 'fast-check';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { decide } from '../../src/governor/decide.ts';
import { deepFreeze } from '../support/deep-freeze.ts';
import { HOUR, PAGE_KEYS, T0, anyDecideInputWith, decideInput } from './support/governor.ts';

/** Any input, including long lists of signals, offers, and Page_Keys from 60 sites. */
const inputs = fc.oneof(
  decideInput,
  anyDecideInputWith({
    pageKey: fc.oneof(fc.constantFrom(...PAGE_KEYS), fc.nat(59).map((site) => `https://site${site}.example/page`)),
    long: true,
  }),
);
const clockTime = fc.integer({ min: T0 - 48 * HOUR, max: T0 + 48 * HOUR });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

it('Feature: kindly-ghost, Property 10: Governor determinism', () => {
  fc.assert(
    fc.property(inputs, inputs, clockTime, clockTime, (input, other, firstClock, secondClock) => {
      const original = structuredClone(input);
      vi.setSystemTime(firstClock);
      const first = decide(input);
      expect(decide(input)).toStrictEqual(first);
      // A call with another input in between leaves nothing behind that changes the answer.
      decide(other);
      // A frozen deep copy gives the same answer, and decide() writes nothing to it.
      expect(decide(deepFreeze(structuredClone(input)))).toStrictEqual(first);
      // The computer's clock plays no part.
      vi.setSystemTime(secondClock);
      expect(decide(input)).toStrictEqual(first);
      expect(input).toStrictEqual(original);
    }),
  );
});
