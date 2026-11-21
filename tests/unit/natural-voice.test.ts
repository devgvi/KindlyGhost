// @vitest-environment jsdom
// Checks the natural voice (tasks 23.3 and 24.1) with fakes only: no real Gemini call and no real
// audio. The speech request, the setting gate, playing in the offscreen document with no Page
// click, one reading per text, the fallback to the local voice on an error or a timeout, the stop
// paths, the status notes that are not read, and that only the service worker and the offscreen
// document may send the audio messages.
// Criteria: 12.1, 12.2, 12.4, 12.5.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerAudioEvent, answerSpeak, resetSpeech, stopSpeechForTab, type SpeakDeps } from '../../src/background/voice.ts';
import { ensureOffscreen, noteOffscreenReady } from '../../src/helper/on-device.ts';
import { playAudio, resetAudio, stopAudio, type ContextLike } from '../../src/offscreen/audio.ts';
import { buildSpeechRequest } from '../../src/helper/cloud-request.ts';
import { makeCloudSpeech } from '../../src/helper/cloud-run.ts';
import { SPEECH_STYLE } from '../../src/helper/text.ts';
import { NATURAL_VOICE_WAIT_MS, PLAYBACK_START_MS, SLOW_WAIT_MS, SPEECH_MAX_CHARS, SPEECH_MODEL_ID, SPEECH_VOICE_NAME } from '../../src/shared/constants.ts';
import { wavOfPcm } from '../../src/shared/pcm.ts';
import type { AudioEventMessage, PlayAudioMessage, SpeakReply } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { startBubble, spokenText } from '../../src/ui/bubble.ts';
import { createNaturalSpeaker, type RemoteVoice } from '../../src/ui/natural-speaker.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import type { Speaker } from '../../src/ui/speaker.ts';
import { BUTTON_LABELS, SLOW_WAIT_MESSAGE } from '../../src/ui/text.ts';
import type { GuidanceStep } from '../../src/shared/types.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';

const KEY = `AIza${'a'.repeat(35)}`;
const ON = { ...DEFAULT_SETTINGS, voiceOutput: true, modelLocation: 'cloud' as const, cloudApiKey: KEY };
const TAB = { tab: { id: 1 } as chrome.tabs.Tab };
const STARTED: SpeakReply = { ok: true };
/** A WAV file of two samples at 24 kHz, as Gemini's speech model sends it. */
const WAV = wavOfPcm({ audio: btoa('\u0001\u0000\u0002\u0000'), sampleRate: 24_000 });
const SPEECH = { audio: WAV, sampleRate: 24_000, status: 200, bytes: 48 };
const INFO = { created: true, reasons: ['WORKERS', 'USER_MEDIA', 'BLOBS', 'AUDIO_PLAYBACK'] };
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A local Speaker that writes down what it says and when it stops. */
function fakeLocal(): Speaker & { calls: string[] } {
  const listeners: ((speaking: boolean) => void)[] = [];
  const calls: string[] = [];
  return {
    calls,
    speak: (text) => {
      calls.push(`speak:${text}`);
      for (const listener of listeners) listener(true);
    },
    stop: () => {
      calls.push('stop');
      for (const listener of listeners) listener(false);
    },
    onSpeakingChange: (listener) => listeners.push(listener),
    dispose: () => calls.push('dispose'),
  };
}

/** The natural voice of the service worker: each request waits until a test answers it. */
function fakeRemote(): RemoteVoice & { requests: { text: string; id: string }[]; answers: ((reply: SpeakReply) => void)[]; stops: number; reports: number; end: (id: string) => void } {
  const ended: ((id: string) => void)[] = [];
  const remote = {
    requests: [] as { text: string; id: string }[],
    answers: [] as ((reply: SpeakReply) => void)[],
    stops: 0,
    reports: 0,
    report: async () => {
      remote.reports += 1;
    },
    request: (text: string, id: string): Promise<SpeakReply> => {
      remote.requests.push({ text, id });
      return new Promise((resolve) => remote.answers.push(resolve));
    },
    stop: () => {
      remote.stops += 1;
    },
    onEnded: (listener: (id: string) => void) => ended.push(listener),
    end: (id: string) => ended.forEach((listener) => listener(id)),
  };
  return remote;
}

