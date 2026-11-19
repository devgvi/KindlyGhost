// @vitest-environment jsdom
// Checks Abandoned_Form detection (design.md "Watcher"): a form starts at its first trusted
// input or change event and resets when it is sent, its idle time since its last
// Meaningful_Input grows only while the Page is a Visible_Page, and it records one signal at
// abandonMs, then none until its next Meaningful_Input. Criterion: 1.4.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABANDON_MS, ABANDON_RANGE_MS } from '../../src/shared/constants.ts';
import { detectAbandonedForms, type AbandonedFormDetector } from '../../src/watcher/abandoned-form.ts';
import { watchEvents, type EventWatcher } from '../../src/watcher/events.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

const PAGE = `
  <h1>Apply for a parking permit</h1>
  <form id="permit">
    <label for="plate">Number plate</label><input id="plate">
    <label><input type="checkbox" id="agree"> I have read the rules</label>
    <p id="hint">It takes about 5 minutes.</p>
    <button id="next" type="button"><span id="next-text">Next</span></button>
  </form>
  <button id="save" type="button" form="permit">Save for later</button>
  <form id="search" role="search">
    <input id="query" type="search" aria-label="Search"><button id="find" type="button">Search</button>
  </form>
  <label for="postcode">Postcode</label><input id="postcode">
  <button id="menu" type="button">Menu</button>`;

/** Each event that the tests send, made the way the User's input makes it. */
const MAKE = {
  keydown: () => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true }),
  pointerdown: () => new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 }),
  click: () => new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }),
  input: () => new InputEvent('input', { bubbles: true, composed: true }),
  change: () => new Event('change', { bubbles: true }),
  submit: () => new Event('submit', { bubbles: true, cancelable: true }),
};

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element;
}

function formById(id: string): HTMLFormElement {
  const element = byId(id);
  if (!(element instanceof HTMLFormElement)) throw new Error(`#${id} is not a form.`);
  return element;
}

/**
 * The User's own input aimed at #id, which Chrome marks as trusted. In jsdom, as in Chrome, a
 * click on a checkbox ticks it and fires input and change events too. A submit event with no
 * click is a form sent by the Enter key.
 */
function user(type: keyof typeof MAKE, id: string): void {
  dispatchTrusted(byId(id), MAKE[type]());
}

/** The same event dispatched by a Page script, which Chrome marks as untrusted. */
function script(type: keyof typeof MAKE, id: string): void {
  byId(id).dispatchEvent(MAKE[type]());
}

/** Lets the time pass, running the timers due in it. */
function wait(ms: number): void {
  vi.advanceTimersByTime(ms);
}

/** The Page sends its forms itself, as many Pages do, so jsdom, which cannot load a new document, never tries to. */
const sendItself = (event: Event): void => event.preventDefault();

let abandons: number[];                          // the time of each Abandoned_Form the detector reports
let detector: AbandonedFormDetector;
let watcher: EventWatcher;

/** Starts the detector, fed by the Watcher's event capture as task 4.6 will. */
function start(abandonMs = ABANDON_MS): AbandonedFormDetector {
  detector = detectAbandonedForms({ abandonMs, onAbandonedForm: (time) => abandons.push(time) });
  watcher = watchEvents({ onEvent: detector.onEvent });
  return detector;
}

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  document.body.innerHTML = PAGE;
  document.addEventListener('submit', sendItself);
  abandons = [];
});

afterEach(() => {
  watcher.stop();
  detector.stop();
  document.removeEventListener('submit', sendItself);
  vi.useRealTimers();
});

