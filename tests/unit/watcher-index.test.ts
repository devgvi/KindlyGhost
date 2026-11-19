// @vitest-environment jsdom
// Checks the Watcher (src/watcher/index.ts): each Struggle_Signal carries its type, the Page_Key,
// the time at which its condition was met, and SIGNAL_WEIGHTS[type], and none is recorded while
// a Speech_Bubble is shown, also from the detectors' timers that fall due then.
// Criteria: 1.5, 1.11.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABANDON_RANGE_MS, ERROR_SETTLE_MS, HESITATION_RANGE_MS, SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import type { SignalType, StruggleSignal } from '../../src/shared/types.ts';
import { startWatcher, type Watcher } from '../../src/watcher/index.ts';
import type { FingerprintStore } from '../../src/watcher/repeated-error.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { createMemoryFingerprintStore } from '../support/fingerprint-store.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

/** The search form takes typing for Abandoned_Form, and the permit form shows a Form_Error. */
const PAGE = `
  <form id="search"><label for="query">Search</label><input id="query"></form>
  <form id="permit">
    <label for="plate">Number plate</label><input id="plate">
    <label for="postcode">Postcode</label><input id="postcode">
    <p class="error-message">Enter your number plate</p>
    <button id="next" type="button">Next</button>
  </form>`;

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element;
}

/** The User's own input, which Chrome marks as trusted. */
const user = {
  press: (id: string): boolean =>
    dispatchTrusted(byId(id), new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 })),
  type: (id: string): boolean => dispatchTrusted(byId(id), new InputEvent('input', { bubbles: true, composed: true })),
  send: (id = 'permit'): boolean => dispatchTrusted(byId(id), new Event('submit', { bubbles: true, cancelable: true })),
};

/** The Page sends its forms itself, so jsdom, which cannot load a new document, never tries to. */
const sendItself = (event: Event): void => event.preventDefault();

let removeCheckVisibility: () => void;
let pageKey: string;
let signals: StruggleSignal[];
let watcher: Watcher | undefined;

/** Starts the Watcher. Each time defaults to the longest that the Caregiver_Panel allows, so its timer stays out of the way. */
function start(times: { hesitationMs?: number; abandonMs?: number } = {}, store: FingerprintStore = createMemoryFingerprintStore()): Watcher {
  watcher = startWatcher({
    hesitationMs: times.hesitationMs ?? HESITATION_RANGE_MS.max,
    abandonMs: times.abandonMs ?? ABANDON_RANGE_MS.max,
    store,
    onSignal: (signal) => signals.push(signal),
    onTyping: () => undefined,
  });
  return watcher;
}

/** Lets the time pass, running the timers and promise callbacks due in it. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** The User presses the Next button three times, 100 ms apart, which makes a Rage_Click at the last press. */
async function rageClick(): Promise<number> {
  for (let press = 0; press < 3; press++) {
    if (press > 0) await wait(100);
    user.press('next');
  }
  return Date.now();
}

function signal(type: SignalType, time: number): StruggleSignal {
  return { type, pageKey, time, weight: SIGNAL_WEIGHTS[type] };
}

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  // The Page_Key keeps the origin and path, without the trailing slash, the query, or the fragment.
  history.replaceState(null, '', '/permits/apply/?step=2#plate');
  pageKey = `${location.origin}/permits/apply`;
  document.body.innerHTML = PAGE;
  document.addEventListener('submit', sendItself);
  signals = [];
});

afterEach(() => {
  watcher?.stop();
  watcher = undefined;
  document.removeEventListener('submit', sendItself);
  history.replaceState(null, '', '/');
  vi.useRealTimers();
});

