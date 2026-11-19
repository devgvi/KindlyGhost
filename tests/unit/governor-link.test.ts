// @vitest-environment jsdom
// Checks the Watcher's link to the Interruption_Governor host (src/watcher/governor-link.ts)
// against a scripted service worker: the watch-event messages and their order, the Visible_Page
// state and the offers that replies and offer-decision messages carry, the retry at retryAt, the
// sync after a lost reply, the Ghost_UI's Speech_Bubble reports, and the FingerprintStore messages.
// Criteria: 1.3, 1.5, 1.9, 1.11, 2.6, 3.1, 3.4, 3.8, 3.9, 6.1, 6.7.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ABANDON_RANGE_MS,
  DISMISS_COOLDOWN_MS,
  ERROR_SETTLE_MS,
  HESITATION_RANGE_MS,
  SIGNAL_WEIGHTS,
  TYPING_WINDOW_MS,
} from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage, WatchEventReply } from '../../src/shared/messages.ts';
import type { Decision } from '../../src/shared/types.ts';
import { linkWatcher, messageFingerprintStore, type GovernorLink, type SendMessage } from '../../src/watcher/governor-link.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);
const HESITATION_MS = HESITATION_RANGE_MS.min;
const DENY: Decision = { allow: false, reason: 'confidence' };
const ALLOW: Decision = { allow: true };

