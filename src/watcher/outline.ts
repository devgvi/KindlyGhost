// The Page_Outline (design.md "Watcher", "Page_Key and Page_Outline", and Data Models). It is
// the only page content that the Helper and the Scam_Detector send to an AI_Model, so it is
// built only for a help-request after Share_Consent or for a scam-check (Requirement 2
// criterion 2, 4.1), and it holds no form field values (6.1 to 6.3). One walk over the DOM in
// page order collects the title, headings, body text, forms and their fields and buttons,
// dialogs (cookie banners marked), other buttons, links, and Form_Errors. The walk skips hidden
// elements, the Ghost_UI host, scripts, styles, and templates, and never takes the text inside
// a textarea, a select, or an element that the User can edit. A field is described only by its
// label, type, required state, whether isFilled() says it is filled, its kind, whether a
// Form_Error belongs to it, and whether isSearchBox() says it is a search box. Every string has its white space collapsed and its card and ID
// numbers hidden (6.11), and every field, button, link, and dialog gets a selector that matches
// only that element. Like the rest of the Watcher, this file never reads what a field holds.
import { CONSENT_BUTTON_WORDS, COOKIE_WORDS, OUTLINE_MAX_CHARS, WIDGET_WORDS } from '../shared/constants.ts';
import { isGhostHost } from '../shared/ghost-host.ts';
import { capOutline, textExcerpt } from '../shared/outline-cap.ts';
import { redactNumbers } from '../shared/redact.ts';
import type { OutlineControl, OutlineField, PageOutline } from '../shared/types.ts';
import { matchesWordList } from '../shared/words.ts';
import { classifyField } from './classify.ts';
import { isEditableField } from './events.ts';
import { isFilled, type FieldElement } from './fields.ts';
import { boxState, cookieBanners, DIALOG_SELECTOR } from './hesitation.ts';
import { isSearchBox } from './real-form.ts';
import { elementsNamedBy, fieldLabel, findFormErrors, isSubmitButton, pageText } from './repeated-error.ts';

type OutlineForm = PageOutline['forms'][number];
type OutlineDialog = PageOutline['dialogs'][number];
type OutlineLink = PageOutline['links'][number];

/** Elements whose content the browser never shows as page text, so the walk leaves them out. */
const SKIPPED_ELEMENTS = new Set(['head', 'script', 'style', 'template', 'noscript', 'datalist', 'iframe']);

/** Input types that make a button, not a field. */
const BUTTON_INPUT_TYPES = new Set(['submit', 'button', 'reset', 'image']);

/** What an input button shows when its value attribute is missing, as Chrome shows it. */
const DEFAULT_CAPTIONS: Readonly<Record<string, string>> = { submit: 'Submit', reset: 'Reset', image: 'Submit' };

/** Elements that sit inside a line of text. Every other element starts a new entry of body text. */
const INLINE_ELEMENTS = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'big', 'br', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins',
  'kbd', 'label', 'mark', 'nobr', 'output', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'small', 'span', 'strong', 'sub',
  'sup', 'time', 'tt', 'u', 'var', 'wbr',
]);

/** Fields that the Page marks as wrong. */
const INVALID_FIELD_SELECTOR = '[aria-invalid="true" i]';

/** Where a node sits in the Page, which decides where its text goes. Each child gets its own copy. */
interface Context {
  /** The outermost dialog around the node, which takes its text. Dialogs inside it join it. */
  dialog: DialogDraft | null;
  /** Inside a button, whose label already holds the text. */
  inButton: boolean;
  /** Inside a heading, a button, or the label of a field in the outline, which hold the text, so it is not body text. */
  owned: boolean;
  /** Inside a link. Its text stays in the line of body text around it, but a line of only link text is left out. */
  inLink: boolean;
  /** The nearest element around the node that is not inline. One entry of body text never spans two of them. */
  block: Element;
  /** Whether text directly inside the node is shown. */
  textShown: boolean;
}

interface DialogDraft {
  dialog: OutlineDialog;
  /** The element that started the dialog. */
  element: Element;
  /** The texts inside the dialog, outside its buttons, in page order. */
  parts: string[];
}

