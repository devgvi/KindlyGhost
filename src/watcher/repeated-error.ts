// Repeated_Error detection (design.md "Watcher", Requirement 1 criterion 3). A Repeated_Error is
// a Page showing the same Form_Error again after the User repeats the action that caused it,
// such as sending the same form twice. ERROR_SETTLE_MS after the User sends a form or clicks its
// submit button, and once after the next document loads when a form was sent from the one
// before, this file collects the Page's Form_Errors. Each gets a fingerprint: its text with card
// and ID numbers hidden, or for an invalid event, the field's label. The tab's FingerprintStore
// keeps the fingerprints it has seen on each Page_Key, also across reloads, and each one seen
// before makes one Repeated_Error. The caller turns each into a Struggle_Signal (task 4.6).
// Only isFilled() looks at what a field holds, and no fingerprint includes it.
import { ERROR_CLASS_PATTERN, ERROR_SETTLE_MS } from '../shared/constants.ts';
import { isGhostHost } from '../shared/ghost-host.ts';
import { pageKeyOf } from '../shared/page-key.ts';
import { redactNumbers } from '../shared/redact.ts';
import { isEditableField, type WatchedEvent } from './events.ts';
import { isFilled, type FieldElement } from './fields.ts';

/**
 * What one tab keeps for Repeated_Error outside the Page, so a reload resets none of it: the
 * Form_Error fingerprints that the tab has seen on each Page_Key, and whether the User sent a
 * form from the tab's current document. Task 4.6 keeps it in the tab's TabRecord in the
 * service worker, with the fingerprints hashed.
 */
export interface FingerprintStore {
  /**
   * Adds the fingerprints to those that the tab has seen on the Page_Key, and resolves to how
   * many of them the tab had seen there before. The detector gives each fingerprint once.
   */
  remember(pageKey: string, fingerprints: readonly string[]): Promise<number>;
  /** Notes that the User sent a form from the tab's current document. */
  noteSubmit(): void;
  /**
   * Resolves to whether the User sent a form from the tab's document since the last call, and
   * forgets it. Each new document calls this once, as it starts, to learn whether a form sent
   * from the document before led to it.
   */
  takeSubmit(): Promise<boolean>;
}

export interface RepeatedErrorOptions {
  store: FingerprintStore;
  /** Called with the time of each Repeated_Error: once for each Form_Error that the tab had seen on the Page_Key. */
  onRepeatedError: (time: number) => void;
}

export interface RepeatedErrorDetector {
  /** The onEvent handler for watchEvents(). Sending a form, or clicking its submit button, starts the wait. */
  readonly onEvent: (event: WatchedEvent) => void;
  /** Stops watching the Page and drops any waiting collection. No Repeated_Error follows. */
  stop(): void;
}

/** Elements with the alert role, which Pages use for messages such as "There is a problem". */
const ALERT_SELECTOR = '[role~="alert"]';

/** Fields that the Page marks as wrong. */
const INVALID_FIELD_SELECTOR = '[aria-invalid="true" i]';

/** Elements whose text is not page text that the User reads, or is what a field holds, as in a textarea. */
const NOT_PAGE_TEXT = 'script, style, template, noscript, textarea, select, datalist';

/** The text as a fingerprint: white space collapsed, and card and ID numbers hidden (6.11). */
function fingerprintOf(text: string): string {
  return redactNumbers(text.replace(/\s+/g, ' ').trim());
}

/**
 * The page text inside the element, with a space between the texts of its parts. It leaves out
 * the text in scripts, styles, fields, and elements that the User can edit, which may hold what
 * the User typed, and also hidden text when onlyShown is true.
 */
export function pageText(element: Element, onlyShown: boolean): string {
  const parts: string[] = [];
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || parent.closest(NOT_PAGE_TEXT) !== null || isEditableField(parent)) continue;
    if (onlyShown && !parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    parts.push(node.nodeValue ?? '');
  }
  return parts.join(' ');
}

