// The natural voice (task 23.3, 24.1, 24.4, 24.6; 12.1, 12.2, 12.4, 12.5). With Gemini chosen, every
// text that the bubble reads aloud is read by Gemini's speech model, and the local voice from
// speaker.ts reads only for the Caregiver who turned on "use the computer's voice" (task 24.6),
// or when Gemini is not chosen. It is a Speaker, so the Speech_Bubble stops it the same way in every case: close,
// Esc, pagehide, a new text, the setting turned off, and the stop-speaking button.
//
// The sound plays in the offscreen document, not in the Page: Chrome lets a Page's AudioContext
// run only after a click on that Page, and the Summon shortcut is no click. This module only
// asks the service worker (the speak message) and waits for its reply, which comes when the
// sound has started, and for a speech-ended message after that. Each text is read once. The
// local voice starts only when the natural voice has failed, said it is not set up, or has not
// started within NATURAL_VOICE_WAIT_MS, and the natural voice is told to stop first, and only
// when `localFallback()` is true. With it false, a failed natural voice means silence: the text
// stays on the screen, and the reason is still written down. The local voice never starts while
// the natural voice plays or is about to play. When "Read my words out loud" is off, the service
// worker answers `muted`, and nothing is read at all.
//
// The request goes out the moment the text is known, and the Speech_Bubble shows the text at once
// and never waits for the sound (task 24.4). The local voice also starts only after the reason
// for the failure is written down: the service worker writes it before it answers `failed`, and
// for a wait that ran out this module asks it to (RemoteVoice.report) and waits for the answer.
import { NATURAL_VOICE_WAIT_MS } from '../shared/constants.ts';
import type { SpeakReply } from '../shared/messages.ts';
import type { Speaker } from './speaker.ts';

/** The natural voice, which the service worker and the offscreen document run for this tab. */
export interface RemoteVoice {
  /** Asks the service worker to read the text. Resolves when the sound has started, or says why not. */
  request(text: string, speechId: string): Promise<SpeakReply>;
  /** Tells the service worker to stop this tab's sound, and to drop a request that has not started it. */
  stop(): void;
  /** Tells the service worker that the sound did not start in time, so it writes that down. Resolves when it has. */
  report(): Promise<void>;
  /** Runs the listener when the sound for a speechId ends. */
  onEnded(listener: (speechId: string) => void): void;
}

export interface NaturalSpeakerOptions {
  /** The local voice, for every text while Gemini is not chosen, and for a fallback when `localFallback()` is true. */
  local: Speaker | null;
  /** Whether Gemini is chosen now. Without it, every text goes to the local voice. */
  useCloud: () => boolean;
  /** Whether the Caregiver allows the local voice when Gemini's voice can't play (`localVoiceFallback`). Without it, a failure is silent. */
  localFallback?: () => boolean;
  remote: RemoteVoice | null;
  timeoutMs?: number;
}

/** The longest wait for the service worker to write a failure down, so a lost reply never keeps the local voice silent. */
const REPORT_WAIT_MS = 1_000;

