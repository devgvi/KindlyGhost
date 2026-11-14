// @vitest-environment jsdom
// Checks that a test file can opt into jsdom (design.md "Property-based tests").
import fc from 'fast-check';
import { expect, it } from 'vitest';

it('gives a jsdom file a document to build', () => {
  document.body.innerHTML = '<form><label>Name <input name="name"></label></form>';
  expect(document.querySelector('input')?.name).toBe('name');
});

it('applies the same setup file under jsdom', () => {
  expect(fc.readConfigureGlobal().numRuns).toBe(100);
});