/** The elements that the element's attribute names by id, such as aria-describedby="hint mistake". */
export function elementsNamedBy(element: Element, attribute: string): HTMLElement[] {
  return (element.getAttribute(attribute) ?? '')
    .split(/\s+/)
    .filter((id) => id !== '')
    .map((id) => element.ownerDocument.getElementById(id))
    .filter((named): named is HTMLElement => named !== null);
}

function hasAncestorIn(element: Element, elements: ReadonlySet<Element>): boolean {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    if (elements.has(parent)) return true;
  }
  return false;
}

/** One Form_Error that the Page has, as findFormErrors() finds it. */
export interface FormError {
  /** The elements whose text makes the Form_Error, in page order. */
  elements: Element[];
  /** Their visible text, with a space between parts. Empty when the Page shows none of it, so the Page shows no Form_Error. */
  text: string;
}

/**
 * The Form_Errors on the Page (design.md "Watcher"). An element with the alert role, or an
 * element in a form whose class or id matches ERROR_CLASS_PATTERN, makes one with its visible
 * text, and only the outermost of these count, so a message and the icon or heading inside it
 * make one Form_Error. A field with aria-invalid="true" makes one from the visible text of the
 * elements that its aria-describedby and aria-errormessage name, unless one of them is already
 * part of an element above. The Page shows a Form_Error only when its text is not empty.
 * Repeated_Error fingerprints the texts, and buildOutline() lists them and marks the fields
 * that they belong to.
 */
export function findFormErrors(doc: Document): FormError[] {
  const shown = new Set<Element>(doc.querySelectorAll(ALERT_SELECTOR));
  for (const element of doc.querySelectorAll('form *')) {
    if (ERROR_CLASS_PATTERN.test(element.id) || ERROR_CLASS_PATTERN.test(element.getAttribute('class') ?? '')) {
      shown.add(element);
    }
  }
  const errors = [...shown]
    .filter((element) => !isGhostHost(element) && !hasAncestorIn(element, shown))
    .map((element): FormError => ({ elements: [element], text: pageText(element, true) }));
  for (const field of doc.querySelectorAll(INVALID_FIELD_SELECTOR)) {
    const described = new Set([...elementsNamedBy(field, 'aria-describedby'), ...elementsNamedBy(field, 'aria-errormessage')]);
    if ([...described].some((element) => shown.has(element) || hasAncestorIn(element, shown))) continue;
    errors.push({
      elements: [...described],
      text: [...described].map((element) => pageText(element, true)).join(' '),
    });
  }
  return errors;
}

/** The texts of the Form_Errors on the Page, including empty ones. */
function formErrorTexts(doc: Document): string[] {
  return findFormErrors(doc).map((error) => error.text);
}

/**
 * The field's label, from the sources that design.md "Page_Key and Page_Outline" lists, in
 * order: its label elements, the elements that aria-labelledby names, aria-label, placeholder,
 * title, and then name. White space is collapsed and card and ID numbers are hidden (6.11).
 */
export function fieldLabel(field: FieldElement): string {
  const sources = [
    () => Array.from(field.labels ?? [], (label) => pageText(label, false)).join(' '),
    () => elementsNamedBy(field, 'aria-labelledby').map((element) => pageText(element, false)).join(' '),
    () => field.getAttribute('aria-label') ?? '',
    () => field.getAttribute('placeholder') ?? '',
    () => field.getAttribute('title') ?? '',
    () => field.getAttribute('name') ?? '',
  ];
  for (const source of sources) {
    const label = fingerprintOf(source());
    if (label !== '') return label;
  }
  return '';
}

/**
 * The fingerprint of the Form_Error that an invalid event shows: the field's label, or for a
 * radio button the name of its group, because each radio button in a required group gets the
 * event and the group makes one Form_Error.
 */
function invalidFingerprint(field: FieldElement): string {
  if (field instanceof HTMLInputElement && field.type === 'radio' && field.name !== '') return fingerprintOf(field.name);
  return fieldLabel(field);
}