/** A real Speech_Bubble that reads aloud with this speaker. */
function makeBubble(speaker: Speaker | null): { bubble: ReturnType<typeof startBubble>; tree: ReturnType<typeof buildOverlay>; stopButton: () => HTMLButtonElement | undefined } {
  const tree = buildOverlay(100);
  document.body.append(tree.host);
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const bubble = startBubble({
    overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined },
    link,
    help: helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' }),
    pageKey: () => 'k',
    speaker,
    settings: { voiceOutput: true, summonShortcut: 'Alt+Shift+H' },
  });
  const stopButton = (): HTMLButtonElement | undefined =>
    [...tree.regions.bubble.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.stopSpeaking);
  return { bubble, tree, stopButton };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the speech request', () => {
  it('holds only the answer text and fixed words, goes to the TTS model once, and reads WAV audio', async () => {
    const request = buildSpeechRequest('  Press   "Sign in".  ');
    expect(request).toEqual({
      contents: [{ role: 'user', parts: [{ text: 'Press "Sign in".', speech_metadata: { style: SPEECH_STYLE } }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: SPEECH_VOICE_NAME } } } },
    });
    expect(buildSpeechRequest('word '.repeat(300)).contents[0].parts[0].text.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);

    // A WAV file of two samples at 24 kHz, 16-bit mono, as Gemini 3.8 TTS sends it.
    const wav = new Uint8Array(48);
    const view = new DataView(wav.buffer);
    wav.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    wav.set([...'WAVEfmt '].map((c) => c.charCodeAt(0)), 8);
    view.setUint32(4, 40, true);
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 24_000, true);
    view.setUint16(34, 16, true);
    wav.set([...'data'].map((c) => c.charCodeAt(0)), 36);
    view.setUint32(40, 4, true);
    wav.set([1, 0, 2, 0], 44);
    const urls: string[] = [];
    const bodies: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      urls.push(url);
      bodies.push(String(init.body));
      const data = btoa(String.fromCharCode(...wav));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data } }] } }] }));
    });
    const speak = makeCloudSpeech({ readKey: async () => KEY, url: (model) => `https://example.test/${model}` });
    // Google's own WAV file is kept as it came, with the status and the size.
    expect(await speak('Press "Sign in".', new AbortController().signal)).toEqual({ audio: btoa(String.fromCharCode(...wav)), sampleRate: 24_000, status: 200, bytes: 48 });
    expect(urls).toEqual([`https://example.test/${SPEECH_MODEL_ID}`]);
    expect(JSON.parse(bodies[0] ?? '{}')).toEqual(buildSpeechRequest('Press "Sign in".'));
    expect(bodies[0]).not.toContain(KEY);
  });
});