const PAGE = `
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
  key: (id: string): boolean =>
    dispatchTrusted(byId(id), new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: 'a', code: 'KeyA' })),
  type: (id: string): boolean => dispatchTrusted(byId(id), new InputEvent('input', { bubbles: true, composed: true, data: 'a' })),
  press: (id: string): boolean =>
    dispatchTrusted(byId(id), new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button: 0 })),
  send: (id = 'permit'): boolean => dispatchTrusted(byId(id), new Event('submit', { bubbles: true, cancelable: true })),
};

/** The Page sends its forms itself, so jsdom, which cannot load a new document, never tries to. */
const sendItself = (event: Event): void => event.preventDefault();

/** A watch-event reply that the scripted service worker gives: a reply, a lost one, or an empty one. */
type Scripted = WatchEventReply | 'lost' | 'empty';

let removeCheckVisibility: () => void;
let pageKey: string;
let messages: ContentToWorkerMessage[];
let replies: Scripted[];                         // the replies to the next watch-events, in order
let usualReply: WatchEventReply;                 // the reply to each watch-event after those
let link: GovernorLink | undefined;

/** The scripted service worker. It keeps a copy of each message, as Chrome sends a copy. */
const send: SendMessage = async (message) => {
  messages.push(structuredClone(message));
  if (message.type === 'take-submit') return { formSent: false };
  if (message.type === 'remember-errors') return { seen: 0 };
  if (message.type !== 'watch-event') return undefined;
  const reply = replies.shift() ?? usualReply;
  if (reply === 'lost') throw new Error('The message port closed before a response was received.');
  return reply === 'empty' ? undefined : reply;
};

function answer(decision: Decision, visible = true): WatchEventReply {
  return { decision, visible };
}

function start(): GovernorLink {
  link = linkWatcher({ send, hesitationMs: HESITATION_MS, abandonMs: ABANDON_RANGE_MS.max });
  return link;
}

/** The watch-event that the link sends for this report on the current Page_Key. */
function watch(body: Record<string, unknown>, key = pageKey): Record<string, unknown> {
  return { type: 'watch-event', pageKey: key, ...body };
}

function sync(typing = false, bubbleShown = false, key = pageKey): Record<string, unknown> {
  return watch({ kind: 'sync', typing, bubbleShown }, key);
}

function watchEvents(): ContentToWorkerMessage[] {
  return messages.filter((message) => message.type === 'watch-event');
}

/** Lets the time pass, running the timers and promise callbacks due in it. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

const settle = (): Promise<void> => wait(0);
const visibilityChange = (): boolean => document.dispatchEvent(new Event('visibilitychange'));

/** The User presses the Next button three times, 100 ms apart, which makes a Rage_Click at the last press. */
async function rageClick(): Promise<number> {
  for (let press = 0; press < 3; press++) {
    if (press > 0) await wait(100);
    user.press('next');
  }
  return Date.now();
}

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  history.replaceState(null, '', '/permits/apply');
  pageKey = `${location.origin}/permits/apply`;
  document.body.innerHTML = PAGE;
  document.addEventListener('submit', sendItself);
  messages = [];
  replies = [];
  usualReply = answer(DENY);
});

afterEach(() => {
  link?.stop();
  link = undefined;
  document.removeEventListener('submit', sendItself);
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('watch-event messages', () => {
  it('sends a sync at start-up, then each Struggle_Signal, typing change, and visibilitychange with the current Page_Key (1.5, 3.4)', async () => {
    start();
    await settle();
    user.key('plate');
    await wait(TYPING_WINDOW_MS);
    const pressed = await rageClick();
    history.pushState(null, '', '/permits/step-2');
    visibilityChange();
    await settle();
    expect(watchEvents()).toEqual([
      sync(),
      watch({ kind: 'typing', typing: true }),
      watch({ kind: 'typing', typing: false }),
      watch({ kind: 'signal', signal: { type: 'rage-click', pageKey, time: pressed, weight: SIGNAL_WEIGHTS['rage-click'] } }),
      watch({ kind: 'visibility' }, `${location.origin}/permits/step-2`),
    ]);
  });

  it('gives the Watcher the Visible_Page state from each reply, so Hesitation counts only on a Visible_Page (3.8)', async () => {
    usualReply = answer(DENY, false);
    start();
    await wait(2 * HESITATION_MS);
    replies.push(answer(DENY, true));
    visibilityChange();
    const shown = Date.now();
    await wait(HESITATION_MS);
    expect(watchEvents().slice(1)).toEqual([
      watch({ kind: 'visibility' }),
      watch({ kind: 'signal', signal: { type: 'hesitation', pageKey, time: shown + HESITATION_MS, weight: SIGNAL_WEIGHTS.hesitation } }),
    ]);
  });

  it('asks again with a sync at retryAt, at the soonest time that a denial gives (1.9)', async () => {
    usualReply = answer(DENY, false);            // a hidden Page, so no Hesitation joins the messages
    start();
    await settle();
    const later = T0 + DISMISS_COOLDOWN_MS;
    const sooner = T0 + DISMISS_COOLDOWN_MS / 2;
    replies.push(
      answer({ allow: false, reason: 'cooldown', retryAt: later }, false),
      answer({ allow: false, reason: 'budget', retryAt: sooner }, false),
    );
    visibilityChange();
    visibilityChange();
    await wait(sooner - T0 - 1);
    expect(watchEvents()).toHaveLength(3);
    await wait(1);
    expect(watchEvents()).toHaveLength(4);
    expect(watchEvents().at(-1)).toEqual(sync());
    await wait(later - sooner);
    expect(watchEvents()).toHaveLength(4);       // the sooner retry took the later one's place
  });

  it("sends the tab's typing and Speech_Bubble state in place of reports whose replies were lost, once for several (3.1, 3.9)", async () => {
    start();
    await settle();
    replies.push('lost', 'empty');
    user.key('plate');
    visibilityChange();
    await settle();
    expect(watchEvents().slice(1)).toEqual([watch({ kind: 'typing', typing: true }), watch({ kind: 'visibility' }), sync(true)]);
  });

  it('sends a sync whose reply was lost again with the next report, not at once', async () => {
    replies.push('lost');
    start();
    await wait(60_000);
    expect(watchEvents()).toEqual([sync()]);
    visibilityChange();
    await settle();
    expect(watchEvents()).toEqual([sync(), sync(), watch({ kind: 'visibility' })]);
  });

  it('sends a sync when a prerendered Page is shown and when a Page comes back from the back-forward cache', async () => {
    start();
    await settle();
    document.dispatchEvent(new Event('prerenderingchange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await settle();
    expect(watchEvents()).toEqual([sync(), sync(), sync()]);
  });

  it('sends nothing after stop()', async () => {
    const stopped = start();
    replies.push(answer({ allow: false, reason: 'cooldown', retryAt: T0 + 1_000 }));
    await settle();
    stopped.stop();
    user.key('plate');
    await rageClick();
    visibilityChange();
    stopped.setBubbleShown(true);
    await wait(DISMISS_COOLDOWN_MS);
    expect(watchEvents()).toEqual([sync()]);
  });

  it('sends no key or field value, and makes no network request (1.6, 6.1, 6.7)', async () => {
    const requests = [vi.spyOn(globalThis, 'fetch'), vi.spyOn(XMLHttpRequest.prototype, 'open')];
    start();
    (byId('plate') as HTMLInputElement).value = 'AB12 CDE';
    user.key('plate');
    user.type('plate');
    user.send();
    await wait(ERROR_SETTLE_MS);
    user.send();
    await wait(ERROR_SETTLE_MS);
    const sent = JSON.stringify(messages);
    expect(sent).toContain('remember-errors');
    expect(sent).not.toMatch(/AB12|KeyA|"key"|"data"|"value"/);
    for (const request of requests) expect(request).not.toHaveBeenCalled();
  });
});

describe('offers and the Ghost_UI', () => {
  it('shows an allowed offer through the Ghost_UI, records nothing while it is shown, and reports a Dismissal before the close (1.11, 2.6)', async () => {
    const ghost = start();
    const show = vi.fn(() => true);
    ghost.setOfferHandler(show);
    await settle();
    replies.push(answer(ALLOW));
    const pressed = await rageClick();
    await settle();
    expect(show).toHaveBeenCalledTimes(1);
    expect(ghost.bubbleShown).toBe(true);
    await wait(5_000);
    await rageClick();
    ghost.reportOffer('dismissed');
    ghost.setBubbleShown(false);
    await settle();
    expect(watchEvents().slice(1)).toEqual([
      watch({ kind: 'signal', signal: { type: 'rage-click', pageKey, time: pressed, weight: SIGNAL_WEIGHTS['rage-click'] } }),
      watch({ kind: 'offer', outcome: 'dismissed' }),
      watch({ kind: 'bubble', shown: false }),
    ]);
  });

  it.each<[string, (() => boolean) | null]>([
    ['no Ghost_UI', null],
    ['a Ghost_UI that cannot show it', () => false],
    [
      'a Ghost_UI that fails',
      () => {
        throw new Error('The overlay is not ready.');
      },
    ],
  ])('clears the Speech_Bubble flag with a sync when %s shows an allowed offer (3.9)', async (_, show) => {
    const ghost = start();
    ghost.setOfferHandler(show);
    await settle();
    replies.push(answer(ALLOW));
    visibilityChange();
    await settle();
    expect(watchEvents().slice(1)).toEqual([watch({ kind: 'visibility' }), sync()]);
    expect(ghost.bubbleShown).toBe(false);
  });

  it('handles an offer-decision like a reply, and shows no offer for a Page_Key that the tab has left (1.9)', async () => {
    const ghost = start();
    const show = vi.fn(() => true);
    ghost.setOfferHandler(show);
    await settle();
    ghost.receive({ type: 'offer-decision', pageKey, decision: ALLOW, visible: true });
    expect(show).toHaveBeenCalledTimes(1);
    ghost.setBubbleShown(false);
    history.pushState(null, '', '/permits/step-2');
    const newKey = `${location.origin}/permits/step-2`;
    ghost.receive({ type: 'offer-decision', pageKey, decision: ALLOW, visible: true });
    ghost.receive({ type: 'offer-decision', pageKey: newKey, decision: 'allow', visible: true });
    ghost.receive({ type: 'summon', source: 'toolbar' });
    ghost.receive({ type: 'offer-decision', pageKey: newKey, decision: { allow: false, reason: 'budget', retryAt: Date.now() + 1_000 }, visible: true });
    await wait(1_000);
    expect(show).toHaveBeenCalledTimes(1);
    expect(watchEvents().slice(1)).toEqual([watch({ kind: 'bubble', shown: false }), sync(false, false, newKey), sync(false, false, newKey)]);
  });
});

describe('the FingerprintStore over messages (1.3)', () => {
  it('asks the service worker to remember fingerprints, note a sent form, and take the note', async () => {
    const store = messageFingerprintStore(send);
    await expect(store.remember(pageKey, ['Enter your number plate'])).resolves.toBe(0);
    store.noteSubmit();
    await expect(store.takeSubmit()).resolves.toBe(false);
    expect(messages).toEqual([
      { type: 'remember-errors', pageKey, fingerprints: ['Enter your number plate'] },
      { type: 'note-submit', pageKey },
      { type: 'take-submit' },
    ]);
  });

  it('rejects remember() and answers takeSubmit() with false when the service worker does not answer', async () => {
    const store = messageFingerprintStore(async () => undefined);
    await expect(store.remember(pageKey, ['Enter your number plate'])).rejects.toThrow();
    await expect(store.takeSubmit()).resolves.toBe(false);
  });
});
