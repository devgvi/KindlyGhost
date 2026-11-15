// Checks number redaction in page text (design.md "Page_Key and Page_Outline"). Criteria: 6.3, 6.11.
import { describe, expect, it } from 'vitest';
import { REDACTED_TEXT } from '../../src/shared/constants.ts';
import { redactNumbers } from '../../src/shared/redact.ts';

const hidden = (text: string): string => `Number: ${text}.`.replace(text, REDACTED_TEXT);

describe('redactNumbers: card numbers', () => {
  it.each([
    ['4111 1111 1111 1111', 'in groups of four split by spaces'],
    ['4111-1111-1111-1111', 'split by hyphens'],
    ['4111111111111111', 'unbroken'],
    ['3782 822463 10005', 'in 4, 6, and 5 digit groups'],
    ['4222222222222', 'with 13 digits'],
    ['4111111111111111110', 'with 19 digits'],
  ])('hides the Luhn-valid number %s, %s', (number) => {
    expect(redactNumbers(`Number: ${number}.`)).toBe(hidden(number));
  });

  it.each([
    ['4111 1111 1111 1112', 'fails the Luhn check'],
    ['411111111117', 'passes the Luhn check with only 12 digits'],
    ['41111111111111111115', 'passes the Luhn check with 20 digits'],
  ])('keeps %s, which %s', (number) => {
    expect(redactNumbers(`Number: ${number}.`)).toBe(`Number: ${number}.`);
  });

  it('hides a card number that another number touches', () => {
    expect(redactNumbers('4111 1111 1111 1111 123')).toBe(`${REDACTED_TEXT} 123`);
    expect(redactNumbers('Ref 123-45-6789 4111 1111 1111 1111 now')).not.toMatch(/\d/);
  });

  it('hides all of a card number whose first group looks like an ID number', () => {
    expect(redactNumbers('Card 411111111 1111111 on file')).toBe(`Card ${REDACTED_TEXT} on file`);
  });

  it('hides a card number set off by punctuation', () => {
    expect(redactNumbers('(4111-1111-1111-1111).')).toBe(`(${REDACTED_TEXT}).`);
  });
});

describe('redactNumbers: ID numbers', () => {
  it.each([
    ['123-45-6789', 'a US social security number split by hyphens'],
    ['123 45 6789', 'a US social security number split by spaces'],
    ['123456789', 'a US social security number as 9 digits'],
    ['QQ 12 34 56 C', 'a UK National Insurance number with spaces'],
    ['qq123456c', 'a UK National Insurance number in lowercase'],
    ['C12345678', 'a passport number'],
  ])('hides %s, %s', (number) => {
    expect(redactNumbers(`Number: ${number}.`)).toBe(hidden(number));
  });

  it.each(['12345678', '1234567890', 'C1234567'])('keeps %s, which matches no ID format', (number) => {
    expect(redactNumbers(`Number: ${number}.`)).toBe(`Number: ${number}.`);
  });
});

it('keeps phone numbers, dates, and prices', () => {
  const text = 'Call 0800 123 4567 or +44 20 7946 0958 before 2026-12-04. It costs £1,234.56.';
  expect(redactNumbers(text)).toBe(text);
});
