// Checks the whole-word list matcher (design.md "Tunable values"). Criteria: 1.1, 4.5, 4.9, 6.9.
import { describe, expect, it } from 'vitest';
import { matchesWordList, normalizeWords } from '../../src/shared/words.ts';

describe('normalizeWords', () => {
  it('splits camelCase, including runs of capitals', () => {
    expect(normalizeWords('cardNumber')).toBe('card number');
    expect(normalizeWords('CCNumber')).toBe('cc number');
    expect(normalizeWords('XMLHttpRequest')).toBe('xml http request');
  });

  it('turns "-", "_", and other punctuation into single spaces', () => {
    expect(normalizeWords('  SORT_CODE--field: ')).toBe('sort code field');
  });
});

describe('matchesWordList', () => {
  it.each([
    ['cardNumber', 'card number'],
    ['CCNumber', 'cc number'],
    ['oneTimeCode', 'one time code'],
    ['userIBAN', 'iban'],
  ])('matches the camelCase name %s with "%s"', (text, entry) => {
    expect(matchesWordList(text, [entry])).toBe(true);
  });

  it.each(['sort-code', 'sort_code', 'SORT_CODE', 'Sort code:'])('matches %s with "sort code"', (text) => {
    expect(matchesWordList(text, ['sort code'])).toBe(true);
  });

  it.each([
    ['spinner', 'pin'],
    ['Pinterest', 'pin'],
    ['Shipping address', 'pin'],
    ['purchase', 'chase'],
    ['privacy policy', 'privacy settings'],
  ])('does not match %s with "%s", because only whole words count', (text, entry) => {
    expect(matchesWordList(text, [entry])).toBe(false);
  });

  it('matches any entry of the list, in any letter case', () => {
    expect(matchesWordList('Your PIN (4 digits)', ['password', 'pin'])).toBe(true);
    expect(matchesWordList('Manage Privacy Settings', ['cookie', 'privacy settings'])).toBe(true);
  });

  it('matches nothing in empty text', () => {
    expect(matchesWordList('', ['pin'])).toBe(false);
  });
});
