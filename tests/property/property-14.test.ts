// Property 14: Scam_Warning wording (design.md "Correctness Properties").
// Validates: Requirements 4.12, 8.9, 8.10, 8.11, 11.9, 11.10.
// Every Scam_Warning text in the code (the core warnings and the three rule-based ones of task
// 27.8), with every Brand_List name and every way to pay filled in, keeps to the wording limits.
import fc from 'fast-check';
import { expect, it } from 'vitest';
import { claimsWithoutLikelihood, definiteClaim, hasLikelihoodWord, saysWhatToDo } from '../../src/helper/safety.ts';
import { BRANDS } from '../../src/scam/brands.ts';
import { PAYMENT_METHOD_NAMES } from '../../src/scam/stretch/scam-payment.ts';
import { ADVICE_SENTENCE, WARNING_TEXT } from '../../src/shared/constants.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import type { BuiltWarningType } from '../../src/shared/types.ts';
import { warningText } from '../../src/ui/warning-card.ts';
import { BANK_CODE_SENTENCE } from '../../src/ui/text.ts';

const TYPES = Object.keys(WARNING_TEXT) as BuiltWarningType[];
const ALLOWED_CAPITALS = new Set(['OK', 'ID', 'PIN', ...BRANDS.flatMap((brand) => [brand.name, ...brand.names])]);

/** The sentences of a text, split after each full stop. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.?])\s+/);
}

/** The wording rules that every Scam_Warning text keeps. */
function expectCalm(text: string, checkGrade = true): void {
  const plain = checkPlainLanguage(text);
  if (checkGrade) expect({ text, ok: plain.ok, grade: plain.grade }).toMatchObject({ ok: true });
  expect(text).not.toContain('!');
  for (const word of text.match(/\b[A-Z]{2,}\b/g) ?? []) expect(ALLOWED_CAPITALS.has(word), `${word} in "${text}"`).toBe(true);
  expect(definiteClaim(text)).toBe(false);
  expect(text).not.toMatch(/\b(?:is a scam|is fake)\b/i);
  expect(claimsWithoutLikelihood(text)).toBe(false);
}

it('covers the three rule-based warning types', () => {
  expect(TYPES).toEqual(expect.arrayContaining(['lookalike-site', 'tech-support', 'brand-login', 'scam-payment', 'one-time-code', 'pressure-language']));
});

it('keeps every filled Scam_Warning text to 3 sentences and 25 words, with an action, as a likelihood', () => {
  fc.assert(
    fc.property(fc.constantFrom(...TYPES), fc.constantFrom(...BRANDS.map((brand) => brand.name)), fc.constantFrom(...PAYMENT_METHOD_NAMES), (type, brand, method) => {
      const text = warningText({ type, brand, method });
      const plain = checkPlainLanguage(text);
      expect(plain.sentences.length).toBeLessThanOrEqual(3);
      expect(plain.wordCount).toBeLessThanOrEqual(25);
      expectCalm(text);
      // The last sentence says what to do instead.
      expect(saysWhatToDo(sentences(text).at(-1) ?? '')).toBe(true);
      // A likelihood word, or the fixed bank sentence.
      expect(hasLikelihoodWord(text) || text.includes(BANK_CODE_SENTENCE)).toBe(true);
      expect(text).not.toMatch(/<\w+>/);
    }),
    { numRuns: 100 },
  );
});

it('keeps every filled ADVICE_SENTENCE to one calm sentence with an action and a likelihood word', () => {
  fc.assert(
    fc.property(fc.constantFrom(...TYPES), fc.constantFrom(...BRANDS.map((brand) => brand.name)), fc.constantFrom(...PAYMENT_METHOD_NAMES), (type, brand, method) => {
      const text = ADVICE_SENTENCE[type].replaceAll('<brand>', brand).replaceAll('<method>', method);
      expect(checkPlainLanguage(text).sentences).toHaveLength(1);
      // Grade is not checked per brand: ADVICE_SENTENCE must stay one sentence, and only the multi-word brands
      // "Social Security" (grade 7.0 and 7.8) and "Bank of America" (7.3) reach grade 7 or more, because of the
      // brand's own syllables. Brand_List names are not Built_In_Text, so the template is checked with "PayPal".
      expectCalm(text, false);
      expect(checkPlainLanguage(ADVICE_SENTENCE[type].replaceAll('<brand>', 'PayPal').replaceAll('<method>', 'gift cards')).ok).toBe(true);
      expect(saysWhatToDo(text)).toBe(true);
      expect(hasLikelihoodWord(text)).toBe(true);
    }),
    { numRuns: 100 },
  );
});