function isRequiredField(element: Element): element is FieldElement {
  return (
    (element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement) &&
    element.required
  );
}

/** Whether the element is, or is inside, a button that sends a form: a submit or image button with a form owner. */
export function isSubmitButton(element: Element): boolean {
  const control = element.closest('button, input');
  if (control instanceof HTMLButtonElement) return control.type === 'submit' && control.form !== null;
  if (control instanceof HTMLInputElement) {
    return (control.type === 'submit' || control.type === 'image') && control.form !== null;
  }
  return false;
}

/**
 * Starts watching this Page for Repeated_Errors, and calls onRepeatedError for each one.
 *
 * The Watcher collects the Page's Form_Errors ERROR_SETTLE_MS after the User sends a form or
 * clicks a form's submit button, which also covers a click that fails the browser's checks and
 * sends nothing. A click and the sending it starts, or several tries in a row, make one
 * collection, ERROR_SETTLE_MS after the last. The Form_Errors are the texts that
 * formErrorTexts() finds, plus the required fields that isFilled() reports empty when an
 * invalid event reaches them after the User's try. Chrome marks invalid events as trusted even
 * when a Page script calls checkValidity(), so an invalid event with no try before it counts
 * for nothing. When the tab's FingerprintStore says that a form sent from the document before
 * led to this one, the Watcher also collects once, ERROR_SETTLE_MS after this document loads.
 * Each fingerprint that the tab has seen on the Page_Key makes one Repeated_Error.
 */
export function detectRepeatedErrors({ store, onRepeatedError }: RepeatedErrorOptions): RepeatedErrorDetector {
  const listeners = new AbortController();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the waiting collection follows the User's try in this document, so that invalid events count. */
  let tried = false;
  /** Fingerprints from the invalid events since the User's try. */
  const invalidPrints = new Set<string>();

  /** Collects the Form_Errors ERROR_SETTLE_MS from now, in place of any collection that waits. */
  function waitToCollect(): void {
    clearTimeout(timer);
    timer = setTimeout(collect, ERROR_SETTLE_MS);
  }

  function collect(): void {
    timer = undefined;
    tried = false;
    const time = Date.now();
    const prints = new Set(invalidPrints);
    invalidPrints.clear();
    for (const text of formErrorTexts(document)) {
      const print = fingerprintOf(text);
      if (print !== '') prints.add(print);
    }
    if (prints.size === 0) return;
    store.remember(pageKeyOf(new URL(location.href)), [...prints]).then(
      (seen) => {
        for (let count = 0; count < Math.min(seen, prints.size) && !stopped; count++) onRepeatedError(time);
      },
      () => undefined,                           // with no answer from the store, this showing records nothing
    );
  }

  /** Waits for the document to finish loading, then collects once ERROR_SETTLE_MS later. */
  function collectAfterLoad(): void {
    if (document.readyState === 'complete') {
      waitToCollect();
      return;
    }
    // A Page script can dispatch a fake readystatechange event, but it cannot change readyState.
    const onChange = (): void => {
      if (document.readyState !== 'complete') return;
      document.removeEventListener('readystatechange', onChange);
      waitToCollect();
    };
    document.addEventListener('readystatechange', onChange, { signal: listeners.signal });
  }

  store.takeSubmit().then(
    (submitted) => {
      if (submitted && !stopped) collectAfterLoad();
    },
    () => undefined,                             // with no answer from the store, this load collects nothing
  );

  return {
    onEvent: ({ type, target }) => {
      if (stopped) return;
      if (type === 'submit' || (type === 'click' && isSubmitButton(target))) {
        if (type === 'submit') store.noteSubmit();
        tried = true;
        waitToCollect();
      } else if (type === 'invalid' && tried && isRequiredField(target) && !isFilled(target)) {
        const print = invalidFingerprint(target);
        if (print !== '') invalidPrints.add(print);
      }
    },
    stop() {
      stopped = true;
      listeners.abort();
      clearTimeout(timer);
      timer = undefined;
      tried = false;
      invalidPrints.clear();
    },
  };
}
