// @vitest-environment jsdom
// Checks Repeated_Error detection (design.md "Watcher"): the Form_Errors collected
// ERROR_SETTLE_MS after the User sends a form, and once after the next load when a form was
// sent before it, each fingerprinted from its text with numbers hidden or from the field's
// label, and one signal for each fingerprint that the tab has seen on the Page_Key, also across
// a reload. Only isFilled() reads what fields hold. Criteria: 1.3, 6.1, 6.7, 6.11.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_SETTLE_MS } from '../../src/shared/constants.ts';
import { pageKeyOf } from '../../src/shared/page-key.ts';
import { watchEvents, type EventWatcher } from '../../src/watcher/events.ts';
import { detectRepeatedErrors, type RepeatedErrorDetector } from '../../src/watcher/repeated-error.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { createMemoryFingerprintStore, type MemoryFingerprintStore } from '../support/fingerprint-store.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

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
 * The User's input, which Chrome marks as trusted. In jsdom, as in Chrome, a click on a submit
 * button runs the browser's checks, which fire an invalid event at each wrong field, and then
 * sends the form if it passes. A submit event with no click is a form sent by the Enter key.
 */
const user = {
  click: (id: string): boolean => dispatchTrusted(byId(id), new MouseEvent('click', { bubbles: true, cancelable: true, composed: true })),
  send: (id = 'form'): boolean => dispatchTrusted(byId(id), new Event('submit', { bubbles: true, cancelable: true })),
};

/** The Page sends its forms itself, as many Pages do, so jsdom, which cannot load a new document, never tries to. */
const sendItself = (event: Event): void => event.preventDefault();

let removeCheckVisibility: () => void;
let store: MemoryFingerprintStore;               // one tab, across the documents it loads
let repeats: number[];                           // the time of each Repeated_Error the detector reports
let detector: RepeatedErrorDetector | undefined;
let watcher: EventWatcher | undefined;

/** Ends the tab's current document, if any, so its listeners and timers go. */
function unload(): void {
  watcher?.stop();
  detector?.stop();
}

/**
 * Loads a new document with this body in the tab and starts watching it, fed by the Watcher's
 * event capture as task 4.6 will.
 */
function load(body: string): void {
  unload();
  document.body.innerHTML = body;
  const started = detectRepeatedErrors({ store, onRepeatedError: (time) => repeats.push(time) });
  detector = started;
  watcher = watchEvents({ onEvent: started.onEvent });
}

/** Lets the time pass, running the timers and promise callbacks due in it. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** The User sends the form, and the Page settles. */
async function sendAndSettle(): Promise<void> {
  user.send();
  await wait(ERROR_SETTLE_MS);
}

/** The fingerprints that the tab has seen on the current Page_Key. */
function seen(): string[] {
  return [...(store.prints.get(pageKeyOf(new URL(location.href))) ?? [])];
}

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  document.addEventListener('submit', sendItself);
  store = createMemoryFingerprintStore();
  repeats = [];
});

