// Checks the Plain_Language check (design.md "Helper", task 7.1): the Flesch-Kincaid grade
// boundary at PLAIN_GRADE_MAX, sentence and word counts, and syllable counts. Criteria: 4.3, 4.4, 5.4.
import { describe, expect, it } from 'vitest';
import { PLAIN_GRADE_MAX, SAFETY_NOTES } from '../../src/shared/constants.ts';
import { checkPlainLanguage, countSyllables, splitSentences } from '../../src/shared/plain-language.ts';

/** One sentence of the given words, each repeated as often as asked. */
function sentence(...parts: [count: number, word: string][]): string {
  return `${parts.flatMap(([count, word]) => Array<string>(count).fill(word)).join(' ')}.`;
}

describe('checkPlainLanguage: grade boundary', () => {
  // 40 words in 5 sentences with 66 syllables give a grade of exactly 7:
  // 0.39 × 40/5 + 11.8 × 66/40 − 15.59 = 3.12 + 19.47 − 15.59 = 7.
  const atLimit = [
    sentence([4, 'cat'], [2, 'banana'], [2, 'paper']),
    ...Array<string>(4).fill(sentence([5, 'cat'], [2, 'banana'], [1, 'paper'])),
  ].join(' ');

  it('passes text at exactly PLAIN_GRADE_MAX', () => {
    const result = checkPlainLanguage(atLimit);
    expect(PLAIN_GRADE_MAX).toBe(7);
    expect([result.sentences.length, result.wordCount, result.syllableCount]).toEqual([5, 40, 66]);
    expect(result.grade).toBe(7);
    expect(result.ok).toBe(true);
  });

  it('fails the same text with one more syllable', () => {
    const result = checkPlainLanguage(atLimit.replace('cat banana', 'paper banana'));
    expect(result.syllableCount).toBe(67);
    expect(result.grade).toBeCloseTo(7.295, 3);
    expect(result.ok).toBe(false);
  });

  it('fails a grade just above the limit, with no rounding', () => {
    // 15 words in 2 sentences with 25 syllables: grade 7.0017.
    const result = checkPlainLanguage(
      `${sentence([4, 'cat'], [4, 'paper'])} ${sentence([3, 'cat'], [2, 'banana'], [2, 'paper'])}`,
    );
    expect([result.sentences.length, result.wordCount, result.syllableCount]).toEqual([2, 15, 25]);
    expect(result.grade).toBeCloseTo(7.0017, 4);
    expect(result.ok).toBe(false);
  });

  it('gives the Flesch-Kincaid grade of a Safety_Note', () => {
    // 16 words and 20 syllables: 0.39 × 16 + 11.8 × 20/16 − 15.59 = 5.4.
    const result = checkPlainLanguage(SAFETY_NOTES.payment);
    expect([result.sentences.length, result.wordCount, result.syllableCount]).toEqual([1, 16, 20]);
    expect(result.grade).toBeCloseTo(5.4, 10);
    expect(result.ok).toBe(true);
  });

  it('scores a quoted label as one one-syllable word', () => {
    const label = '"Continue to the secure registration confirmation and verification page"';
    const result = checkPlainLanguage(`Press ${label} to go on.`);
    expect([result.wordCount, result.syllableCount]).toEqual([5, 5]);
    expect(result.ok).toBe(true);
    expect(checkPlainLanguage(`Press ${label.replaceAll('"', '')} to go on.`).ok).toBe(false);
  });

  it('scores curly-quoted labels the same as straight-quoted ones', () => {
    const straight = checkPlainLanguage('Press "Accept all cookies" or "Necessary only".');
    const curly = checkPlainLanguage('Press “Accept all cookies” or “Necessary only”.');
    expect([curly.wordCount, curly.syllableCount]).toEqual([4, 4]);
    expect(curly).toEqual({ ...straight, sentences: curly.sentences });
  });

  it('scores the given domain as one one-syllable word, in any letter case', () => {
    const text = "I'm on secure-banking-verification.example.co.uk and it asks for a password. Is it OK to go on?";
    const scored = checkPlainLanguage(text, { domain: 'Secure-Banking-Verification.Example.co.uk' });
    expect([scored.sentences.length, scored.wordCount, scored.syllableCount]).toEqual([2, 15, 16]);
    expect(scored.ok).toBe(true);
    expect(checkPlainLanguage(text).syllableCount).toBeGreaterThan(16);
  });

  it('scores only the whole domain, not a longer host name that holds it', () => {
    const text = 'I am on www.example.com now.';
    expect(checkPlainLanguage(text, { domain: 'example.com' }).syllableCount).toBe(
      checkPlainLanguage(text).syllableCount,
    );
  });

  it('fails text with no words', () => {
    for (const text of ['', '   ', '... ?! —']) {
      const result = checkPlainLanguage(text);
      expect(result).toEqual({ ok: false, grade: Number.NaN, sentences: [], wordCount: 0, syllableCount: 0 });
    }
  });
});

