// Hesitation detection (design.md "Watcher", Requirement 1 criterion 1). A Hesitation is
// Hesitation_Time without Meaningful_Input while a Form_Or_Dialog is open on a Visible_Page,
// and here also on screen, with no scrolling (task 20.1). This file finds open
// Form_Or_Dialogs and times the pause. The service worker says whether
// the Page is a Visible_Page, and the caller turns each Hesitation into a Struggle_Signal
// (task 4.6). Like the rest of the Watcher, it never reads what the User types or enters.
import { COOKIE_WORDS } from '../shared/constants.ts';
import { isGhostHost } from '../shared/ghost-host.ts';
import { matchesWordList } from '../shared/words.ts';
import { isEditableField, type WatchedEvent } from './events.ts';
import { isRealForm, isSearchBox } from './real-form.ts';

/** Open dialog elements, and elements with an ARIA dialog role, such as a script's pop-up window. */
export const DIALOG_SELECTOR = 'dialog[open], [role~="dialog"], [role~="alertdialog"]';

/** Elements that may be editable fields. isEditableField() picks the ones the User can type in. */
const FIELD_SELECTOR = 'input, textarea, [contenteditable]';

/** Buttons, one of which a cookie banner holds. */
const BUTTON_SELECTOR = 'button, input[type="button"], input[type="submit"], input[type="reset"], [role~="button"]';

/** Elements whose text the browser never shows. */
const UNSHOWN_TEXT = new Set(['script', 'style', 'noscript']);

export interface HesitationOptions {
  /** The Hesitation_Time in ms, from the `hesitationMs` setting. */
  hesitationMs: number;
  /** Called with the time of each Hesitation, from Date.now(). */
  onHesitation: (time: number) => void;
}

export interface HesitationDetector {
  /** The onEvent handler for watchEvents(). Each Meaningful_Input, scroll, or wheel starts the pause again. */
  readonly onEvent: (event: WatchedEvent) => void;
  /**
   * Sets whether the Page is a Visible_Page, from the service worker's latest answer. It starts
   * as false, so no pause counts until the service worker says the Page is a Visible_Page, and
   * the same answer again changes nothing.
   */
  setVisible(visible: boolean): void;
  /** Sets a new Hesitation_Time, and times the pause again from now (13.4). */
  setHesitationMs(ms: number): void;
  /** Stops watching the Page and drops the timer and any waiting check. No Hesitation follows. */
  stop(): void;
}

/**
 * Whether the User can see the element, which must not be the Ghost_UI host. An element with
 * `visibility: hidden` has a place on the Page but shows nothing, so it does not count either.
 */
function isShown(element: Element): boolean {
  return !isGhostHost(element) && element.checkVisibility({ visibilityProperty: true });
}

/** Whether the element keeps its place on screen as the Page scrolls, as cookie banners do. */
function isPinned(element: Element): boolean {
  const { position } = getComputedStyle(element);
  return position === 'fixed' || position === 'sticky';
}

/**
 * Whether the browser does layout for this document. Its root element then has a size. jsdom
 * does no layout, so every size there is zero, and the size, viewport, and in-flow checks of a
 * box are left out.
 */
function hasLayout(doc: Document): boolean {
  const { width, height } = doc.documentElement.getBoundingClientRect();
  return width > 0 || height > 0;
}

/**
 * Whether the browser draws the box (task 24.2): it is not the Ghost_UI host, it is not
 * `display: none`, `visibility: hidden`, or fully transparent (itself or an element around it),
 * it and its ancestors are not `aria-hidden="true"` or `inert`, and it has a size.
 */
export function isRenderedBox(element: Element): boolean {
  if (isGhostHost(element)) return false;
  if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  if (element.closest('[aria-hidden="true" i], [inert]') !== null) return false;
  if (!hasLayout(element.ownerDocument)) return true;
  const { width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0;
}

/**
 * Whether the element is a dialog by its ARIA role only, and sits in the normal flow of the
 * Page: nothing around it is fixed, sticky, or absolute. Such a box, like the "latest news"
 * panel on lemonde.fr, is part of the Page and not in front of it (task 24.2). A dialog
 * element is never in the flow in this sense, because the browser draws it as a box in front.
 */
function isInFlowRoleDialog(element: Element): boolean {
  if (element.localName === 'dialog' || !hasLayout(element.ownerDocument)) return false;
  if (!element.matches('[role~="dialog" i], [role~="alertdialog" i]')) return false;
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    const { position } = getComputedStyle(node);
    if (position === 'fixed' || position === 'sticky' || position === 'absolute') return false;
  }
  return true;
}

