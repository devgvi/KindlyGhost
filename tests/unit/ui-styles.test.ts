// Checks the Ghost_UI's styles (src/ui/styles.ts, design.md "Ghost_UI", Text bullet): the text
// size in px from Text_Size, every other size in em, and fixed colors with enough contrast.
// tests/e2e/overlay.spec.ts checks the styles as Chromium applies them. Criteria: 14.5, 14.6.
import { describe, expect, it } from 'vitest';
import { BASE_FONT_PX } from '../../src/shared/constants.ts';
import { OVERLAY_CSS, textSizeCss, UI_COLORS, uiFontPx } from '../../src/ui/styles.ts';
import { contrastRatio } from '../support/contrast.ts';

describe('the text size', () => {
  it.each([
    [100, 20],
    [133, 26.6],
    [150, 30],
    [200, 40],
  ])('is BASE_FONT_PX × Text_Size / 100 in px: %i%% gives %fpx (14.6)', (textSize, px) => {
    expect(uiFontPx(textSize)).toBe(px);
    expect(textSizeCss(textSize)).toBe(`:host { font-size: ${px}px !important; }`);
  });

  it.each([99, 201, 150.5, Number.NaN])('is the default for a Text_Size that the Caregiver_Panel cannot save, such as %d', (textSize) => {
    expect(uiFontPx(textSize)).toBe(BASE_FONT_PX);
  });

  it('is the only size in px, and nothing is in rem, which follows the Page (14.6)', () => {
    // The corner button keeps a 16 px margin, a 2 px border, and a 2 px least outline whatever the Text_Size (task 27.1). Its size is still 3em.
    const withoutCornerLengths = OVERLAY_CSS.replace(/\b(?:16|2)px\b/g, '').replace(/env\([^)]*0px\)/g, '');
    expect(withoutCornerLengths).not.toMatch(/\d(?:px|rem)\b/);
    expect(OVERLAY_CSS.match(/\b(?:16|2)px\b/g)?.length).toBeLessThanOrEqual(6);
  });
});

describe('the colors', () => {
  it('give text at least 4.5:1 contrast on the bubble background (14.5)', () => {
    expect(contrastRatio(UI_COLORS.text, UI_COLORS.background)).toBeGreaterThanOrEqual(4.5);
  });

  it('give the bubble border and the focus outline at least 3:1 against the background (WCAG 1.4.11)', () => {
    expect(contrastRatio(UI_COLORS.border, UI_COLORS.background)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(UI_COLORS.focus, UI_COLORS.background)).toBeGreaterThanOrEqual(3);
  });
});

it('measures contrast as WCAG does', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
  expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  expect(contrastRatio('#3f4466', '#3f4466')).toBe(1);
});
