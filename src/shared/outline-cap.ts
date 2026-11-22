// The Page_Outline cap (design.md "Page_Key and Page_Outline"; 4.1, 6.4), split from
// src/watcher/outline.ts for task 23.5. It reads no DOM, so the service worker can trim an
// outline that the content script built with OUTLINE_MAX_CHARS_CLOUD down to OUTLINE_MAX_CHARS
// before it goes to the on-device AI.
import type { PageOutline } from './types.ts';

/** The number of characters that the value takes in the outline JSON. */
export function jsonLength(value: unknown): number {
  return JSON.stringify(value).length;
}

/**
 * The longest start of the list that fits in room characters of outline JSON, counting the
 * comma before each item after the first.
 */
function keepStart<T>(items: readonly T[], room: number): T[] {
  let used = 0;
  let kept = 0;
  for (const item of items) {
    const extra = jsonLength(item) + (kept > 0 ? 1 : 0);
    if (used + extra > room) break;
    used += extra;
    kept++;
  }
  return items.slice(0, kept);
}

/** The longest start of the text, ending between words, whose JSON takes at most room characters. */
function clipText(text: string, room: number): string {
  if (jsonLength(text) <= room) return text;
  const words = text.split(' ');
  let low = 0;
  let high = words.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (jsonLength(words.slice(0, middle).join(' ')) <= room) low = middle;
    else high = middle - 1;
  }
  return words.slice(0, low).join(' ');
}

/**
 * The start of the body text entries that fits in maxChars characters of JSON (task 27.4). An
 * entry that does not fit whole is cut between words, and nothing comes after it.
 */
export function textExcerpt(entries: readonly string[], maxChars: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const entry of entries) {
    const extra = (kept.length > 0 ? 1 : 0) + jsonLength(entry);
    if (used + extra <= maxChars) {
      kept.push(entry);
      used += extra;
      continue;
    }
    const room = maxChars - used - (kept.length > 0 ? 1 : 0);
    const clipped = clipText(entry, room);
    if (clipped !== '') kept.push(clipped);
    break;
  }
  return kept;
}

/**
 * Caps the outline, in place, at maxChars characters of JSON. Body text goes first, from the
 * end of the Page, then headings, and then links from the end, so dialogs, Form_Errors, fields,
 * and buttons fit, and the header and navigation links that buildOutline() puts first stay
 * longest (task 23.5). Only when those alone are too long, as on a Page with hundreds of fields,
 * does it shorten dialog texts between words and then drop the last items in this order:
 * buttons outside forms and dialogs, each form's fields and buttons from the last form back,
 * whole forms, each dialog's buttons, whole dialogs, and Form_Errors. Last, it shortens the title.
 */
export function capOutline(outline: PageOutline, maxChars: number): void {
  const fits = (): boolean => jsonLength(outline) <= maxChars;
  /** Keeps the start of one list that fits with everything else, and says whether the outline fits now. */
  const shorten = <T>(items: T[], set: (kept: T[]) => void): boolean => {
    set([]);
    const room = maxChars - jsonLength(outline);
    set(keepStart(items, room));
    return room >= 0;
  };
  /** Shortens one string between words so the outline fits, if it can, and says whether it fits now. */
  const clip = (text: string, set: (clipped: string) => void): boolean => {
    set('');
    const room = maxChars - jsonLength(outline) + jsonLength('');
    set(room >= jsonLength('') ? clipText(text, room) : '');
    return fits();
  };

  if (fits()) return;
  const cuts: (() => boolean)[] = [
    () => shorten(outline.text, (kept) => (outline.text = kept)),
    () => shorten(outline.headings, (kept) => (outline.headings = kept)),
    () => shorten(outline.links, (kept) => (outline.links = kept)),
    ...outline.dialogs.toReversed().map((dialog) => () => clip(dialog.text, (text) => (dialog.text = text))),
    () => shorten(outline.buttons, (kept) => (outline.buttons = kept)),
    ...outline.forms.toReversed().flatMap((form) => [
      () => shorten(form.fields, (kept) => (form.fields = kept)),
      () => shorten(form.buttons, (kept) => (form.buttons = kept)),
    ]),
    () => shorten(outline.forms, (kept) => (outline.forms = kept)),
    ...outline.dialogs.toReversed().map((dialog) => () => shorten(dialog.buttons, (kept) => (dialog.buttons = kept))),
    () => shorten(outline.dialogs, (kept) => (outline.dialogs = kept)),
    () => shorten(outline.formErrors, (kept) => (outline.formErrors = kept)),
    () => clip(outline.title, (title) => (outline.title = title)),
  ];
  for (const cut of cuts) if (cut()) return;
}

/**
 * A copy of the outline capped at maxChars, or the outline itself when it already fits. With
 * keepTextChars, the start of the body text that fits in that many characters of JSON is set
 * aside first and put back last, so it is the rest of the outline that gives way (task 27.4).
 */
export function trimOutline(outline: PageOutline, maxChars: number, keepTextChars = 0): PageOutline {
  if (jsonLength(outline) <= maxChars) return outline;
  const copy = structuredClone(outline);
  if (keepTextChars <= 0) {
    capOutline(copy, maxChars);
    return copy;
  }
  const kept = keepStart(copy.text, keepTextChars);
  copy.text = [];
  capOutline(copy, maxChars - (jsonLength(kept) - jsonLength([])));
  copy.text = kept;
  return copy;
}