/** One entry of body text as the walk collects it. */
interface TextDraft {
  block: Element;
  parts: { text: string; inLink: boolean }[];
}

/** White space collapsed, and card and ID numbers hidden (6.11). Every page string in the outline goes through this. */
function clean(text: string): string {
  return redactNumbers(text.replace(/\s+/g, ' ').trim());
}

/**
 * The identifier written so that a CSS selector reads it as it is, as CSS.escape() does
 * (CSSOM "serialize an identifier"). jsdom has no CSS.escape(), so the Watcher has its own.
 */
export function cssEscape(identifier: string): string {
  let result = '';
  for (let index = 0; index < identifier.length; index++) {
    const char = identifier.charAt(index);
    const code = identifier.charCodeAt(index);
    const isDigit = code >= 0x30 && code <= 0x39;
    if (code === 0) result += '\uFFFD';
    else if ((code >= 0x01 && code <= 0x1f) || code === 0x7f || (index === 0 && isDigit) || (index === 1 && isDigit && identifier.charCodeAt(0) === 0x2d)) {
      result += `\\${code.toString(16)} `;
    } else if (index === 0 && identifier.length === 1 && code === 0x2d) result += `\\${char}`;
    else if (code >= 0x80 || code === 0x2d || code === 0x5f || isDigit || /[A-Za-z]/.test(char)) result += char;
    else result += `\\${char}`;
  }
  return result;
}

/** Gives elements their selectors, and checks the selectors that the outline keeps. */
interface SelectorMaker {
  /**
   * The element's selector, or null when it cannot have one: `#id` when the id is unique, or
   * else a path of child steps, each a tag name with `:nth-of-type()` when it has siblings of the
   * same type, from the nearest element around it with a unique id or from the root
   * (design.md "Page_Key and Page_Outline"). A selector that redactNumbers() would change is
   * never used, so selectors hold no card or ID numbers and still match after redaction.
   */
  of(element: Element, checkNow: boolean): string | null;
  /**
   * The selector after a check that querySelectorAll() finds only its element, or null when
   * nothing matches only that element. An `#id`, and any selector made with checkNow, has had
   * this check already. A path matches its element by the way it is made, so it is checked
   * only when the outline keeps it, because some browsers are slow to read many new selectors.
   * A path from an id that fails the check, as in a document that reads ids in any letter case,
   * gives way to the path from the root.
   */
  confirm(selector: string): string | null;
}

function selectorMaker(doc: Document): SelectorMaker {
  const idCounts = new Map<string, number>();
  for (const element of doc.querySelectorAll('[id]')) idCounts.set(element.id, (idCounts.get(element.id) ?? 0) + 1);
  const idSelectors = new Map<Element, string | null>();
  const steps = new Map<Element, string>();

  const matchesOnly = (selector: string, element: Element): boolean => {
    if (redactNumbers(selector) !== selector) return false;
    try {
      const found = doc.querySelectorAll(selector);
      return found.length === 1 && found[0] === element;
    } catch {
      return false;                              // not a selector that this browser reads
    }
  };

  const idSelector = (element: Element): string | null => {
    let selector = idSelectors.get(element);
    if (selector === undefined) {
      const candidate = `#${cssEscape(element.id)}`;
      selector = element.id !== '' && idCounts.get(element.id) === 1 && matchesOnly(candidate, element) ? candidate : null;
      idSelectors.set(element, selector);
    }
    return selector;
  };

  const step = (element: Element): string => {
    let known = steps.get(element);
    if (known === undefined) {
      let count = 0;
      let position = 0;
      for (const sibling of element.parentElement?.children ?? []) {
        if (sibling.localName !== element.localName || sibling.namespaceURI !== element.namespaceURI) continue;
        count++;
        if (sibling === element) position = count;
      }
      known = cssEscape(element.localName) + (count > 1 ? `:nth-of-type(${position})` : '');
      steps.set(element, known);
    }
    return known;
  };

  const path = (element: Element, fromIds: boolean): string => {
    const parts: string[] = [];
    for (let node: Element | null = element; node !== null && node !== doc.documentElement; node = node.parentElement) {
      const anchor = fromIds && node !== element ? idSelector(node) : null;
      if (anchor !== null) return [anchor, ...parts].join(' > ');
      parts.unshift(step(node));
    }
    return [':root', ...parts].join(' > ');
  };

  /** The element that each unchecked path was made for, or null when two elements got the same path. */
  const unchecked = new Map<string, Element | null>();
  const results = new Map<string, string | null>();

  /** The checked selector of a path's element: the path itself, or else the path from the root. */
  const checkPath = (selector: string, element: Element): string | null => {
    if (matchesOnly(selector, element)) return selector;
    const fromRoot = path(element, false);
    return fromRoot !== selector && matchesOnly(fromRoot, element) ? fromRoot : null;
  };

  return {
    of(element, checkNow) {
      const own = idSelector(element);
      if (own !== null) return own;
      const selector = path(element, true);
      if (redactNumbers(selector) !== selector) return checkNow ? checkPath(selector, element) : null;
      if (checkNow) return checkPath(selector, element);
      unchecked.set(selector, unchecked.has(selector) ? null : element);
      return selector;
    },
    confirm(selector) {
      if (!unchecked.has(selector)) return selector;   // checked when it was made
      let result = results.get(selector);
      if (result === undefined) {
        const element = unchecked.get(selector) ?? null;
        result = element === null ? null : checkPath(selector, element);
        results.set(selector, result);
      }
      return result;
    },
  };
}

