import { CARD_NUMBER_PATTERN, ID_NUMBER_PATTERNS, QUESTION_MAX_CHARS, REDACTED_TEXT, SELECTION_MAX_CHARS } from './constants.ts';

/** A part of the text to hide, from start up to but not including end. */
type Range = [start: number, end: number];

const DIGIT_RUNS = new RegExp(CARD_NUMBER_PATTERN.digitRun.source, 'g');
const ID_NUMBERS = ID_NUMBER_PATTERNS.map((pattern) => new RegExp(pattern.source, `${pattern.flags}g`));

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/**
 * Card numbers: in each run of digit groups, such as "4111 1111 1111 1111 123", every span
 * of whole groups that holds 13 to 19 digits and passes the Luhn check.
 */
function cardRanges(text: string): Range[] {
  const ranges: Range[] = [];
  for (const run of text.matchAll(DIGIT_RUNS)) {
    const groups = [...run[0].matchAll(/\d+/g)].map((group) => ({
      start: run.index + group.index,
      digits: group[0],
    }));
    groups.forEach((first, index) => {
      let digits = '';
      for (const last of groups.slice(index)) {
        digits += last.digits;
        if (digits.length > CARD_NUMBER_PATTERN.maxDigits) break;
        if (digits.length >= CARD_NUMBER_PATTERN.minDigits && passesLuhn(digits)) {
          ranges.push([first.start, last.start + last.digits.length]);
        }
      }
    });
  }
  return ranges;
}

function idRanges(text: string): Range[] {
  return ID_NUMBERS.flatMap((pattern) =>
    [...text.matchAll(pattern)].map((match): Range => [match.index, match.index + match[0].length]),
  );
}

/**
 * Replaces card numbers and ID numbers in page text with REDACTED_TEXT, so they never
 * reach a Page_Outline (Requirement 6 criterion 11). Every rule marks the original text,
 * and overlapping marks are joined before hiding, so a number stays fully hidden when
 * another number touches it.
 */
export function redactNumbers(text: string): string {
  const merged: Range[] = [];
  for (const range of [...cardRanges(text), ...idRanges(text)].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  let result = '';
  let position = 0;
  for (const [start, end] of merged) {
    result += text.slice(position, start) + REDACTED_TEXT;
    position = end;
  }
  return result + text.slice(position);
}

/**
 * A typed question as it may leave the content script (task 23.1): trimmed, with card and ID
 * numbers hidden by redactNumbers(), and cut to QUESTION_MAX_CHARS. Numbers are hidden before
 * the cut, so the cut can never leave part of a number that the rules would no longer find.
 */
export function cleanQuestion(text: string): string {
  return redactNumbers(text.trim()).slice(0, QUESTION_MAX_CHARS).trim();
}

/**
 * Selected page text as it may leave the content script (task 27.5): runs of white space made
 * single, trimmed, with card and ID numbers hidden by redactNumbers() before the cut, and cut to
 * SELECTION_MAX_CHARS. Anything that is not text gives ''.
 */
export function cleanSelection(text: unknown): string {
  if (typeof text !== 'string') return '';
  return redactNumbers(text.replace(/\s+/g, ' ').trim()).slice(0, SELECTION_MAX_CHARS).trim();
}
