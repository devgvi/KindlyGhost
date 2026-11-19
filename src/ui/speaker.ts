// Voice_Output (design.md "Voice_Output" and Key Decision 4; 12.1 to 12.5, 12.11). Reads shown
// text aloud with speechSynthesis, using only voices on the User's computer (localService true),
// English first. Chrome can load the voice list late, so the list is read again on voiceschanged.
// Each new text cancels the one before, with no queue, and nothing is ever resumed.

export interface Speaker {
  /**
   * Stops any earlier text first, then reads this text. With no voice on the User's computer, it
   * does nothing (12.2, 12.11). `answer` marks a shown answer or Page_Summary, the only text that
   * the natural voice (natural-speaker.ts, task 23.3) may send to Gemini. The local voice ignores it.
   */
  speak(text: string, answer?: boolean): void;
  stop(): void;
  /** Runs when reading aloud starts or ends, to show and hide the stop-speaking button (12.4). */
  onSpeakingChange(listener: (speaking: boolean) => void): void;
  /** Stops reading and removes the voiceschanged listener. */
  dispose(): void;
}

type Synth = Pick<SpeechSynthesis, 'getVoices' | 'speak' | 'cancel' | 'addEventListener' | 'removeEventListener'>;
type UtteranceConstructor = new (text: string) => SpeechSynthesisUtterance;

/** The voices on the User's computer, English ones first (12.2, 12.3). */
export function localVoices(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const local = voices.filter((voice) => voice.localService);
  const english = (voice: SpeechSynthesisVoice): boolean => voice.lang.toLowerCase().startsWith('en');
  return [...local.filter(english), ...local.filter((voice) => !english(voice))];
}

/** Returns null where the browser has no speechSynthesis. */
export function createSpeaker(
  synth: Synth | undefined = globalThis.speechSynthesis,
  Utterance: UtteranceConstructor | undefined = globalThis.SpeechSynthesisUtterance,
): Speaker | null {
  if (synth === undefined || Utterance === undefined) return null;
  let voices = localVoices(synth.getVoices());
  const reread = (): void => {
    voices = localVoices(synth.getVoices());
  };
  synth.addEventListener('voiceschanged', reread);
  const listeners: ((speaking: boolean) => void)[] = [];
  // Kept until its end or error event, so Chrome does not drop the utterance's events.
  let current: SpeechSynthesisUtterance | null = null;

  function setCurrent(next: SpeechSynthesisUtterance | null): void {
    const was = current !== null;
    current = next;
    if (was !== (next !== null)) for (const listener of listeners) listener(next !== null);
  }

  function stop(): void {
    synth.cancel();
    setCurrent(null);
  }

  return {
    speak(text) {
      const voice = voices[0];
      if (voice === undefined || text.trim() === '') {
        stop();
        return;
      }
      // Cancelled without a speaking change, so the stop-speaking button stays while new text starts.
      synth.cancel();
      const utterance = new Utterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      const done = (): void => {
        if (current === utterance) setCurrent(null);
      };
      utterance.addEventListener('end', done);
      utterance.addEventListener('error', done);
      setCurrent(utterance);
      synth.speak(utterance);
    },
    stop,
    onSpeakingChange(listener) {
      listeners.push(listener);
    },
    dispose() {
      synth.removeEventListener('voiceschanged', reread);
      stop();
    },
  };
}