describe('splitSentences', () => {
  it.each([
    ['This page is for signing in. It wants you to type your password.', 2],
    ['Real companies don\'t do this. Don\'t call the number. Close the tab.', 3],
    ['Is this real?! Close it and ask someone.', 2],
    ['Loading... Please wait.', 2],
    ['Wait... then press the button.', 1],
    ['This page is for paying', 1],
  ])('splits "%s" into %i sentences', (text, count) => {
    expect(splitSentences(text)).toHaveLength(count);
  });

  it('keeps titles such as "Mr." and "Dr." inside a sentence', () => {
    expect(splitSentences('Mr. Smith and Dr. Jones can help. Ask them.')).toEqual([
      'Mr. Smith and Dr. Jones can help.',
      'Ask them.',
    ]);
  });

  it('ends a sentence after "etc." or "a.m." only when a capital letter follows', () => {
    expect(splitSentences('Bring a bill, a card, etc. and your ID.')).toHaveLength(1);
    expect(splitSentences('Bring a bill, a card, etc. Then come in.')).toHaveLength(2);
    expect(splitSentences('Come at 9 a.m. on Monday.')).toHaveLength(1);
    expect(splitSentences('Come at 9 a.m. Bring your ID.')).toHaveLength(2);
    expect(splitSentences('Use a U.S. phone number.')).toHaveLength(1);
  });

  it('never ends a sentence after "e.g." or "i.e."', () => {
    expect(splitSentences('Bring proof, e.g. A bill or a letter, i.e. Something with your name.')).toHaveLength(1);
  });

  it('ends a sentence after "No." unless a number follows', () => {
    expect(splitSentences('Go to No. 5 on the list.')).toHaveLength(1);
    expect(splitSentences('If it asks for money, say no. Then close it.')).toHaveLength(2);
  });

  it('does not split inside website names, decimals, or prices', () => {
    expect(splitSentences("I'm on example.co.uk. Is it OK to go on?")).toEqual([
      "I'm on example.co.uk.",
      'Is it OK to go on?',
    ]);
    expect(splitSentences('It costs £3.50 a month.')).toHaveLength(1);
  });

  it('does not split at marks inside a quoted label', () => {
    expect(splitSentences('Choose "Mr." or "Mrs." from the "Title" list.')).toHaveLength(1);
    expect(splitSentences('Press "Are you sure? Yes" to go on.')).toHaveLength(1);
    expect(splitSentences('Press “Done!” when you are ready.')).toHaveLength(1);
  });

  it('ends a sentence at a quoted label that ends with a mark when a capital letter follows', () => {
    expect(splitSentences('Press "Done." Then wait.')).toEqual(['Press "Done."', 'Then wait.']);
    expect(splitSentences('Press "Continue". Then wait for the next page.')).toHaveLength(2);
  });

  it('keeps closing brackets with the sentence they end', () => {
    expect(splitSentences('(Press "OK".) Then wait.')).toEqual(['(Press "OK".)', 'Then wait.']);
  });

  it('keeps the given domain whole when it ends a sentence', () => {
    expect(splitSentences('I am on my-bank.example. Is it OK?', { domain: 'my-bank.example' })).toHaveLength(2);
  });
});

describe('countSyllables', () => {
  it.each([
    ['the', 1],
    ['page', 1],
    ['pages', 2],
    ['boxes', 2],
    ['names', 1],
    ['table', 2],
    ['typed', 1],
    ['wanted', 2],
    ['going', 2],
    ['player', 2],
    ['you', 1],
    ['only', 2],
    ['safely', 2],
    ['payment', 2],
    ['something', 2],
    ['caregiver', 3],
    ['website', 2],
    ['company', 3],
    ['companies', 3],
    ['continue', 3],
    ['information', 4],
    ['usual', 3],
    ['radio', 3],
    ['password', 2],
    ["don't", 1],
    ["isn't", 2],
    ['sign-in', 2],
  ])('counts %s as %i', (word, count) => {
    expect(countSyllables(word)).toBe(count);
  });

  it('counts at least one syllable in any word, including numbers and other scripts', () => {
    for (const word of ['2026', 'x', 'HMRC', 'Дом', '日本語']) expect(countSyllables(word)).toBeGreaterThanOrEqual(1);
    expect(countSyllables('Café')).toBe(countSyllables('cafe'));
  });
});
