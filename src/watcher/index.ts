// The Watcher (design.md "Watcher"). It joins the event capture to the four detectors, and
// records each Struggle_Signal with its type, the Page_Key, the time at which its condition was
// met, and SIGNAL_WEIGHTS[type] (Requirement 1 criterion 5). While the Ghost_UI shows a
// Speech_Bubble on this Page, it records none, also when a detector's timer falls due then
// (1.11). Like the rest of the Watcher, it never reads which key the User pressed or what a field
// holds, and it makes no network request (1.6, 6.7). governor-link.ts sends what it records to
// the service worker.
import { SIGNAL_WEIGHTS } from '../shared/constants.ts';
import { pageKeyOf } from '../shared/page-key.ts';
import type { SignalType, StruggleSignal } from '../shared/types.ts';
import { detectAbandonedForms } from './abandoned-form.ts';
import { watchEvents } from './events.ts';
import { detectHesitation } from './hesitation.ts';
import { detectRageClicks } from './rage-click.ts';
import { detectRepeatedErrors, type FingerprintStore } from './repeated-error.ts';

export interface WatcherOptions {
  /** The Hesitation_Time in ms, from the `hesitationMs` setting. */
  hesitationMs: number;
  /** The Abandon_Time in ms, from the `abandonMs` setting. */
  abandonMs: number;
  /** Where the tab keeps the Form_Error fingerprints that Repeated_Error compares, outside the Page. */
  store: FingerprintStore;
  /** Called with each Struggle_Signal that the Watcher records. */
  onSignal: (signal: StruggleSignal) => void;
  /** Called when Active_Typing turns true, and again when it turns false (3.4). */
  onTyping: (typing: boolean) => void;
}

export interface Watcher {
  /** Whether Active_Typing is true. */
  readonly typing: boolean;
  /**
   * Sets whether the Page is a Visible_Page, from the service worker's latest answer. Hesitation
   * and Abandoned_Form count time only on a Visible_Page, and the Watcher starts out treating the
   * Page as hidden.
   */
  setVisible(visible: boolean): void;
  /** Sets whether the Ghost_UI shows a Speech_Bubble on this Page. While it does, no Struggle_Signal is recorded (1.11). */
  setBubbleShown(shown: boolean): void;
  /** Sets a new Hesitation_Time and Abandon_Time, in ms, and times the detectors again (13.4). */
  setTimes(times: { hesitationMs: number; abandonMs: number }): void;
  /** Stops watching the Page. No signal or typing change follows. */
  stop(): void;
}

/** The Page_Key of the Page that the tab shows now. */
export function currentPageKey(): string {
  return pageKeyOf(new URL(location.href));
}

/**
 * Starts watching the User's input on this Page, and calls onSignal with each Struggle_Signal.
 *
 * A signal is dropped when a Speech_Bubble is shown at the moment it would be recorded, which
 * covers each detector's timer that falls due while the bubble is open. It is dropped too when
 * its condition was met while the latest Speech_Bubble was open, from the millisecond it opened
 * to the one it closed, as for a Repeated_Error found then whose answer from the
 * FingerprintStore comes after the bubble closes.
 */
export function startWatcher({ hesitationMs, abandonMs, store, onSignal, onTyping }: WatcherOptions): Watcher {
  let stopped = false;
  let bubbleShown = false;
  let openedAt = 0;                              // when the shown, or latest, Speech_Bubble opened
  let lastBubble = { from: 0, until: -1 };       // when the latest closed Speech_Bubble was open, both ends included

  /** The function that a detector calls with the time of each Struggle_Signal of this type. */
  const recorder =
    (type: SignalType) =>
    (time: number): void => {
      if (stopped || bubbleShown || (time >= lastBubble.from && time <= lastBubble.until)) return;
      onSignal({ type, pageKey: currentPageKey(), time, weight: SIGNAL_WEIGHTS[type] });
    };

  const hesitation = detectHesitation({ hesitationMs, onHesitation: recorder('hesitation') });
  const rageClicks = detectRageClicks(recorder('rage-click'));
  const repeatedErrors = detectRepeatedErrors({ store, onRepeatedError: recorder('repeated-error') });
  const abandonedForms = detectAbandonedForms({ abandonMs, onAbandonedForm: recorder('abandoned-form') });
  const events = watchEvents({
    onEvent: (event) => {
      hesitation.onEvent(event);
      rageClicks(event);
      repeatedErrors.onEvent(event);
      abandonedForms.onEvent(event);
    },
    onTyping,
  });

  return {
    get typing() {
      return events.typing;
    },
    setVisible(visible) {
      hesitation.setVisible(visible);
      abandonedForms.setVisible(visible);
    },
    setBubbleShown(shown) {
      if (shown === bubbleShown) return;
      bubbleShown = shown;
      if (shown) openedAt = Date.now();
      else lastBubble = { from: openedAt, until: Date.now() };
    },
    setTimes(times) {
      if (stopped) return;
      hesitation.setHesitationMs(times.hesitationMs);
      abandonedForms.setAbandonMs(times.abandonMs);
    },
    stop() {
      stopped = true;
      events.stop();
      hesitation.stop();
      repeatedErrors.stop();
      abandonedForms.stop();
    },
  };
}
