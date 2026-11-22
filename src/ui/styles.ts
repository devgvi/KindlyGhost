// The Ghost_UI's styles (design.md "Ghost_UI", the Placement, Calm_Style and motion, and Text
// bullets; Requirement 14 criteria 5 to 7, 9, and 10). The overlay (overlay.ts) adopts them as
// constructed stylesheets in its shadow root, so the Page's style rules never reach inside and
// the Page's Content Security Policy has no style element to block. The restricted.html popup
// (task 8.6) uses the same colors and text size.
//
// The host's text size is the only size in px. Every other size is in em, so all Ghost_UI text
// follows Text_Size and not the Page's root font size, as rem would.
import { BASE_FONT_PX, BUBBLE_FONT } from '../shared/constants.ts';
import { DEFAULT_SETTINGS, SETTING_RULES } from '../shared/settings.ts';

/**
 * The Ghost_UI's fixed colors, the same on every Page. The text has at least 4.5:1 contrast
 * against the background, and the border and the focus outline at least 3:1 (WCAG 1.4.3 and
 * 1.4.11), which tests/unit/ui-styles.test.ts checks.
 */
export const UI_COLORS = {
  text: '#1f2340',
  background: '#ffffff',
  border: '#3f4466',
  focus: '#1f4fd1',
} as const;

/**
 * The Ghost_UI's text size in px, BASE_FONT_PX × Text_Size / 100 (14.6). A Text_Size that the
 * Caregiver_Panel could not save counts as the default.
 */
export function uiFontPx(textSize: number): number {
  const percent = SETTING_RULES.textSize(textSize) ? textSize : DEFAULT_SETTINGS.textSize;
  return (BASE_FONT_PX * percent) / 100;
}

/** The rule that sets the host's text size. The overlay replaces it when Text_Size changes. */
export function textSizeCss(textSize: number): string {
  return `:host { font-size: ${uiFontPx(textSize)}px !important; }`;
}

/**
 * The selector that hides the corner button while the bubble is shown, which it is for an offer, a
 * Scam_Warning card, and every other text (task 27.1). It is a CSS rule, so the button is gone as
 * soon as the bubble's `hidden` changes, and focus can go back to the button in the same step.
 * The unit test checks which states match it.
 */
export const CORNER_HIDDEN_SELECTOR = '.bubble:not([hidden]) ~ .corner';

/**
 * The overlay's rules. Rules for :host that are marked !important come from inside the shadow
 * root, so they win over every rule and inline style that the Page sets on the host, also after
 * the host moves into a Page's dialog, where rules such as `dialog > *` match it.
 */
