// The page's error for a step's Target_Element (task 24.11). It uses the outline's own rule for
// a Form_Error (findFormErrors() in src/watcher/repeated-error.ts): the Target_Element has
// aria-invalid="true", an element that its aria-describedby or aria-errormessage names shows
// error text, or a Form_Error sits next to it or in its form. Only reads the Page, never changes it.
import { redactNumbers } from '../shared/redact.ts';
import { elementsNamedBy, findFormErrors } from '../watcher/repeated-error.ts';
import { PAGE_ERROR_MAX_CHARS } from './text.ts';

const FIELD_SELECTOR = 'input:not([type="hidden" i]), select, textarea';

/** The elements that the element's aria-describedby and aria-errormessage name. */
function namedByField(field: Element): Element[] {
  return [...elementsNamedBy(field, 'aria-describedby'), ...elementsNamedBy(field, 'aria-errormessage')];
}

/** The smallest ancestor box around the element that holds no other field, or the form when it is reached first. */
function neighbourhood(element: Element, doc: Document): Element {
  let box = element;
  for (let parent = box.parentElement; parent !== null && parent !== doc.body && parent !== doc.documentElement; parent = box.parentElement) {
    if (parent.querySelectorAll(FIELD_SELECTOR).length > (element.matches(FIELD_SELECTOR) ? 1 : 0)) break;
    box = parent;
  }
  return box;
}

/**
 * The text of the page's error for the element, or null when the Page shows none. The text is
 * the visible words of the errors, with white space collapsed; it is '' when the Page marks the
 * element with aria-invalid="true" but shows no words.
 */
export function fieldError(doc: Document, element: Element): string | null {
  const own = namedByField(element);
  const form = element.closest('form');
  const nearby = neighbourhood(element, doc);
  // Errors that belong to another field in the same form are not this element's.
  const others = [...(form ?? doc).querySelectorAll(FIELD_SELECTOR)].filter((field) => field !== element).flatMap(namedByField);
  const belongsTo = (error: Element, owners: readonly Element[]): boolean => owners.some((owner) => owner === error || owner.contains(error) || error.contains(owner));
  const texts: string[] = [];
  let found = element.matches('[aria-invalid="true" i]');
  for (const error of findFormErrors(doc)) {
    const mine = error.elements.some((part) => belongsTo(part, own));
    const near = error.elements.some((part) => (form?.contains(part) === true || nearby.contains(part)) && !belongsTo(part, others));
    if (!mine && !near) continue;
    const text = error.text.replace(/\s+/g, ' ').trim();
    if (text !== '') texts.push(text);
    if (text !== '' || mine) found = true;
  }
  return found ? [...new Set(texts)].join(' ') : null;
}

/** The error text as the bubble quotes it: card and ID numbers hidden, and cut to about PAGE_ERROR_MAX_CHARS at a word end. */
export function shortError(text: string): string {
  const clean = redactNumbers(text.replace(/\s+/g, ' ').trim());
  if (clean.length <= PAGE_ERROR_MAX_CHARS) return clean;
  const cut = clean.slice(0, PAGE_ERROR_MAX_CHARS);
  const space = cut.lastIndexOf(' ');
  return `${(space > PAGE_ERROR_MAX_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