/** The local Speaker with Gemini's natural voice for every text. Null when neither voice can play. */
export function createNaturalSpeaker({ local, useCloud, localFallback = () => false, remote, timeoutMs = NATURAL_VOICE_WAIT_MS }: NaturalSpeakerOptions): Speaker | null {
  if (remote === null) return local;
  const listeners: ((speaking: boolean) => void)[] = [];
  let localSpeaking = false;
  // True from the speak message until the natural voice ends or gives way to the local one.
  let cloudBusy = false;
  // True from the speak message until the natural voice ends, is stopped, or gives way. It tells
  // when the service worker has something to stop.
  let remoteActive = false;
  let shown = false;
  // Each text gets a new turn, so a late reply or event for an older one is dropped.
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The speechId of the natural voice that has started and not ended, or null. */
  let playingId: string | null = null;

  const idOf = (number: number): string => `speech-${number}`;

  function emit(): void {
    const speaking = cloudBusy || localSpeaking;
    if (speaking === shown) return;
    shown = speaking;
    for (const listener of listeners) listener(speaking);
  }
  local?.onSpeakingChange((speaking) => {
    localSpeaking = speaking;
    emit();
  });

  /** A speechId that ended before its start reply came, which can only happen for a very short sound. */
  let endedEarly: string | null = null;

  remote.onEnded((speechId) => {
    if (speechId !== playingId) {
      if (remoteActive && playingId === null) endedEarly = speechId;
      return;
    }
    playingId = null;
    remoteActive = false;
    cloudBusy = false;
    emit();
  });

  /** Ends the natural voice: the timer, and the service worker's request or sound. */
  function endCloud(): void {
    clearTimeout(timer);
    timer = undefined;
    playingId = null;
    endedEarly = null;
    if (remoteActive) remote?.stop();
    remoteActive = false;
  }

  function setCloudBusy(busy: boolean): void {
    cloudBusy = busy;
    emit();
  }

  /**
   * Reads the text with the local voice in place of the natural one, if this turn is still
   * current and the Caregiver allows it. With the local voice off, nothing is read: the text
   * stays on the screen, and the reason is still written down. `always` is for Gemini not being set up, which is no failure. With `record`, the reason is written down first (the service worker has already
   * done it for a reply that says `failed`), and the stop-speaking button stays meanwhile.
   */
  function fallBack(mine: number, text: string, record: boolean, always = false): void {
    if (mine !== turn) return;
    turn += 1;
    const later = turn;
    // The natural voice stops first, so a late start never plays over the local voice.
    endCloud();
    if (!always && !localFallback()) {
      // Silence: the stop-speaking button goes at once, and the reason is still written down.
      setCloudBusy(false);
      if (record) void (remote?.report() ?? Promise.resolve()).catch(() => undefined);
      return;
    }
    const read = (): void => {
      // A newer text or a stop came while the failure was written down.
      if (later !== turn) return;
      local?.speak(text);
      setCloudBusy(false);
    };
    if (!record) {
      read();
      return;
    }
    const written = new Promise<void>((resolve) => {
      const give = setTimeout(resolve, REPORT_WAIT_MS);
      void (remote?.report() ?? Promise.resolve()).catch(() => undefined).then(() => {
        clearTimeout(give);
        resolve();
      });
    });
    void written.then(read);
  }

  function started(mine: number): void {
    if (mine !== turn) return;
    clearTimeout(timer);
    timer = undefined;
    if (endedEarly === idOf(mine)) {
      endedEarly = null;
      remoteActive = false;
      setCloudBusy(false);
      return;
    }
    playingId = idOf(mine);
  }

  function stop(): void {
    turn += 1;
    endCloud();
    local?.stop();
    setCloudBusy(false);
  }

  return {
    speak(text) {
      turn += 1;
      const mine = turn;
      endCloud();
      if (!useCloud() || text.trim() === '') {
        local?.speak(text);
        setCloudBusy(false);
        return;
      }
      // Busy first, so the stop-speaking button stays while the local voice stops.
      setCloudBusy(true);
      local?.stop();
      remoteActive = true;
      timer = setTimeout(() => fallBack(mine, text, true), timeoutMs);
      remote.request(text, idOf(mine)).then(
        (reply) => {
          if (mine !== turn) return;
          if (reply.ok) started(mine);
          // Off means that Gemini isn't set up (no key), so the local voice reads as if Gemini were not chosen.
          // Muted means that nothing may be read.
          else if (reply.problem === 'muted') stop();
          else fallBack(mine, text, false, reply.problem === 'off');
        },
        () => fallBack(mine, text, true),
      );
    },
    stop,
    onSpeakingChange(listener) {
      listeners.push(listener);
    },
    dispose() {
      stop();
      local?.dispose();
    },
  };
}