export const OVERLAY_CSS = `
:host {
  all: initial !important;
  display: block !important;
  position: fixed !important;
  inset: 0 !important;
  pointer-events: none !important;
  font-family: ${BUBBLE_FONT} !important;
  line-height: 1.5 !important;
  color: ${UI_COLORS.text} !important;
  overflow-wrap: anywhere !important;
}

/* all: initial also undoes the browser's rule that hides a popover while it is closed. */
:host(:not(:popover-open)) {
  display: none !important;
}

/* A popover in the top layer has a backdrop over the whole viewport. A Page rule such as
   ::backdrop { background: gray } would dim the Page under the host, which stays shown. */
:host::backdrop {
  display: none !important;
}

[hidden] {
  display: none !important;
}

/* Sits on the Target_Element and dims the rest of the viewport, and never takes the pointer (5.17). */
.spotlight {
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
  border: 0.2em solid ${UI_COLORS.focus};
  border-radius: 0.3em;
  box-shadow: 0 0 0 200vmax rgba(0, 0, 0, 0.35);
}

.ghost {
  position: absolute;
  right: 1em;
  bottom: 1em;
  width: 4em;
  height: 4em;
  pointer-events: auto;
}

.ghost > svg {
  display: block;
  width: 100%;
  height: 100%;
}

/* The small Ghost button in a corner of the Page (task 27.1): 3em square, so it grows with Text_Size,
   16 px from the edges and inside the safe areas. Opaque, with a 2 px border, no glow, no shadow, and
   no animation. It comes after the bubble in the DOM, so it is the last Tab stop, and it hides while
   the bubble is shown (which holds an offer, a Scam_Warning card, or any other text), in full screen
   (overlay.ts sets hidden), and when printing. Only the button takes the pointer. */
.corner {
  position: absolute;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  box-sizing: border-box;
  width: 3em;
  height: 3em;
  min-width: 3em;
  min-height: 3em;
  margin: 0;
  padding: 0.25em;
  border: 2px solid ${UI_COLORS.border};
  border-radius: 0.75em;
  background: ${UI_COLORS.background};
  box-shadow: none;
  filter: none;
  animation: none;
  transition: none;
  cursor: pointer;
  pointer-events: auto;
}
.corner.bottom-right {
  right: calc(16px + env(safe-area-inset-right, 0px));
}
.corner.bottom-left {
  left: calc(16px + env(safe-area-inset-left, 0px));
}
.corner > svg {
  display: block;
  width: 100%;
  height: 100%;
}
.corner:focus-visible {
  outline: max(2px, 0.15em) solid ${UI_COLORS.focus};
  outline-offset: 0.15em;
}
${CORNER_HIDDEN_SELECTOR} {
  display: none !important;
}
@media print {
  .corner {
    display: none !important;
  }
}

/* Opaque, with no glow, shadow, or blur. It grows with its text and scrolls inside only above its
   cap, --kg-cap, which overlay.ts sets in px from the cover limit (bubble-cap.ts): the bubble and the
   4em Ghost together cover at most MAX_COVER_FRACTION of the viewport (8.12). Until the script sets
   it, the cap is the room above the Ghost, within 90% of the viewport height.
   The bubble is a column: the warning cards, then the content region, which has a main part (the
   text) and a lower part (the question group and the buttons). Above the cap, the lower part
   scrolls first, then the main part from its top (task 26.4). Every scroll area shows its
   scrollbar all the time, so the User sees that there is more. */
.bubble {
  --kg-cap: min(calc(100vh - 6.5em), 90vh);
  position: absolute;
  right: 1em;
  bottom: 5.5em;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  max-width: min(27em, calc(100% - 2em));
  max-height: var(--kg-cap);
  overflow: auto;
  padding: 0.6em 1em;
  border: 0.1em solid ${UI_COLORS.border};
  border-radius: 0.75em;
  background: ${UI_COLORS.background};
  color: ${UI_COLORS.text};
  pointer-events: auto;
}
.bubble > * {
  flex: 0 0 auto;
}
.bubble > .content {
  display: flex;
  flex-direction: column;
  flex: 0 1 auto;
  min-height: 0;
}
/* With a warning card shown, the whole bubble scrolls, so no card is ever squeezed. */
.bubble:has(.card) {
  scrollbar-gutter: stable;
}
.bubble:has(.card) > .content {
  flex-shrink: 0;
}
/* Classic scrollbars that stay in view, not the thin ones that fade. The thumb has 3:1 contrast
   against its track (WCAG 1.4.11). */
.bubble::-webkit-scrollbar, .main::-webkit-scrollbar, .lower::-webkit-scrollbar {
  width: 0.8em;
  background: #e6e8f2;
}
.bubble::-webkit-scrollbar-thumb, .main::-webkit-scrollbar-thumb, .lower::-webkit-scrollbar-thumb {
  border: 0.15em solid #e6e8f2;
  border-radius: 0.4em;
  background: ${UI_COLORS.border};
}
/* The main part takes the room its text needs. Only when the lower part would have no room does it
   scroll by itself, from its top: it keeps at least 60% of the room inside the cap, and more when
   the lower part's usual 7em is left over. The padding and the negative margin leave room for the focus outline. */
.main {
  flex: 0 0 auto;
  box-sizing: border-box;
  max-height: max(calc((var(--kg-cap) - 1.4em) * 0.6), calc(var(--kg-cap) - 8.4em));
  overflow-y: auto;
  scrollbar-gutter: stable;
  margin: -0.35em -0.35em 0;
  padding: 0.35em 0.35em 0.1em;
}
.lower {
  flex: 1 1 auto;
  box-sizing: border-box;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
  margin: 0 -0.35em -0.35em;
  padding: 0.35em;
}
.main p, .lower p {
  margin: 0 0 0.35em;
}
.main p:last-child, .lower p:last-child {
  margin-bottom: 0;
}

/* One card per Scam_Warning, above the content region, in the same calm colors. No flashing,
   shaking, or red alarm styles (8.11). A thicker border sets each card apart. */
.card {
  margin: 0 0 0.5em;
  padding: 0.3em 0.6em;
  border: 0.15em solid ${UI_COLORS.border};
  border-radius: 0.5em;
}
.card > p {
  margin: 0 0 0.3em;
}
/* The small, calm line that names the helper that answered (21.3). Its color keeps well over
   4.5:1 contrast on the background. */
.answered-by {
  margin: 0.25em 0 0.5em;
  font-size: 0.85em;
  color: ${UI_COLORS.border};
}
.verdict {
  font-weight: bold;
}
/* The signs of the "Is this safe?" check: a plain list, each sign then the page's own words in quotes. */
.signs {
  margin: 0 0 0.35em;
  padding: 0 0 0 1.3em;
}
.signs li {
  margin: 0 0 0.25em;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5em;
}
/* Controls show the bubble's font and colors, not the browser's own. */
button, input, select, textarea {
  font: inherit;
  letter-spacing: inherit;
  word-spacing: inherit;
  color: inherit;
}

/* The "Ask the Ghost" box (task 23.1): its label, then one row with the text box, which takes the
   free width, the Send button, and the microphone. Every target is at least 24 px high. The row of
   buttons under it wraps, so Ask someone I trust and the step buttons share a row where they fit. */
.ask {
  margin: 0 0 0.15em;
}
.ask > label {
  display: block;
}
.ask-row, .actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25em 0.5em;
}
.ask-row {
  margin-top: 0.15em;
}
.ask-row input {
  flex: 1 1 6em;
  box-sizing: border-box;
  min-width: 0;
  min-height: 1.8em;
  margin: 0;
  padding: 0.2em 0.4em;
  border: 0.1em solid ${UI_COLORS.border};
  border-radius: 0.3em;
  background: ${UI_COLORS.background};
}
.ask + .actions {
  margin-top: 0.15em;
}
.main + .lower > .actions:first-child {
  margin-top: 0;
}
/* The microphone button (task 27.7): at least 44 px square at the smallest Text_Size, and bigger with
   Text_Size, as its size is in em. An inline icon in the text's color, then the visible label, a 2 px
   border at 3:1 contrast, and the focus outline of every control. No animation. */
.talk, .mic {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4em;
  box-sizing: border-box;
  min-width: 2.5em;
  min-height: 2.5em;
  padding: 0.2em 0.7em;
  border: 0.1em solid ${UI_COLORS.border};
  border-radius: 0.5em;
  background: ${UI_COLORS.background};
  animation: none;
  transition: none;
}
.talk > svg, .mic > svg {
  flex: 0 0 auto;
  width: 1.3em;
  height: 1.3em;
}
button {
  min-width: 1.5em;
  min-height: 1.5em;
}

/* The Message_Preview's send links: the bubble's text color, underlined, in the row of Copy and
   wrapping to their own lines when they must, each with a target at least 24 px high (9.3, 9.4). */
a {
  display: block;
  min-height: 1.5em;
  margin: 0;
  color: inherit;
  text-decoration: underline;
  overflow-wrap: anywhere;
}

:focus-visible {
  outline: 0.15em solid ${UI_COLORS.focus};
  outline-offset: 0.15em;
}

/* The live regions: out of sight, but always there for screen readers. */
.live {
  position: absolute;
  top: 0;
  left: 0;
  width: 0.05em;
  height: 0.05em;
  margin: 0;
  padding: 0;
  border: 0;
  white-space: nowrap;
  clip-path: inset(50%);
  pointer-events: none;
}

/* Every change happens in one step (14.7). The Ghost also shows still frames then. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
    scroll-behavior: auto !important;
  }
}
`;
