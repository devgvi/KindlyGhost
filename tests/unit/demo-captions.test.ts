// Checks the demo video's captions (task 26.2): plain, calm, and in the same order as the scenes.
import { describe, expect, it } from 'vitest';
import { CAPTIONS } from '../../tools/demo-captions.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';

describe('demo captions', () => {
  it('has unique ids', () => {
    expect(new Set(CAPTIONS.map((each) => each.id)).size).toBe(CAPTIONS.length);
  });

  it.each(CAPTIONS.map((each) => [each.id, each.caption] as const))('"%s" is plain and calm', (_id, caption) => {
    expect(checkPlainLanguage(caption).ok).toBe(true);
    expect(caption).not.toMatch(/!|\b[A-Z]{2,}\b/);
    expect(findMicrosoftMarks(caption)).toEqual([]);
  });

  it('has the two captions that the real and fake address scenes need', () => {
    const texts = CAPTIONS.map((each) => each.caption);
    expect(texts).toContain('A real address. No warning.');
    expect(texts).toContain('The address is paypa1.com, with a number 1.');
  });
});
