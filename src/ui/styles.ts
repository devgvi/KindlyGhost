// The Ghost_UI's styles (design.md "Ghost_UI", the Placement, Calm_Style and motion, and Text
// bullets; Requirement 14 criteria 5 to 7, 9, and 10). The overlay (overlay.ts) adopts them as
// constructed stylesheets in its shadow root, so the Page's style rules never reach inside and
// the Page's Content Security Policy has no style element to block. The restricted.html popup
// (task 8.6) uses the same colors and text size.
//
// The host's text size is the only size in px. Every other size is in em, so all Ghost_UI text
// follows Text_Size and not the Page's root font size, as rem would.
import { BASE_FONT_PX, BUBBLE_FONT, MAX_COVER_FRACTION } from '../shared/constants.ts';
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

/* Opaque, with no glow, shadow, or blur, and it scrolls inside instead of cutting text off.
   Its height leaves room for the 4em Ghost within MAX_COVER_FRACTION of the viewport height, and
   neither is wider than the viewport, so together they cover at most that much of its area (8.12). */
.bubble {
  position: absolute;
  right: 1em;
  bottom: 5.5em;
  box-sizing: border-box;
  max-width: min(22em, calc(100% - 2em));
  max-height: min(calc(100% - 6.5em), calc(${MAX_COVER_FRACTION * 100}% - 4em));
  overflow: auto;
  padding: 0.75em 1em;
  border: 0.1em solid ${UI_COLORS.border};
  border-radius: 0.75em;
  background: ${UI_COLORS.background};
  color: ${UI_COLORS.text};
  pointer-events: auto;
}

/* One card per Scam_Warning, above the content region, in the same calm colors. No flashing,
   shaking, or red alarm styles (8.11). A thicker border sets each card apart. */
.card {
  margin: 0 0 0.75em;
  padding: 0.5em 0.75em;
  border: 0.15em solid ${UI_COLORS.border};
  border-radius: 0.5em;
}
.card > p {
  margin: 0 0 0.5em;
}
/* The small, calm line that names the helper that answered (21.3). Its color keeps well over
   4.5:1 contrast on the background. */
.answered-by {
  margin: 0.25em 0 0.5em;
  font-size: 0.85em;
  color: ${UI_COLORS.border};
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

/* The "Ask me" box (task 23.1): its label above a full-width text box with a 3:1 border, and a
   target at least 24 px high, then the Send button. */
.ask {
  margin: 0.5em 0;
}
.ask > label {
  display: block;
}
.ask input {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 1.8em;
  margin: 0.25em 0;
  padding: 0.2em 0.4em;
  border: 0.1em solid ${UI_COLORS.border};
  border-radius: 0.3em;
  background: ${UI_COLORS.background};
}

/* The Message_Preview's send links: the bubble's text color, underlined, each on its own line
   with a target at least 24 px high (9.3, 9.4). */
a {
  display: block;
  min-height: 1.5em;
  margin: 0.25em 0;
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