describe('playing in the offscreen document', () => {
  beforeEach(() => resetSpeech());
  afterEach(() => resetAudio());

  /** A context that starts suspended, as Chrome starts a Page's context before a click, and runs after resume(). */
  function fakeContext(): ContextLike & { starts: number; stops: number; sources: { onended: (() => void) | null }[] } {
    const context = {
      state: 'suspended' as AudioContextState,
      destination: {} as AudioNode,
      starts: 0,
      stops: 0,
      sources: [] as { onended: (() => void) | null }[],
      resume: async () => {
        context.state = 'running';
      },
      createBuffer: () => ({ copyToChannel: () => undefined }) as unknown as AudioBuffer,
      createBufferSource: () => {
        const source = { buffer: null, onended: null as (() => void) | null, connect: () => undefined, disconnect: () => undefined, start: () => (context.starts += 1), stop: () => (context.stops += 1) };
        context.sources.push(source);
        return source as unknown as AudioBufferSourceNode;
      },
      close: async () => undefined,
    };
    return context;
  }

  function workerDeps(over: Partial<SpeakDeps> = {}): SpeakDeps & { played: PlayAudioMessage[] } {
    const played: PlayAudioMessage[] = [];
    return {
      played,
      readSettings: async () => ON,
      speak: async () => SPEECH,
      ensureOffscreen: vi.fn(async () => INFO),
      play: async (message) => {
        played.push(message);
        return { event: 'started' };
      },
      stopAudio: vi.fn(async () => undefined),
      tellTab: vi.fn(async () => undefined),
      writeProblem: vi.fn(async () => undefined),
      ...over,
    };
  }

  it('plays the shortcut path with no Page click, and sends the tab no audio', async () => {
    const deps = workerDeps();
    const reply = await answerSpeak({ type: 'speak', text: 'Press "Next".', speechId: 'speech-1' }, TAB, deps);
    expect(reply).toEqual({ ok: true });
    expect(deps.ensureOffscreen).toHaveBeenCalledWith('speak');
    expect(deps.played).toEqual([{ type: 'play-audio', audio: WAV, sampleRate: 24_000, speechId: 'speech-1', tabId: 1, timeoutMs: PLAYBACK_START_MS }]);

    // The offscreen document starts a suspended context by itself, and says when the sound ends.
    const context = fakeContext();
    const events: AudioEventMessage[] = [];
    const audio = { createContext: () => context, report: (event: AudioEventMessage) => events.push(event) };
    const message = deps.played[0] as PlayAudioMessage;
    expect(await playAudio(message, audio)).toMatchObject({ event: 'started', detail: { via: 'web-audio', started: true } });
    expect(context.starts).toBe(1);
    context.sources[0]?.onended?.();
    expect(events).toEqual([{ type: 'audio-event', event: 'ended', speechId: 'speech-1', tabId: 1 }]);

    // Another tab's stop leaves the sound alone; its own stop ends it with no event.
    await playAudio(message, audio);
    stopAudio(2);
    expect(context.stops).toBe(0);
    stopAudio(1);
    expect(context.stops).toBe(1);
    expect(events).toHaveLength(1);
  });

  it('answers muted with no Gemini call when "Read my words out loud" is off, and the tab then reads nothing', async () => {
    const speak = vi.fn(async () => SPEECH);
    const deps = workerDeps({ readSettings: async () => ({ ...ON, voiceOutput: false }), speak });
    expect(await answerSpeak({ type: 'speak', text: 'Hello.', speechId: 'speech-1' }, TAB, deps)).toEqual({ ok: false, problem: 'muted' });
    expect(speak).not.toHaveBeenCalled();

    const local = fakeLocal();
    const remote = fakeRemote();
    createNaturalSpeaker({ local, useCloud: () => true, remote })?.speak('An answer.');
    remote.answers[0]?.({ ok: false, problem: 'muted' });
    await settle();
    expect(local.calls).toEqual(['stop', 'stop']);              // stopped, and never spoke
  });

  it('drops a reading that a stop-speech replaced while Gemini was still working', async () => {
    let finish: (speech: typeof SPEECH) => void = () => undefined;
    const deps = workerDeps({ speak: () => new Promise((resolve) => (finish = resolve)) });
    const pending = answerSpeak({ type: 'speak', text: 'Hello.', speechId: 'speech-1' }, TAB, deps);
    await settle();
    await stopSpeechForTab(1, deps);
    finish(SPEECH);
    expect(await pending).toEqual({ ok: false, problem: 'failed' });
    expect(deps.played).toEqual([]);
  });
});

describe('who may send the audio messages', () => {
  const stubChrome = (): void => {
    vi.stubGlobal('chrome', { runtime: { id: 'kindly', getURL: (path: string) => `chrome-extension://kindly/${path}`, getManifest: () => ({ background: { service_worker: 'background.js' } }), onMessage: { addListener: vi.fn() }, sendMessage: vi.fn(async () => undefined) } });
  };
  const END: AudioEventMessage = { type: 'audio-event', event: 'ended', speechId: 'speech-1', tabId: 7 };

  it('refuses audio-event from a tab or another page, and passes the offscreen document on to the tab', async () => {
    stubChrome();
    const tellTab = vi.fn(async () => undefined);
    await answerAudioEvent(END, { id: 'kindly', url: 'https://example.com/', tab: { id: 7 } as chrome.tabs.Tab }, { tellTab });
    await answerAudioEvent(END, { id: 'kindly', url: 'chrome-extension://kindly/panel/index.html' }, { tellTab });
    await answerAudioEvent(END, { id: 'other', url: 'chrome-extension://kindly/offscreen/index.html' }, { tellTab });
    expect(tellTab).not.toHaveBeenCalled();
    await answerAudioEvent(END, { id: 'kindly', url: 'chrome-extension://kindly/offscreen/index.html' }, { tellTab });
    expect(tellTab).toHaveBeenCalledWith(7, { type: 'speech-ended', speechId: 'speech-1' });
  });

  it('makes the offscreen document play and stop only for the service worker', async () => {
    stubChrome();
    await import('../../src/offscreen/index.ts');
    const listener = (chrome.runtime.onMessage.addListener as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as (m: unknown, s: unknown, r: (reply: unknown) => void) => boolean;
    const play = { type: 'play-audio', audio: 'AAAA', sampleRate: 24_000, speechId: 'speech-1', tabId: 7, timeoutMs: 10 };
    const respond = vi.fn();
    expect(listener(play, { id: 'kindly', url: 'https://example.com/', tab: { id: 7 } }, respond)).toBe(false);
    expect(listener(play, { id: 'other', url: 'chrome-extension://kindly/background.js' }, respond)).toBe(false);
    expect(listener({ type: 'stop-audio', tabId: 7 }, { id: 'kindly', url: 'https://example.com/', tab: { id: 7 } }, respond)).toBe(false);
    expect(respond).not.toHaveBeenCalled();
    // The service worker is let through (no AudioContext here, so the play ends in an error reply).
    expect(listener(play, { id: 'kindly', url: 'chrome-extension://kindly/background.js' }, respond)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ event: 'error' }));
  });
});

