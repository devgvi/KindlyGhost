// Checks the Vitest setup that the property tests rely on (design.md "Property-based tests").
import fc from 'fast-check';
import { expect, it } from 'vitest';

it('runs each property 100 times unless a test raises it', () => {
  expect(fc.readConfigureGlobal().numRuns).toBe(100);
});

it('runs test files in plain Node by default, with no DOM', () => {
  expect(typeof document).toBe('undefined');
  expect(typeof window).toBe('undefined');
});
