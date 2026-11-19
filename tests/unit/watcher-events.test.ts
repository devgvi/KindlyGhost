// @vitest-environment jsdom
// Checks the Watcher's event capture (design.md "Watcher"): trusted events only, nothing from
// the Ghost_UI, the Meaningful_Input rules, and the Active_Typing window.
// Criteria: 1.6, 3.4, 6.7.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TYPING_WINDOW_MS } from '../../src/shared/constants.ts';
import { setGhostHost } from '../../src/shared/ghost-host.ts';
import { watchEvents, type EventWatcher, type WatchedEvent, type WatchedEventType } from '../../src/watcher/events.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

const PAGE = `
  <form id="form">
    <label id="name-label" for="name">Full name</label>
    <input id="name">
    <input id="email" type="email" required>
    <input id="locked" readonly>
    <input id="agree" type="checkbox">
    <textarea id="notes"></textarea>
    <select id="country"><option>UK</option><option>US</option></select>
    <button id="send" type="button"><span id="send-text">Send</span></button>
  </form>
  <div id="editor" contenteditable><p id="editor-line">Dear Sam</p></div>
  <p id="text">Some words</p>
  <a id="link" href="#help">Help</a>
  <a id="anchor">Not a link</a>
  <div id="fake-button" role="button">Go</div>`;

/** One of each watched event, made the way the User's input makes it. */
const MAKE: Record<WatchedEventType, () => Event> = {
  keydown: () => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: 'a', code: 'KeyA' }),
  pointerdown: () => new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 }),
  click: () => new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }),
  input: () => new InputEvent('input', { bubbles: true, composed: true, data: 'a' }),
  change: () => new Event('change', { bubbles: true }),
  submit: () => new Event('submit', { bubbles: true, cancelable: true }),
  invalid: () => new Event('invalid', { cancelable: true }),
  scroll: () => new Event('scroll'),
  wheel: () => new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, deltaY: 100 }),
};

/** An event from the User, which Chrome marks as trusted. Returns false if a listener cancelled it. */
const user = (type: WatchedEventType, target: EventTarget): boolean => dispatchTrusted(target, MAKE[type]());

/** The same event dispatched by a Page script, which Chrome marks as untrusted. */
const script = (type: WatchedEventType, target: EventTarget): boolean => target.dispatchEvent(MAKE[type]());

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element;
}

function inShadow<E extends Element>(root: ShadowRoot, selector: string): E {
  const element = root.querySelector<E>(selector);
  if (!element) throw new Error(`The shadow root has no ${selector}.`);
  return element;
}

/** A sample of the User's input across the page's fields and controls. */
const SAMPLE: [WatchedEventType, string][] = [
  ['keydown', 'name'],
  ['pointerdown', 'text'],
  ['click', 'fake-button'],
  ['input', 'name'],
  ['change', 'country'],
  ['submit', 'form'],
  ['invalid', 'email'],
];

let events: WatchedEvent[];
let typingReports: boolean[];
let watcher: EventWatcher;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  document.body.innerHTML = PAGE;
  document.body.id = 'body';
  events = [];
  typingReports = [];
  watcher = watchEvents({
    onEvent: (event) => events.push(event),
    onTyping: (typing) => typingReports.push(typing),
  });
});