afterEach(() => {
  unload();
  detector = undefined;
  watcher = undefined;
  document.removeEventListener('submit', sendItself);
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Repeated_Error', () => {
  it('collects ERROR_SETTLE_MS after a form is sent, and records one signal when a Form_Error shows again (1.3)', async () => {
    load('<form id="form"><label for="plate">Number plate</label><input id="plate"><p class="error-message">Enter your number plate</p></form>');
    user.send();
    await wait(ERROR_SETTLE_MS - 1);
    expect(seen()).toEqual([]);
    await wait(1);
    expect(seen()).toEqual(['Enter your number plate']);
    expect(repeats).toEqual([]);                 // the first showing
    await wait(10_000);
    user.send();
    const sent = Date.now();
    await wait(ERROR_SETTLE_MS - 1);
    expect(repeats).toEqual([]);
    await wait(1);
    expect(repeats).toEqual([sent + ERROR_SETTLE_MS]);
  });

  it.each([
    [
      'text with the alert role, outside the form',
      '<div role="alert"><h2>There is a problem</h2><a href="#dob">Enter your date of birth</a></div><form id="form"><input id="dob"></form>',
      'There is a problem Enter your date of birth',
    ],
    [
      'the aria-describedby text of a field with aria-invalid="true"',
      '<form id="form"><input aria-invalid="true" aria-describedby="dob-hint dob-mistake"></form><p id="dob-hint">For example, 31 3 1950</p><p id="dob-mistake">Enter a real date</p>',
      'For example, 31 3 1950 Enter a real date',
    ],
    [
      'the aria-errormessage text of a field with aria-invalid="true"',
      '<form id="form"><input aria-invalid="true" aria-errormessage="email-mistake"></form><span id="email-mistake">Enter an email address like name@example.com</span>',
      'Enter an email address like name@example.com',
    ],
    [
      'text in a form element whose class matches ERROR_CLASS_PATTERN',
      '<form id="form"><input><span class="field-validation-error">Enter your full name</span></form>',
      'Enter your full name',
    ],
    [
      'text in a form element whose id matches ERROR_CLASS_PATTERN',
      '<form id="form"><input><div id="postcodeInvalid">Enter a real postcode</div></form>',
      'Enter a real postcode',
    ],
  ])('fingerprints %s, and records a signal when it shows again', async (_kind, body, print) => {
    load(body);
    await sendAndSettle();
    expect(seen()).toEqual([print]);
    expect(repeats).toEqual([]);
    await sendAndSettle();
    expect(repeats).toHaveLength(1);
  });

  it.each([
    ['a hidden error message', '<form id="form"><input><p class="error" hidden>Enter your name</p></form>'],
    ['an error message with visibility: hidden', '<form id="form"><input><p class="error" style="visibility: hidden">Enter your name</p></form>'],
    ['an empty alert region that waits for messages', '<div role="alert"></div><form id="form"><input></form>'],
    ['text with an error class outside any form', '<p class="error-codes">Error codes are listed below.</p><form id="form"><input></form>'],
    [
      'the description of a field that is not marked invalid',
      '<form id="form"><input aria-invalid="false" aria-describedby="hint"></form><p id="hint">For example, 31 3 1950</p>',
    ],
  ])('collects no Form_Error from %s', async (_kind, body) => {
    load(body);
    await sendAndSettle();
    await sendAndSettle();
    expect(store.prints.size).toBe(0);
    expect(repeats).toEqual([]);
  });

  it('fingerprints a required field that an invalid event finds empty by its label, and a radio group by its name', async () => {
    load(`
      <form id="form">
        <label for="plate">Number plate</label><input id="plate" required>
        <input id="phone" aria-label="Phone number" required pattern="[0-9]+">
        <fieldset><legend>Permit type</legend>
          <label><input type="radio" id="resident" name="permit-type" required> Resident</label>
          <label><input type="radio" id="visitor" name="permit-type"> Visitor</label>
        </fieldset>
        <button id="apply">Apply</button>
      </form>`);
    (byId('phone') as HTMLInputElement).value = 'call me';   // filled but wrong, so it has no "fill this in" error
    user.click('apply');
    await wait(ERROR_SETTLE_MS);
    expect(seen()).toEqual(['Number plate', 'permit-type']);
    user.click('apply');
    await wait(ERROR_SETTLE_MS);
    expect(repeats).toHaveLength(2);
  });

  it('ignores invalid events that come with no try to send, as when a Page script calls checkValidity()', async () => {
    const page = '<form id="form"><label for="plate">Number plate</label><input id="plate" required></form>';
    const check = (): boolean => formById('form').checkValidity();   // Chrome marks the invalid events this fires as trusted
    load(page);
    check();
    await sendAndSettle();                       // the form is sent without the browser's checks, as with novalidate
    check();
    await sendAndSettle();
    user.send();
    load(page);
    await wait(500);
    check();                                     // the next document checks its fields once it has loaded
    await wait(ERROR_SETTLE_MS);
    expect(store.prints.size).toBe(0);
  });

  it('collects after a click on a submit button, once for a click and the sending it starts, and not after other clicks', async () => {
    load(`
      <form id="form">
        <label for="name">Full name</label><input id="name">
        <p class="error">Enter your full name</p>
        <button id="send"><span id="send-text">Continue</span></button>
        <input id="send-input" type="submit" value="Save">
        <button id="back" type="button">Back</button>
      </form>
      <button id="menu">Menu</button>`);
    const remember = vi.spyOn(store, 'remember');
    user.click('back');
    user.click('menu');                          // a button outside any form sends nothing
    await wait(ERROR_SETTLE_MS);
    expect(remember).not.toHaveBeenCalled();
    user.click('send-text');                     // the form passes the checks, so jsdom sends it too
    await wait(ERROR_SETTLE_MS);
    expect(remember).toHaveBeenCalledTimes(1);
    user.click('send');
    await wait(1_000);
    user.click('send-input');                    // two tries in a row make one collection, after the last
    await wait(ERROR_SETTLE_MS);
    expect(remember).toHaveBeenCalledTimes(2);
    expect(repeats).toHaveLength(1);
  });

  it('counts a Form_Error shown again after a reload, and collects after a load only when a form was sent before it (1.3)', async () => {
    const page = '<div role="alert">There is a problem. Enter your National Insurance number.</div><form id="form"><input></form>';
    load(page);
    await wait(ERROR_SETTLE_MS);
    expect(store.prints.size).toBe(0);           // nothing was sent before this load
    user.send();
    load(page);                                  // the server answers with the same page within ERROR_SETTLE_MS
    await wait(ERROR_SETTLE_MS - 1);
    expect(seen()).toEqual([]);
    await wait(1);
    expect(seen()).toEqual(['There is a problem. Enter your National Insurance number.']);
    expect(repeats).toEqual([]);
    user.send();
    load(page);
    const loaded = Date.now();
    await wait(ERROR_SETTLE_MS);
    expect(repeats).toEqual([loaded + ERROR_SETTLE_MS]);
    load(page);                                  // the User reloads the page without sending the form
    await wait(ERROR_SETTLE_MS);
    expect(repeats).toHaveLength(1);
  });

  it('waits for the next document to finish loading before it starts the wait', async () => {
    load('<form id="form"><input><p class="error">Enter your name</p></form>');
    user.send();
    const readyState = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    load('<form id="form"><input><p class="error">Enter your name</p></form>');
    await wait(5_000);
    readyState.mockReturnValue('interactive');
    document.dispatchEvent(new Event('readystatechange'));
    await wait(5_000);
    expect(store.prints.size).toBe(0);
    readyState.mockReturnValue('complete');
    document.dispatchEvent(new Event('readystatechange'));
    await wait(ERROR_SETTLE_MS - 1);
    expect(seen()).toEqual([]);
    await wait(1);
    expect(seen()).toEqual(['Enter your name']);
  });

  it('keeps the fingerprints of each Page_Key apart', async () => {
    load('<form id="form"><input><p class="error">Enter your name</p></form>');
    await sendAndSettle();
    history.pushState(null, '', '/step-2');      // the Page moves to another Page_Key without a new document
    await sendAndSettle();
    expect(repeats).toEqual([]);
    history.pushState(null, '', '/');
    await sendAndSettle();
    expect(repeats).toHaveLength(1);
  });

  it('hides card and ID numbers in fingerprints, so the same message about another card counts as shown again (6.11)', async () => {
    load('<div role="alert" id="alert">The card 4111 1111 1111 1111 was declined.</div><form id="form"><input></form>');
    await sendAndSettle();
    expect(seen()).toEqual(['The card [number not shown] was declined.']);
    byId('alert').textContent = 'The card 5555-5555-5555-4444 was declined.';
    await sendAndSettle();
    expect(repeats).toHaveLength(1);
  });

  it('counts an error element and the error elements inside it as one Form_Error, and leaves out what fields hold', async () => {
    load(`
      <form id="form">
        <div class="error-summary" role="alert"><span class="error-icon">!</span> Fix the problems below</div>
        <div class="form-group form-group--error">
          <label for="story">Tell us what happened</label>
          <p class="error-message">Enter fewer than 500 words</p>
          <textarea id="story" readonly>I paid the fine on Monday</textarea>
          <select><option>Parking</option></select>
          <div contenteditable>Words the User typed</div>
        </div>
      </form>`);
    await sendAndSettle();
    expect(seen().sort()).toEqual(['! Fix the problems below', 'Tell us what happened Enter fewer than 500 words']);
    await sendAndSettle();
    expect(repeats).toHaveLength(2);
  });

  it('records nothing after stop(), or when the store cannot answer', async () => {
    load('<form id="form"><input><p class="error">Enter your name</p></form>');
    await sendAndSettle();
    user.send();
    detector?.stop();
    await wait(ERROR_SETTLE_MS);
    expect(repeats).toEqual([]);
    load('<form id="form"><input><p class="error">Enter your name</p></form>');
    vi.spyOn(store, 'remember').mockRejectedValue(new Error('The service worker did not answer.'));
    await sendAndSettle();
    expect(repeats).toEqual([]);
  });
});

