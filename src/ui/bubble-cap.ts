// How tall the Speech_Bubble may grow before it scrolls (task 26.4; 8.12, 14.6). The bubble and the
// 4em Ghost together cover at most MAX_COVER_FRACTION of the viewport, so the bubble may be as tall as
// (MAX_COVER_FRACTION × viewport area − the Ghost's area) ÷ the bubble's width. The bubble sits 5.5em
// above the bottom edge and keeps 1em at the top, and it never takes more than 90% of the height.
import { MAX_COVER_FRACTION } from '../shared/constants.ts';

/** The bubble's widest size, in em (styles.ts), and the Ghost's side. */
const BUBBLE_MAX_WIDTH_EM = 27;
const GHOST_SIDE_EM = 4;
/** The room under and over the bubble, in em: the Ghost's row below it and the margin above it. */
const ROOM_AROUND_EM = 6.5;
const MAX_HEIGHT_FRACTION = 0.9;

/**
 * The bubble's greatest height in px. The widest the bubble can be stands for its width, so a
 * narrower bubble covers less than the limit.
 */
export function bubbleCapPx(viewport: { width: number; height: number }, fontPx: number): number {
  const ghostArea = (GHOST_SIDE_EM * fontPx) ** 2;
  const width = Math.min(BUBBLE_MAX_WIDTH_EM * fontPx, viewport.width - 2 * fontPx);
  const room = Math.max(0, viewport.height - ROOM_AROUND_EM * fontPx);
  if (width <= 0) return room;
  const cover = (MAX_COVER_FRACTION * viewport.width * viewport.height - ghostArea) / width;
  const cap = Math.min(cover, MAX_HEIGHT_FRACTION * viewport.height, room);
  // No floor: the cover limit holds in every window, and a small bubble scrolls inside.
  return Math.floor(Math.max(cap, 0));
}
