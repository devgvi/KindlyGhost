// Checks the Microsoft_Mark search that the Built_In_Text and Helper checks use.
// Criteria: 15.3, 15.5, 15.6.
import { describe, expect, it } from 'vitest';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';

describe('findMicrosoftMarks', () => {
  it.each([
    ['Microsoft', 'A Microsoft page'],
    ['Microsoft', 'sign in at microsoftonline.com'],
    ['Office Assistant', 'the OFFICE ASSISTANT'],
    ['Clippit', 'clippit says hello'],
    ['Hoverbot', 'TheHoverbotFan'],
    ['📎', 'a 📎 icon'],
  ])('finds %s in "%s"', (mark, text) => {
    expect(findMicrosoftMarks(text)).toEqual([mark]);
  });

  it('leaves everyday words alone, even when they are also character names', () => {
    const text = 'You will see links to the maximum amount early on. Rocky roads and scribbles are fine.';
    expect(findMicrosoftMarks(text)).toEqual([]);
  });

  it('finds every mark in a text', () => {
    expect(findMicrosoftMarks('Microsoft and its Office Assistant')).toEqual(['Microsoft', 'Office Assistant']);
  });
});