/** Whether the box is rendered and in front of the Page: isRenderedBox(), and not an in-flow role dialog. */
export function isBoxShown(element: Element): boolean {
  return isRenderedBox(element) && !isInFlowRoleDialog(element);
}

/**
 * What the User sees of a dialog, banner, or widget (task 24.2): `visible` when it is rendered,
 * in front of the Page, and at least partly inside the viewport; `inline` when it is an
 * in-flow box with a dialog role, whose text is ordinary Page text; and `hidden` otherwise,
 * so that its text and buttons stay out of the outline.
 */
export function boxState(element: Element): 'visible' | 'inline' | 'hidden' {
  if (!isRenderedBox(element)) return 'hidden';
  if (isInFlowRoleDialog(element)) return 'inline';
  return !hasLayout(element.ownerDocument) || isInViewport(element) ? 'visible' : 'hidden';
}

/**
 * The text that the element shows, with a space between the texts of its parts, so that words
 * in neighbouring elements, such as "Privacy" and "settings" in two spans, stay apart.
 */
function shownText(element: Element): string {
  const parts: string[] = [];
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!UNSHOWN_TEXT.has(node.parentElement?.localName ?? '')) parts.push(node.textContent ?? '');
  }
  return parts.join(' ');
}

/**
 * The cookie banners that the Page shows, in the order found: each fixed or sticky element
 * whose text matches COOKIE_WORDS and that holds a button. Only an element around a button can
 * be a banner, so this looks at the elements around each button, each of them once, and not at
 * every element. It finds the next banner only when asked, so a caller that needs one stops early.
 */
export function* cookieBanners(doc: Document): Generator<Element, void, undefined> {
  const seen = new Set<Element>();
  for (const button of doc.querySelectorAll(BUTTON_SELECTOR)) {
    for (let element = button.parentElement; element !== null && !seen.has(element); element = element.parentElement) {
      seen.add(element);
      if (isPinned(element) && matchesWordList(shownText(element), COOKIE_WORDS) && isBoxShown(element)) yield element;
    }
  }
}

/**
 * Whether any part of the element is inside the viewport, from getBoundingClientRect() against
 * innerWidth and innerHeight. An element that only touches an edge counts.
 */
export function isInViewport(element: Element): boolean {
  const { top, left, bottom, right } = element.getBoundingClientRect();
  const view = element.ownerDocument.defaultView;
  if (!view) return false;
  return bottom >= 0 && right >= 0 && top <= view.innerHeight && left <= view.innerWidth;
}

/** The form that a box belongs to: its form owner, or for an editable element the form around it. Null for none. */
function formOf(box: Element): HTMLFormElement | null {
  return box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement ? box.form : box.closest('form');
}

/** The forms that pass the real-form rule, each with its visible editable boxes. Null stands for the boxes outside any form. */
function realForms(doc: Document): Map<HTMLFormElement | null, Element[]> {
  const forms = new Map<HTMLFormElement | null, Element[]>();
  for (const box of doc.querySelectorAll(FIELD_SELECTOR)) {
    if (!isEditableField(box) || !isShown(box)) continue;
    const key = formOf(box);
    const boxes = forms.get(key) ?? [];
    boxes.push(box);
    forms.set(key, boxes);
  }
  for (const [key, boxes] of forms) {
    const described = boxes.map((box) => ({ type: box instanceof HTMLInputElement ? box.type : 'text', search: isSearchBox(box) }));
    if (!isRealForm(described)) forms.delete(key);
  }
  return forms;
}

