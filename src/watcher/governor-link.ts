// The Watcher's link to the Interruption_Governor host in the service worker (design.md
// "Architecture", "Messages between contexts", and "Error Handling"). It starts the Watcher and
// sends, in watch-event messages and in the order they happen, each Struggle_Signal, each change
// in Active_Typing, each visibilitychange, and the Ghost_UI's Speech_Bubble and offer reports.
// Each reply, and each offer-decision message, gives the Watcher the Visible_Page state and gives
// the Ghost_UI an allowed Unsolicited_Offer to show. After a denial that ends with time, the link
// asks again at its retryAt, because Chrome drops the service worker's timers when it stops the
// worker (1.9). When a reply is lost, it sends the tab's typing and Speech_Bubble state in a sync,
// so an offer that was saved but never shown leaves no Speech_Bubble flag that holds back offers
// in every tab (3.1, 3.9). It also serves the FingerprintStore that Repeated_Error uses. Like the
// rest of the Watcher, it never sends a key or a field value (1.6, 6.1).
import type { ContentToWorkerMessage, WatchEventMessage } from '../shared/messages.ts';
import { currentPageKey, startWatcher } from './index.ts';
import type { FingerprintStore } from './repeated-error.ts';

/** Sends a message to the service worker, and resolves to its reply or rejects when it is lost. */
export type SendMessage = (message: ContentToWorkerMessage) => Promise<unknown>;

/** What happened to an Unsolicited_Offer: the User accepted or dismissed it, or it closed another way. */
export type OfferOutcome = Extract<WatchEventMessage, { kind: 'offer' }>['outcome'];

/**
 * What the Ghost_UI (tasks 8.4 and 8.5) calls to report its Speech_Bubble to the
 * Interruption_Governor host, and to hear when it may show an Unsolicited_Offer.
 */
export interface SpeechBubbleLink {
  /** Whether a Speech_Bubble is shown on this Page, as reported. */
  readonly bubbleShown: boolean;
  /**
   * Reports that the Speech_Bubble opened or closed, whatever it holds. Call it on every open and
   * close (1.11, 3.9). While the bubble is open, the Watcher records no Struggle_Signals and every
   * other Unsolicited_Offer is denied. The same state again changes nothing.
   */
  setBubbleShown(shown: boolean): void;
  /**
   * Reports what happened to the shown Unsolicited_Offer. Report a Dismissal before the
   * Speech_Bubble close that follows it, so the service worker saves the Dismissal before the
   * close can let an offer through on that Page_Key in another tab (2.6).
   */
  reportOffer(outcome: OfferOutcome): void;
  /**
   * Sets the function that shows an allowed Unsolicited_Offer on this Page, or null for none. It
   * returns true when it shows the offer, and from then on the Speech_Bubble counts as shown, so
   * the Ghost_UI reports only the close. When it returns false, or no function is set, the offer
   * still counts against the Offer_Budget, and the link clears the Speech_Bubble flag that the
   * service worker saved with the allow. It is called only while no Speech_Bubble is shown.
   */
  setOfferHandler(show: (() => boolean) | null): void;
}

export interface GovernorLink extends SpeechBubbleLink {
  /**
   * Handles an offer-decision message (OfferDecisionMessage) from the service worker as it handles
   * a watch-event reply (1.9). It checks each field that it uses, and ignores any other message.
   */
  receive(message: unknown): void;
  /** Passes a new Hesitation_Time and Abandon_Time, in ms, to the Watcher (13.4). */
  setTimes(times: { hesitationMs: number; abandonMs: number }): void;
  /** Stops the Watcher, the listeners, and the retry timer. Nothing is sent after this. */
  stop(): void;
}

