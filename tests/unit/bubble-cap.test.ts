// The bubble's greatest height (task 26.4; 8.12).
import { describe, expect, it } from 'vitest';
import { MAX_COVER_FRACTION } from '../../src/shared/constants.ts';
import { bubbleCapPx } from '../../src/ui/bubble-cap.ts';

describe('bubbleCapPx', () => {
  it('keeps the bubble and the Ghost within the cover limit and the bubble inside the window', () => {
    for (const [width, height, font] of [[1280, 720, 20], [1024, 600, 20], [1920, 1080, 20], [800, 600, 40], [320, 800, 40]] as const) {
      const cap = bubbleCapPx({ width, height }, font);
      const bubbleWidth = Math.min(27 * font, width - 2 * font);
      expect(cap * bubbleWidth + (4 * font) ** 2).toBeLessThanOrEqual(MAX_COVER_FRACTION * width * height);
      expect(cap).toBeLessThanOrEqual(0.9 * height);
      expect(cap).toBeLessThanOrEqual(height - 6.5 * font);
    }
  });

  it('lets the bubble take most of a 1280 by 720 window, far above the old 16%', () => {
    expect(bubbleCapPx({ width: 1280, height: 720 }, 20)).toBe(590);
  });

  it('stays inside the room that is there', () => {
    expect(bubbleCapPx({ width: 300, height: 200 }, 20)).toBe(70);
  });
});