/** Whether the element is a form field that the outline describes: not a hidden input or an input button. */
function isField(element: Element): element is FieldElement {
  if (element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && element.type !== 'hidden' && !BUTTON_INPUT_TYPES.has(element.type);
}

/** Whether the element is a button: a button element, an input button, a summary, or an element with the button role. */
function isButton(element: Element): boolean {
  if (element instanceof HTMLInputElement) return BUTTON_INPUT_TYPES.has(element.type);
  return element.localName === 'button' || element.localName === 'summary' || element.matches('[role~="button" i]');
}

/** The heading level of the element, or 0 when it is not a heading. */
function headingLevel(element: Element): number {
  const match = /^h([1-6])$/.exec(element.localName);
  if (match) return Number(match[1]);
  if (!element.matches('[role~="heading" i]')) return 0;
  const level = Number.parseInt(element.getAttribute('aria-level') ?? '', 10);
  return Number.isInteger(level) && level > 0 ? level : 2;   // ARIA's default heading level
}

/**
 * The caption of an input button, which its value attribute holds. A button's caption is text
 * that the Page wrote, not something that the User entered, and fields never come here.
 */
function inputCaption(button: HTMLInputElement): string {
  if (button.type === 'image') return button.getAttribute('alt') ?? button.getAttribute('value') ?? DEFAULT_CAPTIONS.image ?? '';
  return button.getAttribute('value') ?? DEFAULT_CAPTIONS[button.type] ?? '';
}

/**
 * The shown text inside a button or link, or else, for an icon-only control, the text of its
 * images: each img's alt, and each svg's title or aria-label (task 23.5).
 */
function contentText(element: Element): string {
  const text = pageText(element, true);
  if (clean(text) !== '') return text;
  const alts = Array.from(element.querySelectorAll('img[alt]'), (image) => image.getAttribute('alt') ?? '').join(' ');
  if (clean(alts) !== '') return alts;
  return Array.from(element.querySelectorAll('svg'), (svg) => {
    const title = Array.from(svg.children).find((child) => child.localName === 'title');
    return title?.textContent ?? svg.getAttribute('aria-label') ?? '';
  }).join(' ');
}

/** Whether the text holds "search" or "magnifier" as a whole word, in any case, with camelCase split into words. */
function saysSearch(text: string): boolean {
  return /\b(search|magnifier)\b/i.test(text.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '));
}

/**
 * Whether an icon-only button or link is a search control (task 23.6): its aria-controls, id,
 * class, name, or a data-* attribute, or an svg inside it by its title, aria-label, icon or data-icon attribute, or use href,
 * says "search" or "magnifier".
 */
function isSearchIcon(control: Element): boolean {
  // Only buttons and links come here, never fields, and only their own attributes are read.
  const own = control
    .getAttributeNames()
    .filter((name) => ['aria-controls', 'id', 'class', 'name'].includes(name) || name.startsWith('data-'))
    .map((name) => control.getAttribute(name) ?? '');
  const icons = Array.from(control.querySelectorAll('svg'), (svg) => [
    Array.from(svg.children).find((child) => child.localName === 'title')?.textContent ?? '',
    svg.getAttribute('aria-label') ?? '',
    svg.getAttribute('icon') ?? '',                // BBC: <svg icon="search" aria-hidden="true"> (task 23.7)
    svg.getAttribute('data-icon') ?? '',
    ...Array.from(svg.querySelectorAll('use'), (use) => use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? ''),
  ]).flat();
  return [...own, ...icons].some(saysSearch);
}

/**
 * The label of a button or link, from its aria-labelledby, aria-label, caption, shown text, and
 * title, in that order. A button or link with no shown text and no aria label that isSearchIcon()
 * finds is labelled "Search" (task 23.6).
 */
function controlLabel(control: Element): string {
  const named = [
    () => elementsNamedBy(control, 'aria-labelledby').map((named) => pageText(named, false)).join(' '),
    () => control.getAttribute('aria-label') ?? '',
  ];
  const sources = [
    () => (control instanceof HTMLInputElement ? inputCaption(control) : contentText(control)),
    () => control.getAttribute('title') ?? '',
  ];
  for (const source of named) {
    const label = clean(source());
    if (label !== '') return label;
  }
  // An icon whose own alt or title names something else, such as "Basket", keeps that name.
  const iconOnly = !(control instanceof HTMLInputElement) && clean(pageText(control, true)) === '';
  const iconText = iconOnly ? clean(contentText(control)) : '';
  if (iconOnly && (iconText === '' || saysSearch(iconText)) && isSearchIcon(control)) return 'Search';
  for (const source of sources) {
    const label = clean(source());
    if (label !== '') return label;
  }
  return '';
}

/** The form that a control belongs to: its form owner, or for other elements the form around it. Null for none. */
function formOf(control: Element): HTMLFormElement | null {
  if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement) {
    return control.form;
  }
  if (control instanceof HTMLButtonElement) return control.form;
  return control.closest('form');
}

/** Buttons that the widget check looks at. */
const WIDGET_BUTTON_SELECTOR = 'button, input[type="button"], input[type="submit"], [role~="button" i], summary';

/** Page parts that a sticky bar may be, which are never chat or help widgets. */
const NOT_WIDGET_SELECTOR = 'header, nav, [role~="banner" i], [role~="navigation" i]';

/** Whether the element keeps its place on screen as the Page scrolls. */
function isPinned(element: Element): boolean {
  const { position } = getComputedStyle(element);
  return position === 'fixed' || position === 'sticky';
}

/** Whether the element is a dialog element opened with showModal(), which blocks the rest of the Page. */
function isModalDialog(element: Element): boolean {
  if (element.localName !== 'dialog') return false;
  try {
    return element.matches(':modal');
  } catch {
    return false;                                // a browser that does not know :modal
  }
}

/** The element's own label, from aria-labelledby, aria-label, and title. */
function boxLabel(element: Element): string {
  const named = elementsNamedBy(element, 'aria-labelledby').map((node) => pageText(node, false)).join(' ');
  return clean([named, element.getAttribute('aria-label') ?? '', element.getAttribute('title') ?? ''].join(' '));
}

/**
 * The chat and help widgets on the Page (task 21.5): for each button, the nearest fixed or sticky
 * element around it, or the button itself, when that button's label or the element's own label
 * says a WIDGET_WORDS word. A widget is never a modal dialog element, the root or body, or inside
 * a header or nav, and it holds no form field and no top heading, so a pinned page layout never counts.
 */
function widgetBoxes(doc: Document): Set<Element> {
  const boxes = new Set<Element>();
  const checked = new Map<Element, boolean>();
  const qualifies = (box: Element): boolean => {
    let ok = checked.get(box);
    if (ok === undefined) {
      ok =
        box !== doc.documentElement && box !== doc.body && !isModalDialog(box) && box.closest(NOT_WIDGET_SELECTOR) === null &&
        box.querySelector('input:not([type="hidden"]), select, textarea, h1') === null;
      checked.set(box, ok);
    }
    return ok;
  };
  for (const button of doc.querySelectorAll(WIDGET_BUTTON_SELECTOR)) {
    let box: Element | null = button;
    while (box !== null && box !== doc.body && !isPinned(box)) box = box.parentElement;
    if (box === null || box === doc.body || boxes.has(box) || !qualifies(box)) continue;
    if (matchesWordList(controlLabel(button), WIDGET_WORDS) || matchesWordList(boxLabel(box), WIDGET_WORDS)) boxes.add(box);
  }
  return boxes;
}

/**
 * Whether a dialog is a chat or help widget: it started on a widget box, or it is a dialog that
 * is not modal, sits in a fixed or sticky element or is one, and has a button or label that says
 * a WIDGET_WORDS word. A dialog whose own text names cookies and that has a consent button is a
 * cookie banner instead.
 */
function isWidget(element: Element, dialog: OutlineDialog, widgets: ReadonlySet<Element>): boolean {
  const consent = matchesWordList(dialog.text, COOKIE_WORDS) && dialog.buttons.some((control) => matchesWordList(control.label, CONSENT_BUTTON_WORDS));
  if (consent) return false;
  if (widgets.has(element)) return true;
  if (isModalDialog(element)) return false;
  let pinned = false;
  for (let node: Element | null = element; node !== null && !pinned; node = node.parentElement) pinned = isPinned(node);
  return pinned && (matchesWordList(boxLabel(element), WIDGET_WORDS) || dialog.buttons.some((control) => matchesWordList(control.label, WIDGET_WORDS)));
}

/**
 * Whether the element is `position: fixed` and boxState() says the User can't see it. A fixed
 * element with no size whose contents are not clipped still shows what spills out of it, so it
 * does not count. Other elements are left to the walk's own visibility test, because text
 * further down a Page is still Page text and `aria-hidden` is often put on text that shows.
 */
function isHiddenFixedBox(element: Element): boolean {
  const style = getComputedStyle(element);
  if (style.position !== 'fixed' || boxState(element) !== 'hidden') return false;
  const { width, height } = element.getBoundingClientRect();
  const spills = (width === 0 || height === 0) && style.overflow === 'visible';
  return !spills;
}

/** Whether the element, or an element around it, is in the set. */
function isInside(element: Element, elements: ReadonlySet<Element>): boolean {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    if (elements.has(node)) return true;
  }
  return false;
}

