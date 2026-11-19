// Plays the Gemini voice in the offscreen document (task 24.1, 24.4; 12.1, 12.4). Chrome lets a
// Page's AudioContext run only after a click on that Page, and the Summon shortcut is no click.
// This document is opened with the AUDIO_PLAYBACK reason, so it plays with no click. The service
// worker sends play-audio with a whole WAV file (Google's own, kept as it came). This page plays
// the file with an <audio> element from a Blob object URL, which is the playback that Chrome
// documents for AUDIO_PLAYBACK, and answers `started` on the element's `playing` event. Only when
// the element cannot play does it use Web Audio (with `resume()`) as a backup. It tells the
// service worker when the sound ends. One sound plays at a time: a new play-audio or a stop-audio
// ends the one before, with no event. The reply carries what happened (PlayDetail), so the
// "Try the voice" test can show it.
import { bytesOf, pcmOfReply, pcmSamples } from '../shared/pcm.ts';
import type { AudioEventMessage, PlayAudioMessage, PlayAudioReply, PlayDetail } from '../shared/messages.ts';

/** The part of an AudioContext that the player uses. */
export interface ContextLike {
  readonly state: AudioContextState;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
  close(): Promise<void>;
}

/** The part of an HTMLAudioElement that the player uses. */
export interface AudioLike {
  src: string;
  volume: number;
  preload: string;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly readyState: number;
  readonly error: { message: string } | null;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface AudioDeps {
  createContext(): ContextLike;
  /** Tells the service worker that a sound ended or broke. */
  report(message: AudioEventMessage): void;
  /** The three that the <audio> element path needs. Without them, only Web Audio plays. */
  createAudio?(): AudioLike;
  createUrl?(blob: Blob): string;
  revokeUrl?(url: string): void;
}

/** One sound that plays: how to stop it with no event, and what state it is in. */
interface Player {
  stop(): void;
  state(): string;
}

interface Playing {
  speechId: string;
  tabId: number;
  stop(): void;
}

let context: ContextLike | null = null;
let current: Playing | null = null;
/** Counts each stop and each play, so a play that waited for the player sees that it was replaced. */
let generation = 0;

/** The name and message of anything that was thrown. */
function describe(error: unknown): { name: string; message: string } {
  if (typeof error === 'object' && error !== null) {
    const { name, message } = error as { name?: unknown; message?: unknown };
    return { name: typeof name === 'string' && name !== '' ? name : 'Error', message: typeof message === 'string' ? message : '' };
  }
  return { name: 'Error', message: '' };
}

function named(name: string, message: string): Error {
  return Object.assign(new Error(message), { name });
}

/** Rejects after `ms`, so a context that stays suspended never holds a play forever. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(named('TimeoutError', 'It took too long.')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : named('Error', ''));
      },
    );
  });
}

/** Ends the sound that plays now, with no event, unless `tabId` is given and the sound is another tab's. */
export function stopAudio(tabId?: number): void {
  const playing = current;
  if (tabId !== undefined && playing?.tabId !== tabId) return;
  generation += 1;
  current = null;
  playing?.stop();
}

/**
 * Plays the WAV file with an <audio> element from a Blob object URL, with the volume at its
 * highest. The file plays after the element's `canplay`. Resolves on the `playing` event, and
 * rejects with the browser's error when `play()` is refused, the file can't be read, or no sound
 * starts within `timeoutMs`. `onEnd` runs when the sound ends or breaks later.
 */
function startElement(message: PlayAudioMessage, deps: Required<Pick<AudioDeps, 'createAudio' | 'createUrl' | 'revokeUrl'>>, onEnd: (error?: { name: string; message: string }) => void): Promise<Player> {
  return new Promise((resolve, reject) => {
    const bytes = bytesOf(message.audio);
    if (bytes === null || bytes.length === 0) {
      reject(named('EncodingError', 'The sound is empty or broken.'));
      return;
    }
    const audio = deps.createAudio();
    const url = deps.createUrl(new Blob([bytes], { type: 'audio/wav' }));
    const listeners: [string, () => void][] = [];
    let begun = false;
    let played = false;
    let done = false;
    let finalState = '';
    const stateNow = (): string => (audio.ended ? 'ended' : audio.paused ? 'paused' : 'playing');
    // The Blob URL is revoked at the end, and the element lets go of it.
    const cleanup = (): void => {
      if (done) return;
      finalState = stateNow();
      done = true;
      clearTimeout(timer);
      for (const [type, listener] of listeners) audio.removeEventListener(type, listener);
      try {
        audio.pause();
      } catch {
        // already stopped
      }
      audio.src = '';
      deps.revokeUrl(url);
    };
    const player: Player = { stop: cleanup, state: () => (done ? finalState : stateNow()) };
    const fail = (error: { name: string; message: string }): void => {
      cleanup();
      reject(named(error.name, error.message));
    };
    const on = (type: string, listener: () => void): void => {
      audio.addEventListener(type, listener);
      listeners.push([type, listener]);
    };
    const timer = setTimeout(() => fail({ name: 'TimeoutError', message: `The sound did not start within ${message.timeoutMs} ms.` }), message.timeoutMs);

    on('error', () => {
      const error = { name: 'MediaError', message: audio.error?.message || 'The browser could not read the sound.' };
      if (!begun) {
        fail(error);
        return;
      }
      cleanup();
      onEnd(error);
    });
    on('playing', () => {
      if (begun) return;
      begun = true;
      clearTimeout(timer);
      resolve(player);
    });
    on('ended', () => {
      if (!begun) return;
      cleanup();
      onEnd();
    });
    on('canplay', () => {
      if (played) return;
      played = true;
      audio.play().catch((error: unknown) => {
        if (!begun) fail(describe(error));
      });
    });
    audio.volume = 1;
    audio.preload = 'auto';
    audio.src = url;
    audio.load();
  });
}

/** The backup: Web Audio, from the PCM inside the WAV file, after `resume()` has the context running. */
async function startWebAudio(message: PlayAudioMessage, deps: AudioDeps, isCurrent: () => boolean, onEnd: () => void): Promise<Player> {
  const pcm = pcmOfReply(message.audio, 'audio/wav');
  const samples = pcm === null ? new Float32Array(0) : pcmSamples(pcm.audio);
  if (pcm === null || samples.length === 0 || !(pcm.sampleRate > 0)) throw named('EncodingError', 'The sound is empty or broken.');
  context ??= deps.createContext();
  const audioContext = context;
  if (audioContext.state !== 'running') await within(audioContext.resume(), message.timeoutMs);
  if (audioContext.state !== 'running') throw named('NotAllowedError', `The audio context stays ${audioContext.state}.`);
  // A stop or a newer play came while the context was starting.
  if (!isCurrent()) throw named('AbortError', 'The sound was stopped.');
  const buffer = audioContext.createBuffer(1, samples.length, pcm.sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(audioContext.destination);
  source.onended = onEnd;
  source.start();
  return {
    stop() {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // It had ended already.
      }
      source.disconnect();
    },
    state: () => audioContext.state,
  };
}

/** Plays one speech. The reply says `started` once sound plays, and what the player saw. */
export async function playAudio(message: PlayAudioMessage, deps: AudioDeps): Promise<PlayAudioReply> {
  // The reading that this one replaces is told that it ended, so its tab hides the stop button.
  const old = current;
  stopAudio();
  if (old !== null) deps.report({ type: 'audio-event', event: 'ended', speechId: old.speechId, tabId: old.tabId });
  const mine = generation;
  const { speechId, tabId } = message;
  const began = Date.now();
  const detail: PlayDetail = { via: 'none', started: false, ended: false, state: '', startMs: 0, playMs: 0 };
  const untilEnd = message.untilEndMs !== undefined;
  let finish = (): void => undefined;
  const finished = new Promise<void>((resolve) => (finish = resolve));
  let player: Player | undefined;
  let startedAt = 0;
  const entry: Playing = {
    speechId,
    tabId,
    stop: () => {
      player?.stop();
      finish();
    },
  };
  const onEnd = (error?: { name: string; message: string }): void => {
    if (current !== entry) return;
    current = null;
    detail.ended = error === undefined;
    detail.playMs = Date.now() - startedAt;
    detail.state = player?.state() ?? detail.state;
    if (error !== undefined) {
      detail.errorName = error.name;
      detail.errorMessage = error.message;
    }
    if (!untilEnd) deps.report({ type: 'audio-event', event: error === undefined ? 'ended' : 'error', speechId, tabId });
    finish();
  };
  try {
    if (deps.createAudio !== undefined && deps.createUrl !== undefined && deps.revokeUrl !== undefined) {
      try {
        const element = { createAudio: deps.createAudio, createUrl: deps.createUrl, revokeUrl: deps.revokeUrl };
        player = await startElement(message, element, (error) => onEnd(error));
        detail.via = 'audio-element';
      } catch (error) {
        // Kept for the test, also when the backup then plays.
        const { name, message: text } = describe(error);
        detail.errorName = name;
        detail.errorMessage = text;
      }
    }
    if (player === undefined && mine === generation) {
      player = await startWebAudio(message, deps, () => mine === generation, () => onEnd());
      detail.via = 'web-audio';
    }
    // A stop or a newer play came while the sound was starting.
    if (player === undefined || mine !== generation) {
      player?.stop();
      return { event: 'error', detail: { ...detail, state: detail.state || 'stopped' } };
    }
    current = entry;
    detail.started = true;
    detail.startMs = Date.now() - began;
    detail.state = player.state();
    startedAt = Date.now();
  } catch (error) {
    // The backup failed too: the element's error stays if there is one.
    const { name, message: text } = describe(error);
    if (detail.errorName === undefined) {
      detail.errorName = name;
      detail.errorMessage = text;
    }
    return { event: 'error', detail: { ...detail } };
  }
  if (untilEnd) {
    await within(finished, message.untilEndMs ?? 0).catch(() => undefined);
    detail.state = player.state();
  }
  return { event: 'started', detail: { ...detail } };
}

/** Forgets the context and the sound. For tests. */
export function resetAudio(): void {
  stopAudio();
  context = null;
}