export interface LinkOptions {
  send: SendMessage;
  /** The Hesitation_Time in ms, from the `hesitationMs` setting. */
  hesitationMs: number;
  /** The Abandon_Time in ms, from the `abandonMs` setting. */
  abandonMs: number;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A watch-event without its type and Page_Key, which the link adds as it sends it. */
type WatchReport = DistributiveOmit<WatchEventMessage, 'type' | 'pageKey'>;

/** What the link uses of a reply: the Visible_Page state, whether an offer is allowed, and when to ask again. */
interface Answer {
  visible: boolean;
  allow: boolean;
  retryAt?: number;
}

/** setTimeout runs a longer delay at once, so a retry further off is asked about early and set again. */
const LONGEST_DELAY_MS = 2 ** 31 - 1;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The parts of a reply or an offer-decision message that the link uses, or null when they are malformed. */
function answerOf(decision: unknown, visible: unknown): Answer | null {
  if (!isObject(decision) || typeof decision.allow !== 'boolean' || typeof visible !== 'boolean') return null;
  const { retryAt } = decision;
  if (decision.allow || retryAt === undefined) return { visible, allow: decision.allow };
  return typeof retryAt === 'number' && Number.isFinite(retryAt) ? { visible, allow: false, retryAt } : null;
}

/**
 * The tab's FingerprintStore for Repeated_Error, which the service worker keeps in the tab's
 * TabRecord (src/background/error-prints.ts), so a reload resets none of it (1.3).
 */
export function messageFingerprintStore(send: SendMessage): FingerprintStore {
  return {
    async remember(pageKey, fingerprints) {
      const reply = await send({ type: 'remember-errors', pageKey, fingerprints: [...fingerprints] });
      const seen = isObject(reply) ? reply.seen : undefined;
      if (typeof seen !== 'number' || !Number.isInteger(seen) || seen < 0) throw new Error('The service worker did not answer.');
      return seen;
    },
    noteSubmit() {
      send({ type: 'note-submit', pageKey: currentPageKey() }).catch(() => undefined);
    },
    async takeSubmit() {
      const reply = await send({ type: 'take-submit' });
      return isObject(reply) && reply.formSent === true;
    },
  };
}

/**
 * Starts the Watcher on this Page and links it to the Interruption_Governor host. It sends a
 * sync at once, when a prerendered Page is shown, and when a Page comes back from the
 * back-forward cache, because the service worker ignores a tab's reports while the tab does not
 * show the document.
 */
export function linkWatcher({ send, hesitationMs, abandonMs }: LinkOptions): GovernorLink {
  let stopped = false;
  let bubbleShown = false;
  let showOffer: (() => boolean) | null = null;
  let sent = 0;                                  // the number of the latest watch-event sent
  let lastSync = 0;                              // the number of the latest sync sent
  let syncNext = false;                          // a sync's reply was lost, so the next report goes with a new one
  let retry: { at: number; timer: ReturnType<typeof setTimeout> } | undefined;
  const listeners = new AbortController();

  const watcher = startWatcher({
    hesitationMs,
    abandonMs,
    store: messageFingerprintStore(send),
    onSignal: (signal) => report({ kind: 'signal', signal }),
    onTyping: (typing) => report({ kind: 'typing', typing }),
  });

  function report(body: WatchReport): void {
    if (stopped) return;
    if (syncNext) {
      syncNext = false;
      if (body.kind !== 'sync') post({ kind: 'sync', typing: watcher.typing, bubbleShown });
    }
    post(body);
  }

  /** Sends the tab's typing and Speech_Bubble state, and asks for the Visible_Page state and a decision. */
  function sync(): void {
    report({ kind: 'sync', typing: watcher.typing, bubbleShown });
  }

  function post(body: WatchReport): void {
    const number = ++sent;
    if (body.kind === 'sync') lastSync = number;
    const pageKey = currentPageKey();
    send({ type: 'watch-event', pageKey, ...body }).then(
      (reply) => {
        const answer = isObject(reply) ? answerOf(reply.decision, reply.visible) : null;
        if (answer === null) lost(body, number);
        else handle(pageKey, answer);
      },
      () => lost(body, number),
    );
  }

  /**
   * After a lost reply, the service worker may hold an allow that the tab never saw, or may have
   * missed the report, so the link sends the tab's state again, in place of the report. A sync
   * sent after the lost report already does that. A sync whose own reply is lost goes again with
   * the next report, not at once, so a service worker that keeps failing gets no stream of syncs.
   */
  function lost(body: WatchReport, number: number): void {
    if (stopped) return;
    if (body.kind === 'sync') syncNext = true;
    else if (lastSync < number) sync();
  }

  function handle(pageKey: string, answer: Answer): void {
    if (stopped) return;
    watcher.setVisible(answer.visible);
    if (answer.allow) takeOffer(pageKey);
    else if (answer.retryAt !== undefined) askAgainAt(answer.retryAt);
  }

  function markBubble(shown: boolean): void {
    bubbleShown = shown;
    watcher.setBubbleShown(shown);
  }

  /**
   * Shows an allowed Unsolicited_Offer through the Ghost_UI. The service worker saved the offer
   * and the tab's Speech_Bubble flag before it replied (3.1, 3.9). A Speech_Bubble that is shown
   * already keeps that flag right. An offer for a Page_Key that the tab has left, or one that the
   * Ghost_UI does not show, still counts against the Offer_Budget, and a sync clears the flag.
   */
  function takeOffer(pageKey: string): void {
    if (bubbleShown) return;
    markBubble(true);
    if (offerShown(pageKey)) return;
    markBubble(false);
    sync();
  }

  /** Whether the Ghost_UI shows the offer. A Ghost_UI that throws shows none. */
  function offerShown(pageKey: string): boolean {
    try {
      return pageKey === currentPageKey() && showOffer !== null && showOffer();
    } catch {
      return false;
    }
  }

  /** Asks again with a sync at the time, unless a retry is already set for that time or earlier. */
  function askAgainAt(time: number): void {
    if (retry !== undefined && retry.at <= time) return;
    clearTimeout(retry?.timer);
    const delay = Math.min(Math.max(time - Date.now(), 0), LONGEST_DELAY_MS);
    const timer = setTimeout(() => {
      retry = undefined;
      sync();
    }, delay);
    retry = { at: time, timer };
  }

  // The service worker works out Visible_Page, but Chrome can call a window that other windows
  // cover hidden, so the link asks again at each visibilitychange (3.8).
  document.addEventListener('visibilitychange', () => report({ kind: 'visibility' }), { signal: listeners.signal });
  document.addEventListener('prerenderingchange', sync, { signal: listeners.signal });
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) sync();
    },
    { signal: listeners.signal },
  );
  sync();

  return {
    get bubbleShown() {
      return bubbleShown;
    },
    setBubbleShown(shown) {
      if (stopped || shown === bubbleShown) return;
      markBubble(shown);
      report({ kind: 'bubble', shown });
    },
    reportOffer(outcome) {
      report({ kind: 'offer', outcome });
    },
    setOfferHandler(show) {
      showOffer = show;
    },
    receive(message) {
      if (!isObject(message) || message.type !== 'offer-decision' || typeof message.pageKey !== 'string') return;
      const answer = answerOf(message.decision, message.visible);
      if (answer !== null) handle(message.pageKey, answer);
    },
    setTimes(times) {
      watcher.setTimes(times);
    },
    stop() {
      stopped = true;
      listeners.abort();
      clearTimeout(retry?.timer);
      retry = undefined;
      watcher.stop();
    },
  };
}