afterEach(() => {
  watcher.stop();
  setGhostHost(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('which events reach the Watcher', () => {
  it('passes on each watched event with its type, its target, and the time from Date.now() (1.6)', () => {
    for (const [type, id] of SAMPLE) {
      user(type, byId(id));
      vi.advanceTimersByTime(1_000);
    }
    expect(events.map(({ type, target, time }) => ({ type, target: target.id, time }))).toEqual(
      SAMPLE.map(([type, id], index) => ({ type, target: id, time: T0 + index * 1_000 })),
    );
  });

  it('passes on a scroll of the Page itself, which fires at the document, aimed at the root element', () => {
    user('scroll', document);
    expect(events).toMatchObject([{ type: 'scroll', target: document.documentElement, meaningful: false }]);
  });

  it('listens in the capture phase on window, so a Page that stops an event cannot hide it, and leaves the event as it was', () => {
    document.addEventListener('click', (event) => event.stopPropagation(), { capture: true, once: true });
    const notCancelled = user('click', byId('fake-button'));
    expect(events.map((event) => event.target)).toEqual([byId('fake-button')]);
    expect(notCancelled).toBe(true);
  });

  it('ignores untrusted events, such as those that a Page script dispatches', () => {
    for (const [type, id] of SAMPLE) script(type, byId(id));
    expect(events).toEqual([]);
    expect(typingReports).toEqual([]);
  });

  it('ignores events from the Ghost_UI, which reach window aimed at its host', () => {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = '<button>Close</button><textarea></textarea>';
    document.body.append(host);
    setGhostHost(host);
    const field = inShadow<HTMLTextAreaElement>(root, 'textarea');
    field.focus();
    user('keydown', field);
    user('input', field);
    user('pointerdown', inShadow(root, 'button'));
    user('click', inShadow(root, 'button'));
    user('click', host);
    user('click', byId('send'));
    expect(events.map((event) => event.target)).toEqual([byId('send')]);
    expect(typingReports).toEqual([]);
  });
});

describe('Meaningful_Input', () => {
  /** Whether the Watcher counted the User's event of this type aimed at the element. */
  function counted(type: WatchedEventType, target: Element): boolean | undefined {
    user(type, target);
    return events.find((event) => event.type === type && event.target === target)?.meaningful;
  }

  it.each(['name', 'email', 'notes', 'editor', 'editor-line'])('counts a key press in #%s, an editable field', (id) => {
    expect(counted('keydown', byId(id))).toBe(true);
  });

  it.each(['locked', 'agree', 'send', 'text', 'body'])('does not count a key press on #%s, which is not an editable field', (id) => {
    expect(counted('keydown', byId(id))).toBe(false);
  });

  it.each(['send', 'send-text', 'link', 'agree', 'name-label', 'country', 'fake-button', 'name', 'editor-line'])(
    'counts a click on #%s, which is part of a control',
    (id) => {
      expect(counted('click', byId(id))).toBe(true);
    },
  );

  it.each(['text', 'anchor', 'form', 'body'])('does not count a click on #%s, which is not part of a control', (id) => {
    expect(counted('click', byId(id))).toBe(false);
  });

  it.each([
    ['input', 'name', true],
    ['input', 'editor', true],
    ['change', 'country', true],
    ['change', 'agree', true],
    ['pointerdown', 'send', false],
    ['submit', 'form', false],
    ['invalid', 'email', false],
    ['scroll', 'notes', false],
    ['wheel', 'text', false],
  ] as const)('treats %s on #%s as Meaningful_Input: %s', (type, id, meaningful) => {
    expect(counted(type, byId(id))).toBe(meaningful);
  });
});

describe('Active_Typing', () => {
  it('reports typing: true at the first key press in an editable field, and typing: false TYPING_WINDOW_MS after the latest one (3.4)', () => {
    user('keydown', byId('name'));
    expect(typingReports).toEqual([true]);
    vi.advanceTimersByTime(3_000);
    user('keydown', byId('notes'));
    vi.advanceTimersByTime(TYPING_WINDOW_MS - 1);
    expect(typingReports).toEqual([true]);
    expect(watcher.typing).toBe(true);
    vi.advanceTimersByTime(1);
    expect(typingReports).toEqual([true, false]);
    expect(watcher.typing).toBe(false);
  });

  it('does not start or extend Active_Typing for other events, key presses outside editable fields, or untrusted key presses', () => {
    user('keydown', byId('send'));
    user('keydown', byId('body'));
    script('keydown', byId('name'));
    expect(typingReports).toEqual([]);
    user('keydown', byId('name'));
    vi.advanceTimersByTime(TYPING_WINDOW_MS - 1);
    user('keydown', byId('locked'));
    script('keydown', byId('name'));
    user('input', byId('name'));
    user('click', byId('send'));
    vi.advanceTimersByTime(1);
    expect(typingReports).toEqual([true, false]);
  });

  it('reports typing: true again at the next key press after Active_Typing ends', () => {
    user('keydown', byId('name'));
    vi.advanceTimersByTime(TYPING_WINDOW_MS);
    user('keydown', byId('editor'));
    expect(typingReports).toEqual([true, false, true]);
    expect(watcher.typing).toBe(true);
  });

  it('counts key presses in a field inside an open shadow root of the Page, which reach window aimed at the shadow host', () => {
    const host = document.createElement('postcode-field');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<input>';
    byId('form').append(host);
    const field = inShadow<HTMLInputElement>(root, 'input');
    field.focus();
    user('keydown', field);
    expect(events).toMatchObject([{ type: 'keydown', target: host, meaningful: true }]);
    expect(typingReports).toEqual([true]);
  });

  it('stops listening and drops the typing timer on stop(), with no further reports', () => {
    user('keydown', byId('name'));
    watcher.stop();
    vi.advanceTimersByTime(TYPING_WINDOW_MS);
    user('keydown', byId('name'));
    user('click', byId('send'));
    expect(events).toHaveLength(1);
    expect(typingReports).toEqual([true]);
  });
});

describe('privacy', () => {
  /** The User types in each field, ticks the box, picks a country, and sends the form. */
  function fillInForm(): void {
    for (const id of ['name', 'email', 'notes', 'editor']) {
      user('keydown', byId(id));
      user('input', byId(id));
    }
    user('pointerdown', byId('agree'));
    user('click', byId('agree'));
    user('change', byId('country'));
    user('invalid', byId('email'));
    user('submit', byId('form'));
  }

  /**
   * Records which of these getters code in src/watcher/ reads. Reads from elsewhere don't
   * count: jsdom's own selector engine reads `key` in a window listener of its own, to track
   * keyboard focus, and Chrome has no such listener.
   */
  function watcherReads(getters: [prototype: object, property: string][]): string[] {
    const reads: string[] = [];
    for (const [prototype, property] of getters) {
      const read = Object.getOwnPropertyDescriptor(prototype, property)?.get;
      if (!read) throw new Error(`${property} is not a getter.`);
      vi.spyOn(prototype as Record<string, unknown>, property, 'get').mockImplementation(function (this: unknown) {
        if (/[\\/]src[\\/]watcher[\\/]/.test(new Error().stack ?? '')) reads.push(property);
        return read.call(this);
      });
    }
    return reads;
  }

  it('never reads which key was pressed, what was typed, or what a field holds (1.6)', () => {
    const reads = watcherReads([
      [KeyboardEvent.prototype, 'key'],
      [KeyboardEvent.prototype, 'code'],
      [InputEvent.prototype, 'data'],
      [HTMLInputElement.prototype, 'value'],
      [HTMLInputElement.prototype, 'checked'],
      [HTMLTextAreaElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'selectedIndex'],
    ]);
    fillInForm();
    expect(events.filter((event) => event.meaningful).length).toBeGreaterThan(0);
    expect(reads).toEqual([]);
  });

  it('makes no network request while it watches (6.7)', () => {
    const requests = [vi.spyOn(globalThis, 'fetch'), vi.spyOn(XMLHttpRequest.prototype, 'open')];
    fillInForm();
    vi.advanceTimersByTime(TYPING_WINDOW_MS);
    expect(typingReports).toEqual([true, false]);
    for (const request of requests) expect(request).not.toHaveBeenCalled();
  });
});