describe('Abandoned_Form', () => {
  it.each([ABANDON_MS, ABANDON_RANGE_MS.min])(
    'records one Abandoned_Form %i ms after the last input in a form on a Visible_Page, and none 1 ms before (1.4)',
    (abandonMs) => {
      start(abandonMs).setVisible(true);
      user('input', 'plate');
      wait(abandonMs - 1);
      expect(abandons).toEqual([]);
      wait(1);
      expect(abandons).toEqual([T0 + abandonMs]);
      wait(10 * abandonMs);
      expect(abandons).toEqual([T0 + abandonMs]);
    },
  );

  it.each(['input', 'change'] as const)(
    'starts a form at its first trusted %s event, and not at key presses, clicks, or events that a Page script makes',
    (type) => {
      start().setVisible(true);
      user('keydown', 'plate');                  // a key that types nothing, such as Tab
      user('click', 'next');
      script('input', 'plate');
      script('change', 'agree');
      wait(10 * ABANDON_MS);
      expect(abandons).toEqual([]);
      user(type, 'plate');
      const started = Date.now();
      wait(ABANDON_MS);
      expect(abandons).toEqual([started + ABANDON_MS]);
    },
  );

  it("counts from the form's last Meaningful_Input, which other events and input in other forms do not move (1.4)", () => {
    start().setVisible(true);
    user('click', 'agree');                      // ticking the box starts the form
    wait(20_000);
    user('keydown', 'plate');
    wait(20_000);
    user('click', 'next-text');                  // the form's last Meaningful_Input, at T0 + 40 s
    wait(10_000);
    user('pointerdown', 'next');                 // a press comes before the click that may count
    user('click', 'hint');                       // a click on text that is not part of a control
    script('input', 'plate');                    // input that a Page script makes
    user('click', 'find');                       // Meaningful_Input in another form
    wait(ABANDON_MS - 10_001);
    expect(abandons).toEqual([]);
    wait(1);
    expect(abandons).toEqual([T0 + 40_000 + ABANDON_MS]);
  });

  it('keeps each form apart, follows the form attribute, and counts everything outside any form as one form', () => {
    start().setVisible(true);
    user('input', 'plate');                      // #permit starts at T0
    wait(10_000);
    user('input', 'postcode');                   // the fields outside any form start at T0 + 10 s
    wait(10_000);
    user('click', 'save');                       // a button outside #permit that belongs to it, at T0 + 20 s
    wait(10_000);
    user('click', 'menu');                       // a button outside any form, at T0 + 30 s
    wait(ABANDON_MS - 10_000);
    expect(abandons).toEqual([T0 + 20_000 + ABANDON_MS]);
    wait(10_000);
    expect(abandons).toEqual([T0 + 20_000 + ABANDON_MS, T0 + 30_000 + ABANDON_MS]);
  });

  it('resets a form when it is sent, also by a Page script, so it records nothing until an input or change starts it again', () => {
    start().setVisible(true);
    user('input', 'plate');
    wait(ABANDON_MS - 1);
    user('submit', 'permit');
    user('click', 'next');                       // a click in the form starts nothing
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
    user('input', 'plate');                      // the form starts again
    wait(1_000);
    formById('permit').requestSubmit();          // Chrome marks the submit event that this fires as trusted
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
  });

  it('records at most one Abandoned_Form for a form until its next Meaningful_Input there (1.4)', () => {
    start().setVisible(true);
    user('input', 'plate');
    wait(ABANDON_MS);
    detector.setVisible(false);
    detector.setVisible(true);                   // a new stretch as a Visible_Page starts no new count
    user('click', 'menu');                       // nor does Meaningful_Input outside the form
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([T0 + ABANDON_MS]);
    user('click', 'next');                       // the form's next Meaningful_Input
    const clicked = Date.now();
    wait(ABANDON_MS);
    expect(abandons).toEqual([T0 + ABANDON_MS, clicked + ABANDON_MS]);
  });

  it('stops the idle time while the Page is hidden, and goes on from there when it is a Visible_Page again (1.4)', () => {
    start().setVisible(true);
    user('input', 'plate');
    wait(ABANDON_MS - 30_000);
    detector.setVisible(false);                  // the User switches to another tab
    wait(10 * ABANDON_MS);
    detector.setVisible(true);                   // and comes back, with 30 s of the Abandon_Time left
    wait(20_000);
    detector.setVisible(false);
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
    detector.setVisible(true);                   // 10 s left
    const shown = Date.now();
    wait(10_000 - 1);
    expect(abandons).toEqual([]);
    wait(1);
    expect(abandons).toEqual([shown + 10_000]);
  });

  it('counts no idle time until the service worker says the Page is a Visible_Page, and the same answer again changes nothing', () => {
    start();
    user('input', 'plate');
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
    detector.setVisible(true);
    const shown = Date.now();
    wait(30_000);
    detector.setVisible(true);
    wait(ABANDON_MS - 30_000);
    expect(abandons).toEqual([shown + ABANDON_MS]);
  });

  it.each([
    ['forward', 3_600_000],
    ['back', -3_600_000],
  ])('counts the same idle time when the clock is set %s, which moves no timer', (_way, change) => {
    start().setVisible(true);
    user('input', 'plate');
    wait(60_000);
    vi.setSystemTime(Date.now() + change);       // the computer sets its clock
    wait(10_000);
    detector.setVisible(false);                  // 70 s counted, whatever the clock says
    detector.setVisible(true);
    wait(ABANDON_MS - 70_001);
    expect(abandons).toEqual([]);
    wait(1);
    expect(abandons).toEqual([T0 + change + ABANDON_MS]);
  });

  it('records nothing for a form that has left the Page when its idle time runs out, and forgets it until its next input', () => {
    start().setVisible(true);
    user('input', 'plate');
    const permit = formById('permit');
    permit.remove();                             // the Page takes the form away, as a single-page site can
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
    document.body.prepend(permit);               // and later puts it back
    user('click', 'next');                       // a click starts nothing in a forgotten form
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
    user('input', 'plate');
    const typed = Date.now();
    wait(ABANDON_MS);
    expect(abandons).toEqual([typed + ABANDON_MS]);
  });

  it('records for the fields outside any form only while a field that the User entered something in is on the Page', () => {
    document.body.insertAdjacentHTML('beforeend', '<label for="town">Town</label><input id="town">');
    start().setVisible(true);
    user('input', 'postcode');
    user('input', 'town');
    const typed = Date.now();
    byId('postcode').remove();
    wait(ABANDON_MS);
    expect(abandons).toEqual([typed + ABANDON_MS]);   // #town is still on the Page
    user('input', 'town');
    byId('town').remove();                       // #menu is still there, but the User entered nothing in it
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([typed + ABANDON_MS]);
  });

  it('records nothing after stop()', () => {
    start().setVisible(true);
    user('input', 'plate');
    detector.stop();
    detector.setVisible(false);
    detector.setVisible(true);
    user('input', 'postcode');
    wait(10 * ABANDON_MS);
    expect(abandons).toEqual([]);
  });
});
