// The Watcher's event capture (design.md "Watcher"). Capture-phase listeners on window read
// only each event's type, isTrusted, and target, plus the mouse button of a pointerdown for
// Rage_Click, and take the time from Date.now(). They never read which key the User pressed
// or what a field holds, which an ESLint rule enforces in src/watcher/ (Requirement 1
// criterion 6), and they make no network request (6.7). The listeners are passive and never
// cancel or stop an event, so the Page works as if they were not there.
import { TYPING_WINDOW_MS } from '../shared/constants.ts';
import { isGhostHost } from '../shared/ghost-host.ts';

/** The events that the Watcher listens for. */
export const WATCHED_EVENT_TYPES = ['keydown', 'pointerdown', 'click', 'input', 'change', 'submit', 'invalid', 'scroll', 'wheel'] as const;

export type WatchedEventType = (typeof WATCHED_EVENT_TYPES)[number];

/** What the Watcher keeps of one trusted event outside the Ghost_UI. */
export interface WatchedEvent {
  type: WatchedEventType;
  target: Element;
  time: number;                                  // Date.now() when the event reached the Watcher
  meaningful: boolean;                           // the event is Meaningful_Input
  button?: number;                               // pointerdown only: the pressed button, 0 for the main one
}

export interface EventHandlers {
  /** Called for each trusted event outside the Ghost_UI, in the order the events happen. */
  onEvent?: (event: WatchedEvent) => void;
  /** Called when Active_Typing turns true, and again when it turns false. */
  onTyping?: (typing: boolean) => void;
}

export interface EventWatcher {
  /** Whether Active_Typing is true, as last reported to onTyping. */
  readonly typing: boolean;
  /** Removes the listeners and the typing timer, without reporting typing: false. */
  stop(): void;
}

/** ARIA roles of widgets that the User activates or fills in. */
const WIDGET_ROLES = [
  'button',
  'checkbox',
  'combobox',
  'link',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
];

/** Links, buttons, form fields, labels, summaries, editable elements, and widgets with an ARIA role. */
const CONTROL_SELECTOR = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  ':read-write',
  ...WIDGET_ROLES.map((role) => `[role~="${role}"]`),
].join(', ');

/**
 * The control that an element belongs to, such as the button around a clicked icon, or null
 * when the element is not part of a control.
 */
export function nearestControl(element: Element): Element | null {
  return element.closest(CONTROL_SELECTOR);
}

/**
 * True for an editable field: a text-like input (one that takes typed text, including dates
 * and numbers) or a textarea that is neither read-only nor disabled, or an element that the
 * User can edit through contenteditable. This is the set that CSS calls :read-write.
 */
export function isEditableField(element: Element): boolean {
  return element.matches(':read-write');
}

/**
 * The element that has keyboard focus when a key press reaches window aimed at the target.
 * A press in a field inside one of the Page's open shadow roots arrives aimed at the shadow
 * host, so this follows each open shadow root's activeElement down to the field.
 */
function focusedElement(target: Element): Element {
  let element = target;
  let inner = element.shadowRoot?.activeElement;
  while (inner) {
    element = inner;
    inner = element.shadowRoot?.activeElement;
  }
  return element;
}

/** Whether an event is Meaningful_Input (requirements.md glossary). */
function isMeaningfulInput(type: WatchedEventType, target: Element): boolean {
  switch (type) {
    case 'keydown':
      return isEditableField(focusedElement(target));
    case 'click':
      // Enter and Space on a button fire a click too, so this covers keyboard activation.
      return nearestControl(target) !== null;
    case 'input':
    case 'change':
      // Browsers fire these only at form fields and editable elements. An input event from a
      // field inside one of the Page's shadow roots arrives aimed at the shadow host, and counts.
      return true;
    default:
      // A pointerdown comes before the click that may count, and submit and invalid follow
      // input that has already counted. Scroll and wheel only restart Hesitation's pause.
      return false;
  }
}

/**
 * Starts watching the User's input on this Page. Each trusted event outside the Ghost_UI goes
 * to onEvent with its time and whether it is Meaningful_Input. Active_Typing is true from a
 * key press in an editable field until TYPING_WINDOW_MS after the latest one, and onTyping
 * hears each change (Requirement 3 criterion 4).
 */
export function watchEvents(handlers: EventHandlers): EventWatcher {
  const controller = new AbortController();
  let typing = false;
  let typingTimer: ReturnType<typeof setTimeout> | undefined;

  const endTyping = (): void => {
    typingTimer = undefined;
    typing = false;
    handlers.onTyping?.(false);
  };

  const handle = (type: WatchedEventType, event: Event): void => {
    const { isTrusted } = event;
    // Scrolling the Page itself fires scroll at the document, which stands for its root element here.
    const target = event.target instanceof Document ? event.target.documentElement : event.target;
    if (!isTrusted || !(target instanceof Element) || isGhostHost(target)) return;
    const time = Date.now();
    const meaningful = isMeaningfulInput(type, target);
    if (type === 'keydown' && meaningful) {
      clearTimeout(typingTimer);
      typingTimer = setTimeout(endTyping, TYPING_WINDOW_MS);
      if (!typing) {
        typing = true;
        handlers.onTyping?.(true);
      }
    }
    const watched: WatchedEvent = { type, target, time, meaningful };
    // Rage_Click counts only presses with the main mouse button (design.md "Watcher").
    if (type === 'pointerdown' && event instanceof MouseEvent) watched.button = event.button;
    handlers.onEvent?.(watched);
  };

  for (const type of WATCHED_EVENT_TYPES) {
    window.addEventListener(type, (event) => handle(type, event), {
      capture: true,
      passive: true,
      signal: controller.signal,
    });
  }

  return {
    get typing() {
      return typing;
    },
    stop() {
      controller.abort();
      clearTimeout(typingTimer);
      typingTimer = undefined;
    },
  };
}