describe('privacy', () => {
  /**
   * Records which file in src/watcher/ reads each of these getters: the first src/watcher/ file
   * in the stack, as the frames above it belong to the spy. Reads that no Watcher code makes,
   * such as the test's own, don't count.
   */
  function watcherReaders(getters: [prototype: object, property: string][]): Set<string> {
    const readers = new Set<string>();
    for (const [prototype, property] of getters) {
      const read = Object.getOwnPropertyDescriptor(prototype, property)?.get;
      if (!read) throw new Error(`${property} is not a getter.`);
      vi.spyOn(prototype as Record<string, unknown>, property, 'get').mockImplementation(function (this: unknown) {
        const reader = /[\\/]src[\\/]watcher[\\/]([\w.-]+)/.exec(new Error().stack ?? '')?.[1];
        if (reader !== undefined) readers.add(reader);
        return read.call(this);
      });
    }
    return readers;
  }

  it('reads what fields hold only in isFilled(), keeps it out of every fingerprint, and makes no network request (6.1, 6.7)', async () => {
    load(`
      <form id="form">
        <div class="error"><label for="name">Full name</label><input id="name" required pattern="[A-Z ]+">
          <span>Use capital letters</span></div>
        <label for="notes">Notes</label><textarea id="notes" required></textarea>
        <label for="country">Country</label><select id="country" required><option value="">Choose</option><option>Wales</option></select>
        <label><input type="checkbox" id="agree" required> I agree</label>
        <input type="radio" id="yes" name="answer" required><input type="radio" id="no" name="answer">
        <label for="photo">Photo</label><input type="file" id="photo" required>
        <button id="send">Send</button>
      </form>`);
    (byId('name') as HTMLInputElement).value = 'Sam Smith';
    const readers = watcherReaders([
      [HTMLInputElement.prototype, 'value'],
      [HTMLInputElement.prototype, 'checked'],
      [HTMLInputElement.prototype, 'files'],
      [HTMLTextAreaElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'selectedIndex'],
    ]);
    const requests = [vi.spyOn(globalThis, 'fetch'), vi.spyOn(XMLHttpRequest.prototype, 'open')];
    user.click('send');
    await wait(ERROR_SETTLE_MS);
    user.click('send');
    await wait(ERROR_SETTLE_MS);
    expect(seen().sort()).toEqual(['Country', 'Full name Use capital letters', 'I agree', 'Notes', 'Photo', 'answer']);
    expect(repeats).toHaveLength(6);
    expect(readers).toEqual(new Set(['fields.ts']));
    for (const request of requests) expect(request).not.toHaveBeenCalled();
  });
});
