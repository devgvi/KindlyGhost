// The real-form rule (design.md "Watcher", task 20.1). A form counts toward Hesitation, and
// task 20.2's Local_Fallback picks it as the main form, only when it holds a password box or
// at least REAL_FORM_MIN_BOXES boxes to fill in that are not search boxes, so a search bar on
// an article does not make the Page look like a form. isRealForm() works on plain box
// descriptions, so it runs on the DOM here and on the Page_Outline in the Helper.
import { matchesWordList } from '../shared/words.ts';

/** The fewest boxes, other than search boxes, that make a real form without a password box. */
export const REAL_FORM_MIN_BOXES = 2;

/** Names and labels that mark a text box as a search box, matched as whole words. */
export const SEARCH_WORDS = ['search', 'query', 'q'] as const;

/** One box that the User can see and type in, as the real-form rule needs it. */
export interface FormBox {
  /** The box's type, such as "text", "password", or "search". */
  type: string;
  /** Whether the box is a search box (isSearchBox() or isSearchText()). */
  search: boolean;
}

/** Whether a box's name, id, placeholder, aria-label, or label text is search, query, or q, as a whole word. */
export function isSearchText(text: string): boolean {
  return matchesWordList(text, SEARCH_WORDS);
}

/**
 * Whether the element is a search box: an input with type="search", any box inside an element
 * with role="search", or a box whose name, id, placeholder, aria-label, or label is search,
 * query, or q. It reads attributes and label text only, never what the box holds.
 */
export function isSearchBox(box: Element): boolean {
  if (box instanceof HTMLInputElement && box.type === 'search') return true;
  if (box.closest('[role~="search" i]') !== null) return true;
  const labels = box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement ? Array.from(box.labels ?? []) : [];
  const texts = [
    box.getAttribute('name'),
    box.id,
    box.getAttribute('placeholder'),
    box.getAttribute('aria-label'),
    ...labels.map((label) => label.textContent),
  ];
  return texts.some((text) => text !== null && isSearchText(text));
}

/**
 * Whether the boxes of one form make a real form: one of them is a password box, or at least
 * REAL_FORM_MIN_BOXES of them are not search boxes. Pass only boxes that the User can see and
 * type in. Boxes outside any form count together as one form.
 */
export function isRealForm(boxes: Iterable<FormBox>): boolean {
  let count = 0;
  for (const box of boxes) {
    if (box.type === 'password') return true;
    if (!box.search) count += 1;
  }
  return count >= REAL_FORM_MIN_BOXES;
}