describe('Struggle_Signals', () => {
  /** Each case plays the User's part on a Visible_Page and returns when the signal's condition was met. */
  it.each<[SignalType, { hesitationMs?: number; abandonMs?: number }, () => Promise<number>]>([
    ['rage-click', {}, rageClick],
    [
      'hesitation',
      { hesitationMs: HESITATION_RANGE_MS.min },
      async () => {
        await wait(HESITATION_RANGE_MS.min);
        return T0 + HESITATION_RANGE_MS.min;
      },
    ],
    [
      'repeated-error',
      {},
      async () => {
        user.send();                             // the Form_Error's first showing
        await wait(ERROR_SETTLE_MS + 5_000);
        user.send();
        const sent = Date.now();
        await wait(ERROR_SETTLE_MS);
        return sent + ERROR_SETTLE_MS;
      },
    ],
    [
      'abandoned-form',
      { abandonMs: ABANDON_RANGE_MS.min },
      async () => {
        user.type('query');
        await wait(ABANDON_RANGE_MS.min);
        return T0 + ABANDON_RANGE_MS.min;
      },
    ],
  ])('records a %s signal with its type, the Page_Key, the time its condition was met, and its weight (1.5)', async (type, times, play) => {
    start(times).setVisible(true);
    const time = await play();
    expect(signals).toEqual([signal(type, time)]);
  });
});

describe('while a Speech_Bubble is shown (1.11)', () => {
  it('records nothing, also from timers that fall due then, and records again once it closes', async () => {
    const shown = start({ hesitationMs: HESITATION_RANGE_MS.min, abandonMs: ABANDON_RANGE_MS.min });
    shown.setVisible(true);
    user.send();                                 // the Form_Error's first showing, which records nothing
    await wait(ERROR_SETTLE_MS);
    user.type('query');                          // starts the search form and the pause before a Hesitation
    shown.setBubbleShown(true);
    await rageClick();
    user.send();                                 // the Form_Error shows again while the bubble is open
    await wait(ABANDON_RANGE_MS.min + 1_000);    // the Repeated_Error, Hesitation, and Abandoned_Form timers fall due
    expect(signals).toEqual([]);
    shown.setBubbleShown(false);
    await wait(5_000);
    const pressed = await rageClick();
    expect(signals).toEqual([signal('rage-click', pressed)]);
  });

  it('drops a Repeated_Error that the bubble was open for, also when the answer from the store comes after it closes', async () => {
    const memory = createMemoryFingerprintStore();
    const held: (() => void)[] = [];
    /** A store whose answers wait until the test lets them go, as a slow service worker's would. */
    const slowStore: FingerprintStore = {
      ...memory,
      remember: (key, fingerprints) => new Promise((resolve) => held.push(() => resolve(memory.remember(key, fingerprints)))),
    };
    const answer = async (): Promise<void> => {
      for (const go of held.splice(0)) go();
      await wait(0);
    };
    const shown = start({}, slowStore);
    user.send();
    await wait(ERROR_SETTLE_MS);
    await answer();                              // the first showing
    shown.setBubbleShown(true);
    user.send();
    await wait(ERROR_SETTLE_MS);                 // shown again while the bubble is open
    await wait(1_000);
    shown.setBubbleShown(false);
    await answer();                              // the answer comes after the bubble closes
    await wait(1_000);
    user.send();
    await wait(ERROR_SETTLE_MS);                 // shown again before the next bubble opens
    await wait(1_000);
    shown.setBubbleShown(true);
    await answer();                              // the answer comes while the bubble is open
    await wait(1_000);
    shown.setBubbleShown(false);
    await wait(1_000);
    expect(signals).toEqual([]);
    user.send();
    const sent = Date.now();
    await wait(ERROR_SETTLE_MS);
    await answer();
    expect(signals).toEqual([signal('repeated-error', sent + ERROR_SETTLE_MS)]);
  });
});

it('records nothing after stop()', async () => {
  const stopped = start({ hesitationMs: HESITATION_RANGE_MS.min });
  stopped.setVisible(true);
  stopped.stop();
  await rageClick();
  await wait(HESITATION_RANGE_MS.min);
  expect(signals).toEqual([]);
});