describe('opening the offscreen document', () => {
  it('opens it with both USER_MEDIA and AUDIO_PLAYBACK for the voice, and again when an open one lacks the sound reason', async () => {
    let open = false;
    const createDocument = vi.fn(async () => {
      open = true;
      noteOffscreenReady();
    });
    const closeDocument = vi.fn(async () => {
      open = false;
    });
    vi.stubGlobal('chrome', { offscreen: { hasDocument: async () => open, createDocument, closeDocument } });
    await ensureOffscreen('speak');
    expect(createDocument).toHaveBeenLastCalledWith(expect.objectContaining({ reasons: expect.arrayContaining(['USER_MEDIA', 'AUDIO_PLAYBACK']) }));
    await ensureOffscreen('speak');
    await ensureOffscreen('model');
    expect(createDocument).toHaveBeenCalledTimes(1);

    // A document opened only to record cannot play: it is closed and opened again.
    open = false;
    await ensureOffscreen('record');
    expect(createDocument).toHaveBeenLastCalledWith(expect.objectContaining({ reasons: ['WORKERS', 'USER_MEDIA'] }));
    await ensureOffscreen('speak');
    expect(closeDocument).toHaveBeenCalledTimes(1);
    expect(createDocument).toHaveBeenCalledTimes(3);
    expect(createDocument).toHaveBeenLastCalledWith(expect.objectContaining({ reasons: expect.arrayContaining(['USER_MEDIA', 'AUDIO_PLAYBACK']) }));
  });
});

