// The natural voice (task 23.3; 12.1, 12.2, 12.4, 12.5). With Gemini chosen, a shown answer or
// Page_Summary is read by Gemini's speech model, which the service worker asks (speak message),
// and every other text by the local voice from speaker.ts. It is a Speaker, so the
// Speech_Bubble stops it the same way in every case: close, Esc, pagehide, a new text, the
// setting turned off, and the stop-speaking button.
//
// Playback is in the content script with the Web Audio API: an AudioContext plays the PCM from
// an AudioBuffer. Chrome lets a page's AudioContext run only after a user action on the Page,
// and the User pressed Summon, Send, or a button before each answer. When the context still
// can't run (a Summon from the toolbar gives the Page no user action), the play waits in
// resume() until SPEECH_TIMEOUT_MS ends, and the local voice reads the text. Any error, no
// audio within SPEECH_TIMEOUT_MS, or a blocked play falls back the same way, with nothing
// shown. Only one voice ever speaks: each new text or stop ends the one before, and a late
// reply for an older text is dropped.
import { SPEECH_TIMEOUT_MS } from '../shared/constants.ts';
import type { SpeakReply } from '../shared/messages.ts';
import { pcmSamples } from '../shared/pcm.ts';
import type { Speaker } from './speaker.ts';

/** One playing sound. `ended` resolves when it ends by itself. */
export interface Playback {
  stop(): void;
  ended: Promise<void>;
}

/** Plays raw PCM. Resolves to null when the browser blocks the sound. */
export interface AudioPlayer {
  play(audio: string, sampleRate: number): Promise<Playback | null>;
  close(): void;
}

export interface NaturalSpeakerOptions {
  /** The local voice, for every text that is not an answer and for each fallback. */
  local: Speaker | null;
  /** Whether Gemini is chosen now. Without it, every text goes to the local voice. */
  useCloud: () => boolean;
  /** Sends the speak message to the service worker. */
  request: (text: string) => Promise<SpeakReply>;
  player: AudioPlayer | null;
  timeoutMs?: number;
}

/** Plays PCM with one AudioContext, made at the first play. Returns null where there is no AudioContext. */
export function webAudioPlayer(Context: (new () => AudioContext) | undefined = globalThis.AudioContext): AudioPlayer | null {
  if (Context === undefined) return null;
  let context: AudioContext | null = null;
  return {
    async play(audio, sampleRate) {
      context ??= new Context();
      if (context.state !== 'running') await context.resume();
      if (context.state !== 'running') return null;
      const samples = pcmSamples(audio);
      if (samples.length === 0) return null;
      const buffer = context.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const ended = new Promise<void>((resolve) => source.addEventListener('ended', () => resolve(), { once: true }));
      source.start();
      return {
        stop: () => {
          try {
            source.stop();
          } catch {
            // It had ended already.
          }
          source.disconnect();
        },
        ended,
      };
    },
    close() {
      void context?.close().catch(() => undefined);
      context = null;
    },
  };
}

/** The local Speaker with Gemini's natural voice for answers. Null when neither voice can play. */
export function createNaturalSpeaker({ local, useCloud, request, player, timeoutMs = SPEECH_TIMEOUT_MS }: NaturalSpeakerOptions): Speaker | null {
  if (player === null) return local;
  const listeners: ((speaking: boolean) => void)[] = [];
  let localSpeaking = false;
  // True from the speak message until the natural voice ends or gives way to the local one.
  let cloudBusy = false;
  let shown = false;
  // Each text gets a new turn, so a late reply or play for an older one is dropped.
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let playing: Playback | null = null;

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

  function endCloud(): void {
    clearTimeout(timer);
    timer = undefined;
    playing?.stop();
    playing = null;
  }

  function setCloudBusy(busy: boolean): void {
    cloudBusy = busy;
    emit();
  }

  /** Reads the text with the local voice in place of the natural one, if this turn is still current. */
  function fallBack(mine: number, text: string): void {
    if (mine !== turn) return;
    turn += 1;
    endCloud();
    local?.speak(text);
    setCloudBusy(false);
  }

  async function play(mine: number, text: string, reply: SpeakReply): Promise<void> {
    if (mine !== turn) return;
    if (!reply.ok || player === null) return fallBack(mine, text);
    const playback = await player.play(reply.audio, reply.sampleRate).catch(() => null);
    if (mine !== turn) {
      playback?.stop();
      return;
    }
    if (playback === null) return fallBack(mine, text);
    clearTimeout(timer);
    timer = undefined;
    playing = playback;
    void playback.ended.then(() => {
      if (mine !== turn || playing !== playback) return;
      playing = null;
      setCloudBusy(false);
    });
  }

  function stop(): void {
    turn += 1;
    endCloud();
    local?.stop();
    setCloudBusy(false);
  }

  return {
    speak(text, answer = false) {
      turn += 1;
      const mine = turn;
      endCloud();
      if (!answer || !useCloud() || text.trim() === '') {
        local?.speak(text);
        setCloudBusy(false);
        return;
      }
      // Busy first, so the stop-speaking button stays while the local voice stops.
      setCloudBusy(true);
      local?.stop();
      timer = setTimeout(() => fallBack(mine, text), timeoutMs);
      void request(text).then(
        (reply) => play(mine, text, reply),
        () => fallBack(mine, text),
      );
    },
    stop,
    onSpeakingChange(listener) {
      listeners.push(listener);
    },
    dispose() {
      stop();
      local?.dispose();
      player.close();
    },
  };
}