export interface OutlineOptions {
  /** The most characters of outline JSON: OUTLINE_MAX_CHARS, or OUTLINE_MAX_CHARS_CLOUD when Gemini is chosen. */
  maxChars?: number;
  /**
   * The most characters of body text, as JSON, that the outline keeps: the start of the Page's text
   * in page order, with the last entry cut between words. Unset for most tasks, where body text
   * only has to fit under maxChars. An "Is this safe?" check sets it to SAFETY_TEXT_MAX_CHARS and
   * maxChars to OUTLINE_MAX_CHARS_CLOUD, so an open email's text is included (task 27.4).
   */
  textMaxChars?: number;
}

/** The header and navigation parts of a Page, whose buttons and links the outline lists first. */
const HEADER_SELECTOR = 'header, nav, [role~="banner" i], [role~="navigation" i]';

/** The items in the set first, then the rest, each group keeping its order. */
function headerFirst<T extends OutlineControl>(items: readonly T[], first: WeakSet<OutlineControl>): T[] {
  return [...items.filter((item) => first.has(item)), ...items.filter((item) => !first.has(item))];
}

/**
 * The Page_Outline of the document as it is now (Data Models "PageOutline"). Call it only for
 * a help-request after Share_Consent or for a scam-check (Requirement 2 criterion 2, 4.1).
 *
 * One walk in page order skips the Ghost_UI host, scripts, styles, templates, and every element
 * that is hidden, and takes no text from inside a textarea, a select, or an element that the User
 * can edit. The domain is the document's host name, and links keep only their text and host
 * name. Each field is described by its selector, label, type, required state (the required
 * attribute or aria-required="true"), isFilled(), classifyField() kind, and whether it has a
 * Form_Error: it has aria-invalid="true", or it sits inside, or its aria-describedby or
 * aria-errormessage names, a Form_Error that the Page shows. Fields and buttons go to their form,
 * with the fields outside any form as the form whose selector is null. Buttons in a dialog go to
 * the dialog too, and the other buttons go to `buttons`. A dialog is an open dialog element, an
 * element with the dialog or alertdialog role, a cookie banner, or a chat or help widget
 * (widgetBoxes()), and a dialog inside another joins the outer one. It takes the shown text
 * inside it, apart from its buttons. It is marked `cookie` only when that text matches
 * COOKIE_WORDS and it has a CONSENT_BUTTON_WORDS button, and `widget` when isWidget() says so.
 * A dialog counts only when boxState() says the User can see it (task 24.2): it is rendered with a
 * size, at least partly in the viewport, not `visibility: hidden`, not fully transparent, not
 * `aria-hidden`, not `inert`, and it has text or a button label. Each one is marked `visible`. A hidden
 * one leaves out its whole subtree, and a box with only a dialog role that sits in the flow of the Page
 * is ordinary content. Headings and body
 * text inside dialogs stay in the dialog. Body text has one entry for each run of text between
 * elements that are not inline, leaving out the text of headings, buttons, field labels, and
 * lines of only link text.
 *
 * The outline's JSON lists what the User can act on first (task 23.5): the domain and title,
 * then dialogs, forms with their fields and buttons, Form_Errors, other buttons, and links, and
 * last headings and body text. Buttons outside forms and dialogs, and links, that sit in a
 * header or navigation part of the Page come before the rest, each group in page order, and are
 * marked `header` (task 23.6). The
 * outline is capped at maxChars by capOutline(): OUTLINE_MAX_CHARS for the on-device AI by
 * default, or OUTLINE_MAX_CHARS_CLOUD when Gemini is chosen.
 */
