// The Ghost's mood (task 27.7; design.md "Ghost_UI", Calm_Style and motion). One pure function
// maps what is happening in the Speech_Bubble to the Ghost's animation state, so every part of
// the Ghost_UI sets the Ghost in one way. The bubble calls it once for each change of its state,
// and Show_Me_Mode passes the direction of its pointing through the bubble. The states come from
// the sprite generator: each plays at most once or for at most 4.8 s and ends on its still
// frame, and with reduced motion the overlay shows the still frame (14.7). A mood never moves
// focus, and the sprite stays aria-hidden.
import type { BubbleState } from './bubble.ts';
import type { GhostState } from './ghost-sprite.ts';

/** The four pointing states, which Show_Me_Mode chooses by where the Target_Element is. */
export type PointState = Extract<GhostState, 'point-left' | 'point-right' | 'point-up' | 'point-down'>;

/** What the mood depends on. */
export interface MoodInput {
  /** The BubbleState shown now, or null while the content region is closed. */
  readonly state: BubbleState | null;
  /** Whether a Scam_Warning card is shown. */
  readonly warned: boolean;
  /** The direction that Show_Me_Mode points in for this state, or null. */
  readonly point: PointState | null;
  /** Whether this waiting message answers a Summon (button, shortcut, toolbar, or menu). */
  readonly summon: boolean;
}

/**
 * The Ghost's state for what is happening, or null when the Ghost is not shown.
 *
 * - an offer first showing, or the wait after a Summon: wave
 * - waiting for an answer, a summary, steps, or a safety check, and listening: think
 * - a step with a Spotlight, or an answer that points at an element: the point-* state
 * - the end of Show_Me_Mode, and a page error that was fixed: happy
 * - a Scam_Warning card, or the verdict "be careful" or "looks like a scam": careful
 * - everything else, such as a summary, an answer, "Gemini is busy", or a failed answer: idle
 */
export function moodFor({ state, warned, point, summon }: MoodInput): GhostState | null {
  if (state === null) return warned ? 'careful' : null;
  if (state.kind === 'step' && state.fixed === true) return 'happy';
  if (point !== null && (state.kind === 'step' || state.kind === 'answer')) return point;
  if (warned) return 'careful';
  switch (state.kind) {
    case 'offer':
      return 'wave';
    case 'waiting':
      return summon ? 'wave' : 'think';
    case 'listening':
      return 'think';
    case 'safety':
      if (state.report === undefined) return 'think';
      return state.report.verdict === 'be-careful' || state.report.verdict === 'looks-like-a-scam' ? 'careful' : 'idle';
    case 'notice':
      return state.done === true ? 'happy' : 'idle';
    default:
      return 'idle';
  }
}