describe('one reading for each text', () => {
  it('never starts the local voice while the natural voice plays or is about to play', async () => {
    vi.useFakeTimers();
    const local = fakeLocal();
    const remote = fakeRemote();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, remote });
    const shownSpeaking: boolean[] = [];
    speaker?.onSpeakingChange((speaking) => shownSpeaking.push(speaking));
    speaker?.speak('Press "Next".');
    vi.advanceTimersByTime(NATURAL_VOICE_WAIT_MS - 1);
    remote.answers[0]?.(STARTED);
    await vi.advanceTimersByTimeAsync(NATURAL_VOICE_WAIT_MS * 3);   // the timeout no longer applies once the sound started
    expect(local.calls).toEqual(['stop']);
    expect(remote.requests).toEqual([{ text: 'Press "Next".', id: 'speech-1' }]);
    remote.end('speech-0');                                        // an older reading's end changes nothing
    expect(shownSpeaking.at(-1)).toBe(true);
    remote.end('speech-1');
    expect(shownSpeaking.at(-1)).toBe(false);
    expect(local.calls).toEqual(['stop']);
  });

  it('reads with the local voice after an error, a reply that says it is off, or no start in time, and stops the natural voice first', async () => {
    for (const problem of ['failed', 'off'] as const) {
      const local = fakeLocal();
      const remote = fakeRemote();
      createNaturalSpeaker({ local, useCloud: () => true, localFallback: () => true, remote })?.speak('Press "Next".');
      remote.answers[0]?.({ ok: false, problem });
      await settle();
      expect(local.calls).toEqual(['stop', 'speak:Press "Next".']);
      expect(remote.stops).toBe(1);
    }
    vi.useFakeTimers();
    const local = fakeLocal();
    const remote = fakeRemote();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, localFallback: () => true, remote });
    speaker?.speak('Press "Pay".');
    vi.advanceTimersByTime(NATURAL_VOICE_WAIT_MS - 1);
    expect(local.calls).toEqual(['stop']);
    await vi.advanceTimersByTimeAsync(1);
    expect(local.calls).toEqual(['stop', 'speak:Press "Pay".']);
    expect(remote.reports).toBe(1);                                // written down before the local voice began
    expect(remote.stops).toBe(1);
    remote.answers[0]?.(STARTED);                                  // a start that comes too late is dropped
    remote.end('speech-1');
    await settle();
    expect(local.calls).toEqual(['stop', 'speak:Press "Pay".']);
  });

  it('stops the natural voice on a new text, a close, pagehide, the setting turned off, the stop button, and Esc', async () => {
    const local = fakeLocal();
    const remote = fakeRemote();
    const { bubble, tree, stopButton } = makeBubble(createNaturalSpeaker({ local, useCloud: () => true, remote }));
    const reading = async (): Promise<void> => {
      bubble.show({ kind: 'answer', text: 'Press "Next".', answeredBy: 'cloud' });
      remote.answers.at(-1)?.(STARTED);
      await settle();
    };
    const stops: (() => void)[] = [
      () => bubble.show({ kind: 'waiting' }),                 // a text that is not read stops the one before
      () => bubble.show(null),
      () => window.dispatchEvent(new Event('pagehide')),
      () => bubble.updateSettings({ voiceOutput: false, summonShortcut: '' }),
      () => stopButton()?.click(),
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
    ];
    let count = 0;
    for (const stop of stops) {
      bubble.updateSettings({ voiceOutput: true, summonShortcut: '' });
      await reading();
      stop();
      count += 1;
      expect(remote.stops).toBe(count);
    }
    expect(local.calls.filter((call) => call.startsWith('speak:Press'))).toEqual([]);
    expect(remote.requests).toHaveLength(6);
    bubble.stop();
    tree.host.remove();
  });
});

describe('status notes', () => {
  it('shows and announces the hint, the busy notice, and the slow note, and never reads them or the "Answered by" line', () => {
    vi.useFakeTimers();
    const step = { selector: '#name', instruction: 'Type your name in the "Name" box.', safetyNote: 'Only type it on a site you trust.' } as GuidanceStep;
    const hint = 'Your browser can fill this in for you.';
    const busy = { kind: 'notice', text: 'Gemini is busy right now. Ask again in a minute.', tryAgain: false, quiet: true } as const;
    expect(spokenText({ kind: 'step', step, hint, answeredBy: 'local-fallback', cloudProblem: { kind: 'http', code: 503 } })).toBe(`${step.instruction} ${step.safetyNote}`);
    expect(spokenText({ kind: 'summary', text: 'This page asks you to sign in.', answeredBy: 'local-fallback', cloudProblem: { kind: 'http', code: 503 } })).toBe('This page asks you to sign in.');
    expect(spokenText(busy)).toBe('');

    const local = fakeLocal();
    const { bubble, tree } = makeBubble(local);
    bubble.show({ kind: 'step', step, hint, answeredBy: 'local-fallback', cloudProblem: { kind: 'http', code: 503 } });
    expect(local.calls).toEqual([`speak:${step.instruction} ${step.safetyNote}`]);
    expect(tree.regions.status.textContent).toContain(hint);              // shown and announced
    expect(tree.regions.content.textContent).toContain('Gemini is busy right now.');
    bubble.show(busy);
    expect(local.calls.filter((call) => call.includes('busy'))).toEqual([]);
    expect(tree.regions.status.textContent).toContain('Gemini is busy right now.');
    bubble.show({ kind: 'waiting' });
    vi.advanceTimersByTime(SLOW_WAIT_MS);
    expect(tree.regions.status.textContent).toBe(SLOW_WAIT_MESSAGE);
    expect(local.calls.filter((call) => call.includes(SLOW_WAIT_MESSAGE))).toEqual([]);
    bubble.stop();
    tree.host.remove();
  });
});