/**
 * Whether the Page has a Form_Or_Dialog that passes `where` (design.md "Watcher"): an open dialog,
 * an element with the dialog or alertdialog role, a cookie banner, or a real form (isRealForm()).
 * A real form passes when the form element or one of its boxes does, and the boxes outside any
 * form count together as one form.
 */
function hasFormOrDialog(doc: Document, where: (element: Element) => boolean): boolean {
  if (Array.from(doc.querySelectorAll(DIALOG_SELECTOR)).some((dialog) => isBoxShown(dialog) && where(dialog))) return true;
  for (const [form, boxes] of realForms(doc)) {
    if ((form !== null && where(form)) || boxes.some(where)) return true;
  }
  for (const banner of cookieBanners(doc)) if (where(banner)) return true;
  return false;
}

/**
 * Whether a Form_Or_Dialog is open on the Page: the User can see an open dialog, an element with
 * the dialog or alertdialog role, a cookie banner, or a real form, which holds a password box or
 * at least two editable boxes that are not search boxes (isRealForm()).
 */
export function isFormOrDialogOpen(doc: Document): boolean {
  return hasFormOrDialog(doc, () => true);
}

/** Whether an open Form_Or_Dialog, or one of a real form's boxes, is at least partly inside the viewport. */
export function isFormOrDialogOnScreen(doc: Document): boolean {
  return hasFormOrDialog(doc, isInViewport);
}

/**
 * Starts watching this Page for Hesitation, and calls onHesitation each time hesitationMs pass
 * without Meaningful_Input while a Form_Or_Dialog is open and at least partly on screen on a
 * Visible_Page (isFormOrDialogOnScreen()).
 *
 * The pause counts from the later of the start of that state and the last Meaningful_Input,
 * scroll, or wheel event, so it starts again at each of these, when a Form_Or_Dialog comes on
 * screen while none was, and when the Page becomes a Visible_Page again. After a Hesitation, the
 * next one needs a new Meaningful_Input, scroll, or wheel, or a new start of the state. The Page
 * is checked again at most once per animation frame, after a DOM change or a scroll or wheel.
 */
export function detectHesitation({ hesitationMs: startMs, onHesitation }: HesitationOptions): HesitationDetector {
  let hesitationMs = startMs;
  let open = isFormOrDialogOnScreen(document);   // a Form_Or_Dialog is open on screen, as of the latest check
  let visible = false;                           // the Page is a Visible_Page
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;                 // the animation frame that the next check waits for

  /** Times the pause from now while a Form_Or_Dialog is open on a Visible_Page, and stops it otherwise. */
  function restart(): void {
    clearTimeout(timer);
    timer = open && visible ? setTimeout(timeUp, hesitationMs) : undefined;
  }

  /** Drops the check that waits for the next animation frame, if there is one. */
  function dropFrame(): void {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }

  /** Checks the Page now, and starts or stops the pause when the first Form_Or_Dialog opens or the last one closes. */
  function check(): void {
    dropFrame();
    const nowOpen = isFormOrDialogOnScreen(document);
    if (nowOpen === open) return;
    open = nowOpen;
    restart();
  }

  function timeUp(): void {
    timer = undefined;
    // A Form_Or_Dialog can close with no DOM change for the MutationObserver to see, as when a
    // style sheet rule or a media query hides it, so check the Page once more before recording.
    check();
    if (open && visible) onHesitation(Date.now());
  }

  /** Checks the Page at the next animation frame, unless a check already waits for it. */
  function checkSoon(): void {
    frame ??= requestAnimationFrame(check);
  }

  const observer = new MutationObserver(checkSoon);
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  return {
    onEvent: ({ type, meaningful }) => {
      if (type === 'scroll' || type === 'wheel') {
        restart();
        checkSoon();                             // scrolling can bring a form on screen or take it off
      } else if (meaningful) {
        restart();
      }
    },
    setVisible(nowVisible) {
      if (nowVisible === visible) return;
      visible = nowVisible;
      restart();
    },
    setHesitationMs(ms) {
      if (ms === hesitationMs) return;
      hesitationMs = ms;
      restart();
    },
    stop() {
      observer.disconnect();
      dropFrame();
      open = false;                              // nothing checks the Page from now on, so restart() never starts a timer again
      restart();
    },
  };
}