export function buildOutline(doc: Document, { maxChars = OUTLINE_MAX_CHARS, textMaxChars }: OutlineOptions = {}): PageOutline {
  const selectors = selectorMaker(doc);
  const errors = findFormErrors(doc)
    .map((error) => ({ ...error, text: clean(error.text) }))
    .filter((error) => error.text !== '' && error.elements.length > 0)
    .sort((a, b) => ((a.elements[0] as Element).compareDocumentPosition(b.elements[0] as Element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const errorElements = new Set(errors.flatMap((error) => error.elements));
  // A cookie banner's words are checked again without what fields hold, so typing cannot make one.
  // A banner needs an accept, reject, allow, or settings button too, so a chat box that names cookies is not one (task 21.5).
  const widgets = widgetBoxes(doc);
  const banners = new Set(
    [...cookieBanners(doc)].filter(
      (banner) =>
        !widgets.has(banner) &&
        matchesWordList(pageText(banner, false), COOKIE_WORDS) &&
        Array.from(banner.querySelectorAll(WIDGET_BUTTON_SELECTOR), controlLabel).some((label) => matchesWordList(label, CONSENT_BUTTON_WORDS)),
    ),
  );

  // The keys in the order that the JSON lists them, which outlineJson() in src/helper/prompt.ts keeps.
  const outline: PageOutline = {
    domain: clean(new URL(doc.URL).hostname),
    title: clean(doc.title),
    dialogs: [],
    forms: [],
    formErrors: [...new Set(errors.map((error) => error.text))],
    buttons: [],
    links: [],
    headings: [],
    text: [],
  };
  /** Buttons and links in a header or navigation part of the Page, which go first in their lists. */
  const inHeader = new WeakSet<OutlineControl>();
  const forms = new Map<HTMLFormElement | null, OutlineForm>();
  const dialogs: DialogDraft[] = [];
  let line = null as TextDraft | null;           // the entry of body text that the walk is in, written as a cast so endLine() can change it

  const formsByElement = new Map<HTMLFormElement | null, OutlineForm>();
  const formEntry = (form: HTMLFormElement | null): OutlineForm => {
    let entry = formsByElement.get(form);
    if (entry === undefined) {
      // A form with no selector that matches only it joins the fields outside any form.
      const selector = form === null ? null : selectors.of(form, true);
      const key = selector === null ? null : form;
      entry = forms.get(key) ?? { selector, fields: [], buttons: [] };
      forms.set(key, entry);
      formsByElement.set(form, entry);
    }
    return entry;
  };

  const endLine = (): void => {
    if (line !== null && line.parts.some((part) => !part.inLink)) {
      const text = clean(line.parts.map((part) => part.text).join(' '));
      if (text !== '') outline.text.push(text);
    }
    line = null;
  };

  const hasError = (field: FieldElement): boolean =>
    field.matches(INVALID_FIELD_SELECTOR) ||
    [field, ...elementsNamedBy(field, 'aria-describedby'), ...elementsNamedBy(field, 'aria-errormessage')].some((element) =>
      isInside(element, errorElements),
    );

  const addField = (field: FieldElement): void => {
    const selector = selectors.of(field, false);
    if (selector === null) return;
    const autocomplete = (field.getAttribute('autocomplete') ?? '').trim().toLowerCase();
    const described: OutlineField = {
      selector,
      label: fieldLabel(field),
      type: field.type,
      ...(autocomplete === '' ? {} : { autocomplete }),
      required: field.required || (field.getAttribute('aria-required') ?? '').trim().toLowerCase() === 'true',
      filled: isFilled(field),
      kind: classifyField(field),
      hasError: hasError(field),
      ...(isSearchBox(field) ? { search: true } : {}),
    };
    formEntry(field.form).fields.push(described);
  };

  const addButton = (button: Element, context: Context): void => {
    const selector = selectors.of(button, false);
    if (selector === null) return;
    const control: OutlineControl = { selector, label: controlLabel(button) };
    if (isSubmitButton(button)) control.submit = true;
    const form = formOf(button);
    if (context.dialog !== null) context.dialog.dialog.buttons.push(control);
    if (form !== null) formEntry(form).buttons.push(control);
    if (context.dialog === null && form === null) {
      if (button.closest(HEADER_SELECTOR) !== null) {
        control.header = true;
        inHeader.add(control);
      }
      outline.buttons.push(control);
    }
  };

  const addLink = (link: HTMLAnchorElement): void => {
    const selector = selectors.of(link, false);
    if (selector === null) return;
    const entry: OutlineLink = { selector, label: controlLabel(link), host: clean(link.hostname) };
    if (link.closest(HEADER_SELECTOR) !== null) {
      entry.header = true;
      inHeader.add(entry);
    }
    outline.links.push(entry);
  };

  const startDialog = (element: Element): DialogDraft | null => {
    const selector = selectors.of(element, true);
    if (selector === null) return null;
    const draft: DialogDraft = { dialog: { selector, text: '', cookie: false, buttons: [] }, element, parts: [] };
    dialogs.push(draft);
    return draft;
  };

  const root = doc.documentElement;
  const stack: { node: Node; context: Context }[] = [
    { node: root, context: { dialog: null, inButton: false, owned: false, inLink: false, block: root, textShown: true } },
  ];
  while (stack.length > 0) {
    const { node, context } = stack.pop() as (typeof stack)[number];

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue ?? '';
      if (!context.textShown || text.trim() === '') continue;
      if (context.dialog !== null) {
        if (!context.inButton) context.dialog.parts.push(text);
      } else if (!context.owned) {
        if (line?.block !== context.block) {
          endLine();
          line = { block: context.block, parts: [] };
        }
        line.parts.push({ text, inLink: context.inLink });
      }
      continue;
    }
    if (!(node instanceof Element) || isGhostHost(node) || SKIPPED_ELEMENTS.has(node.localName)) continue;

    const element = node;
    const inline = INLINE_ELEMENTS.has(element.localName);
    if (!inline) endLine();
    const shown = element.checkVisibility({ visibilityProperty: true });
    let textShown = shown;
    if (!shown) {
      const style = getComputedStyle(element);
      if (style.display === 'none') continue;    // nothing inside it shows
      // An element with display: contents has no box of its own, but the text inside it shows.
      textShown = style.display === 'contents' && context.textShown && style.visibility === 'visible';
    }

    if (isField(element)) {
      if (shown) addField(element);
      continue;                                  // the options of a select and the text of a textarea stay out
    }
    if (element instanceof HTMLInputElement) {
      if (shown && isButton(element)) addButton(element, context);
      continue;
    }
    if (isEditableField(element)) continue;      // what the User wrote in an editable element stays out

    let dialog = context.dialog;
    let isDialog = shown && (banners.has(element) || widgets.has(element) || element.matches(DIALOG_SELECTOR));
    // A fixed box that the User can't see (off-screen, transparent, aria-hidden, inert, or with no size
    // and clipped contents) keeps its text and buttons out of the outline, as a hidden dialog does (task 24.2).
    if (!isDialog && shown && isHiddenFixedBox(element)) continue;
    if (isDialog) {
      // A box that the User can't see (off-screen, transparent, aria-hidden, inert, or with no size) leaves
      // out its text and buttons too. A box with a dialog role that sits in the flow of the Page is
      // ordinary Page content, not a box in front of it (task 24.2).
      const state = boxState(element);
      if (state === 'hidden') continue;
      isDialog = state === 'visible';
    }
    if (isDialog && dialog === null) dialog = startDialog(element);

    const button = shown && isButton(element);
    if (button) addButton(element, { ...context, dialog });
    const link = shown && !button && element instanceof HTMLAnchorElement && element.hasAttribute('href');
    if (link) addLink(element);
    const level = shown && dialog === null ? headingLevel(element) : 0;
    if (level > 0) {
      const text = clean(pageText(element, true));
      if (text !== '') outline.headings.push({ level, text });
    }
    const control = element instanceof HTMLLabelElement ? element.control : null;
    const labelsField = control !== null && isField(control) && control.checkVisibility({ visibilityProperty: true });

    const childContext: Context = {
      dialog,
      inButton: context.inButton || button,
      owned: context.owned || button || level > 0 || labelsField,
      inLink: context.inLink || link,
      block: inline ? context.block : element,
      textShown,
    };
    let children = Array.from(element.childNodes);
    // A closed details element shows only its first summary.
    if (element instanceof HTMLDetailsElement && !element.open) {
      const summary = children.find((child) => child instanceof Element && child.localName === 'summary');
      children = summary === undefined ? [] : [summary];
    }
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push({ node: children[index] as Node, context: childContext });
    }
  }
  endLine();
  if (textMaxChars !== undefined) outline.text = textExcerpt(outline.text, textMaxChars);

  outline.forms = [...forms.values()];
  outline.dialogs = dialogs.flatMap(({ dialog, element, parts }) => {
    dialog.text = clean(parts.join(' '));
    // A box with no text and no button label has nothing for the User to read, so it is left out (task 24.2).
    if (dialog.text === '' && !dialog.buttons.some((control) => control.label !== '')) return [];
    const widget = isWidget(element, dialog, widgets);
    dialog.cookie =
      !widget && matchesWordList(dialog.text, COOKIE_WORDS) && dialog.buttons.some((control) => matchesWordList(control.label, CONSENT_BUTTON_WORDS));
    if (widget) dialog.widget = true;
    dialog.visible = true;                       // only boxes that the User can see get this far
    return [dialog];
  });
  outline.buttons = headerFirst(outline.buttons, inHeader);
  outline.links = headerFirst(outline.links, inHeader);
  capOutline(outline, maxChars);

  // Checks the selectors that the outline keeps, drops an item whose selector fails, and caps
  // the outline again, because a path from the root that replaces a failed one can be longer.
  const keepChecked = <T extends OutlineControl>(items: T[]): T[] =>
    items.flatMap((item) => {
      const selector = selectors.confirm(item.selector);
      return selector === null ? [] : [{ ...item, selector }];
    });
  for (const form of outline.forms) {
    form.fields = keepChecked(form.fields);
    form.buttons = keepChecked(form.buttons);
  }
  for (const dialog of outline.dialogs) dialog.buttons = keepChecked(dialog.buttons);
  outline.buttons = keepChecked(outline.buttons);
  outline.links = keepChecked(outline.links);
  capOutline(outline, maxChars);
  return outline;
}
