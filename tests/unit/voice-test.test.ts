// @vitest-environment jsdom
// Checks the "Try the voice" test and the Gemini voice's failure record (task 24.4) with fakes
// only: no real Gemini call and no real sound. Each step's words, how a failure maps to its
// step, the WAV Blob playback and the PCM-to-WAV wrapper, `lastVoiceProblem` set and cleared,
// the text before the sound, and the local voice only after a failure is recorded.
// Criteria: 12.1, 12.2, 12.4.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerSpeak, answerTestVoice, answerVoiceProblem, resetSpeech, type SpeakDeps } from '../../src/background/voice.ts';
import { cloudError } from '../../src/helper/cloud-problem.ts';
import { playAudio, resetAudio, type AudioLike, type ContextLike } from '../../src/offscreen/audio.ts';
import { lastProblemText, voiceTestPart, voiceTraceLines } from '../../src/panel/voice-test.ts';
import { LAST_PROBLEM_NONE, TRY_VOICE_LABEL, VOICE_TEST_LINES } from '../../src/panel/text.ts';
import { NATURAL_VOICE_WAIT_MS, SPEECH_MODEL_ID, SPEECH_VOICE_NAME } from '../../src/shared/constants.ts';
import type { AudioEventMessage, PlayAudioMessage, VoiceTrace } from '../../src/shared/messages.ts';
import { pcmOfReply, speechWav, wavOfPcm } from '../../src/shared/pcm.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { createNaturalSpeaker, type RemoteVoice } from '../../src/ui/natural-speaker.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import type { Speaker } from '../../src/ui/speaker.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installChromeFake } from '../support/chrome-fake.ts';

const KEY = `AIza${'k'.repeat(35)}`;
const CLOUD = { ...DEFAULT_SETTINGS, voiceOutput: true, modelLocation: 'cloud' as const, cloudApiKey: KEY };
const PCM = btoa('\u0001\u0000\u0002\u0000\u0003\u0000');
const WAV = wavOfPcm({ audio: PCM, sampleRate: 24_000 });
const SPEECH = { audio: WAV, sampleRate: 24_000, status: 200, bytes: 50 };
const INFO = { created: true, reasons: ['WORKERS', 'AUDIO_PLAYBACK'] };
const TAB = { tab: { id: 1 } as chrome.tabs.Tab };
const PLAYED = { event: 'started', detail: { via: 'audio-element', started: true, ended: true, state: 'ended', startMs: 120, playMs: 1800 } };

function deps(over: Partial<SpeakDeps> = {}): SpeakDeps & { problems: unknown[] } {
  const problems: unknown[] = [];
  return {
    problems,
    readSettings: async () => CLOUD,
    speak: async () => SPEECH,
    ensureOffscreen: async () => INFO,
    play: async () => PLAYED,
    stopAudio: async () => undefined,
    tellTab: async () => undefined,
    writeProblem: async (problem) => {
      problems.push(problem);
    },
    ...over,
  };
}

afterEach(() => {
  resetSpeech();
  resetAudio();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the "Try the voice" result', () => {
  it('says what each step did, and ends with one plain sentence', async () => {
    const trace = await answerTestVoice(deps());
    expect(trace).toMatchObject({ request: { ok: true, status: 200, model: SPEECH_MODEL_ID, voice: SPEECH_VOICE_NAME, bytes: 50 }, offscreen: { created: true }, playback: { ok: true, ended: true } });
    const lines = voiceTraceLines(trace);
    expect(lines[0]).toMatch(new RegExp(`HTTP 200 after \\d+ milliseconds.*${SPEECH_MODEL_ID}.*${SPEECH_VOICE_NAME}.*1 kilobytes`));
    expect(lines[1]).toBe('Step 2, the sound page: I opened it now. Its reasons are WORKERS, AUDIO_PLAYBACK.');
    expect(lines.slice(2, 5)).toEqual(['Step 3, the sound: it started after 120 milliseconds.', 'It ended. It played for 1800 milliseconds.', 'I used the player of the browser. It is ended.']);
    expect(lines.at(-1)).toBe(VOICE_TEST_LINES.allWorks);
    expect(lines.join(' ')).not.toContain(KEY);
  });

  it('names the step that failed: an HTTP error, an offscreen error, and a rejected play()', async () => {
    const http = await answerTestVoice(deps({ speak: async () => Promise.reject(cloudError('HTTP 429', { kind: 'http', code: 429 })) }));
    expect(http).toMatchObject({ request: { ok: false, status: 429, error: 'HTTP 429' }, failed: { step: 'request', detail: 'HTTP 429' } });
    expect(voiceTraceLines(http).at(-1)).toBe('The Gemini voice failed at step 1, the voice request: HTTP 429.');

    const offscreen = await answerTestVoice(deps({ ensureOffscreen: async () => Promise.reject(new Error('Only a single offscreen document may be created.')) }));
    expect(offscreen.failed).toEqual({ step: 'offscreen', detail: 'Error: Only a single offscreen document may be created.' });
    expect(voiceTraceLines(offscreen).at(-1)).toContain('failed at step 2, the sound page');

    const refused = { event: 'error', detail: { via: 'none', started: false, ended: false, state: 'paused', errorName: 'NotAllowedError', errorMessage: 'play() failed.', startMs: 0, playMs: 0 } };
    const rejected = await answerTestVoice(deps({ play: async () => refused }));
    expect(rejected.failed).toEqual({ step: 'playback', detail: 'NotAllowedError: play() failed.' });
    expect(voiceTraceLines(rejected)).toContain('The player said NotAllowedError: play() failed..');
    expect(voiceTraceLines(rejected).at(-1)).toBe('The Gemini voice failed at step 3, the sound: NotAllowedError: play() failed..');
  });
});

describe('playing the WAV file', () => {
  /** An <audio> element that plays when asked, or refuses. */
  function fakeAudio(refuse = false): AudioLike & { fire: (type: string) => void; played: number } {
    const listeners = new Map<string, () => void>();
    const audio = {
      src: '',
      volume: 0.2,
      preload: '',
      paused: true,
      ended: false,
      readyState: 4,
      error: null,
      played: 0,
      play: async () => {
        audio.played += 1;
        if (refuse) throw Object.assign(new Error('play() failed because the user did not interact.'), { name: 'NotAllowedError' });
        audio.paused = false;
        audio.fire('playing');
      },
      pause: () => undefined,
      load: () => undefined,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
      fire: (type: string) => listeners.get(type)?.(),
    };
    return audio;
  }
  const message = (over: Partial<PlayAudioMessage> = {}): PlayAudioMessage => ({ type: 'play-audio', audio: WAV, sampleRate: 24_000, speechId: 'speech-1', tabId: 1, timeoutMs: 200, ...over });
  const context = (): ContextLike =>
    ({ state: 'running', destination: {}, resume: async () => undefined, createBuffer: () => ({ copyToChannel: () => undefined }), createBufferSource: () => ({ connect: () => undefined, disconnect: () => undefined, start: () => undefined, stop: () => undefined, onended: null }), close: async () => undefined }) as unknown as ContextLike;

  it('plays Google\'s WAV from a Blob URL at full volume, reports started on "playing" and ended on "ended", and revokes the URL', async () => {
    const audio = fakeAudio();
    const blobs: Blob[] = [];
    const revoked: string[] = [];
    const events: AudioEventMessage[] = [];
    const deps = { createContext: context, report: (event: AudioEventMessage) => events.push(event), createAudio: () => audio, createUrl: (blob: Blob) => (blobs.push(blob), 'blob:wav-1'), revokeUrl: (url: string) => revoked.push(url) };
    const reply = playAudio(message(), deps);
    audio.fire('canplay');                                         // play() is called only after canplay
    expect(await reply).toMatchObject({ event: 'started', detail: { via: 'audio-element', started: true } });
    expect(audio.played).toBe(1);
    expect(audio.volume).toBe(1);
    expect(audio.src).toBe('blob:wav-1');
    expect(blobs[0]?.type).toBe('audio/wav');
    expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(Uint8Array.from(atob(WAV), (c) => c.charCodeAt(0)));
    audio.fire('ended');
    expect(revoked).toEqual(['blob:wav-1']);
    expect(events).toEqual([{ type: 'audio-event', event: 'ended', speechId: 'speech-1', tabId: 1 }]);
  });

  it('keeps the browser\'s error when play() is refused, and then plays with Web Audio', async () => {
    const audio = fakeAudio(true);
    const deps = { createContext: context, report: () => undefined, createAudio: () => audio, createUrl: () => 'blob:wav-2', revokeUrl: () => undefined };
    const reply = playAudio(message(), deps);
    audio.fire('canplay');
    expect(await reply).toMatchObject({ event: 'started', detail: { via: 'web-audio', started: true, errorName: 'NotAllowedError', errorMessage: expect.stringContaining('play() failed') } });
    // The result then says that the browser's player failed and the backup played.
    const lines = voiceTraceLines({
      request: { ok: true, ms: 1, model: 'm', voice: 'v', bytes: 50 },
      playback: { ok: true, via: 'web-audio', started: true, ended: true, state: 'running', errorName: 'NotAllowedError', errorMessage: 'No click.', startMs: 5, playMs: 9 },
    });
    expect(lines).toContain('The browser player said NotAllowedError: No click.. So I tried my backup player.');
  });

  it('wraps raw PCM in a 24 kHz, 16-bit, mono WAV header, and keeps a good WAV as it came', () => {
    const bytes = Uint8Array.from(atob(WAV), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    expect(String.fromCharCode(...bytes.subarray(0, 4)) + String.fromCharCode(...bytes.subarray(8, 12))).toBe('RIFFWAVE');
    expect([view.getUint16(20, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true), view.getUint32(40, true)]).toEqual([1, 1, 24_000, 16, 6]);
    expect(bytes.length).toBe(50);
    expect(pcmOfReply(WAV, 'audio/wav')).toEqual({ audio: PCM, sampleRate: 24_000 });
    expect(speechWav(PCM, 'audio/L16;rate=24000')).toEqual({ audio: WAV, sampleRate: 24_000 });
    expect(speechWav(WAV, 'audio/wav')).toEqual({ audio: WAV, sampleRate: 24_000 });   // kept
    // A header whose sizes are wrong, as a streamed file has, gets a right one.
    const streamed = bytes.slice();
    new DataView(streamed.buffer).setUint32(40, 0xffffffff, true);
    expect(speechWav(btoa(String.fromCharCode(...streamed)), 'audio/wav')).toEqual({ audio: WAV, sampleRate: 24_000 });
  });
});

describe('why the natural voice failed', () => {
  it('writes the reason before the reply, clears it when the sound starts, and writes a wait that ran out', async () => {
    const failing = deps({ speak: async () => Promise.reject(cloudError('HTTP 503', { kind: 'http', code: 503 })) });
    const order: string[] = [];
    const write = failing.writeProblem;
    failing.writeProblem = async (problem) => {
      order.push('written');
      await write(problem);
    };
    const reply = await answerSpeak({ type: 'speak', text: 'Press "Next".', speechId: 'speech-1' }, TAB, failing);
    order.push('replied');
    expect(order).toEqual(['written', 'replied']);
    expect(reply).toEqual({ ok: false, problem: 'failed' });
    expect(failing.problems).toEqual([{ step: 'request', detail: 'HTTP 503', at: expect.any(Number) }]);
    expect(lastProblemText(failing.problems[0] as never)).toMatch(/^Last problem: step 1, the voice request: HTTP 503, at /);

    const working = deps();
    expect(await answerSpeak({ type: 'speak', text: 'Press "Next".', speechId: 'speech-2' }, TAB, working)).toEqual({ ok: true });
    expect(working.problems).toEqual([null]);
    await answerVoiceProblem({ type: 'voice-problem', step: 'wait' }, working);
    expect(working.problems.at(-1)).toEqual({ step: 'wait', detail: '', at: expect.any(Number) });
    expect(lastProblemText(null)).toBe(LAST_PROBLEM_NONE);
  });

  it('enables the button only with Gemini and a key, and shows the last problem under it', async () => {
    const fake = installChromeFake();
    await fake.storage.session.set({ lastVoiceProblem: { step: 'playback', detail: 'NotAllowedError: No click.', at: Date.now() } });
    const trace: VoiceTrace = { request: { ok: true, status: 200, ms: 2400, model: SPEECH_MODEL_ID, voice: SPEECH_VOICE_NAME, bytes: 2048 } };
    vi.spyOn(fake.runtime, 'sendMessage').mockResolvedValue({ ...trace, failed: { step: 'offscreen', detail: 'Error: Gone.' } });
    const part = voiceTestPart(document, DEFAULT_SETTINGS);
    document.body.append(part);
    const button = [...part.querySelectorAll('button')].find((node) => node.textContent === TRY_VOICE_LABEL) as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await fake.storage.local.set({ settings: CLOUD });
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    await vi.waitFor(() => expect(document.getElementById('last-voice-problem')?.textContent).toMatch(/step 3, the sound: NotAllowedError: No click\./));
    expect(part.querySelector('[role="status"]')).not.toBeNull();
    [...part.querySelectorAll('button')].find((node) => node.textContent === TRY_VOICE_LABEL)?.click();
    await vi.waitFor(() => expect(document.getElementById('try-voice-result')?.textContent).toContain('The Gemini voice failed at step 2, the sound page: Error: Gone.'));
    expect(document.body.textContent).not.toContain(KEY);
  });
});

describe('the text and the sound', () => {
  function local(): Speaker & { calls: string[] } {
    const calls: string[] = [];
    return { calls, speak: (text) => void calls.push(`speak:${text}`), stop: () => void calls.push('stop'), onSpeakingChange: () => undefined, dispose: () => undefined };
  }

  it('shows the text at once while the sound is still asked for, and starts the local voice only after the wait is written down', async () => {
    vi.useFakeTimers();
    const voice = local();
    let written: () => void = () => undefined;
    const requests: string[] = [];
    const remote: RemoteVoice = {
      request: (text) => (requests.push(text), new Promise(() => undefined)),
      stop: () => undefined,
      report: () => new Promise<void>((resolve) => (written = resolve)),
      onEnded: () => undefined,
    };
    const tree = buildOverlay(100);
    document.body.append(tree.host);
    const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
    const bubble = startBubble({
      overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined },
      link,
      help: helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' }),
      pageKey: () => 'k',
      speaker: createNaturalSpeaker({ local: voice, useCloud: () => true, localFallback: () => true, remote }),
      settings: { voiceOutput: true, summonShortcut: '' },
    });
    bubble.show({ kind: 'answer', text: 'Press "Next".', answeredBy: 'cloud' });
    // The text is on the page and the sound was asked for in the same turn, with no sound yet.
    expect(tree.regions.content.textContent).toContain('Press "Next".');
    expect(requests).toEqual(['Press "Next".']);
    await vi.advanceTimersByTimeAsync(NATURAL_VOICE_WAIT_MS);
    expect(voice.calls).not.toContain('speak:Press "Next".');        // the wait ran out, but the failure is not written yet
    written();
    await vi.advanceTimersByTimeAsync(0);
    expect(voice.calls.at(-1)).toBe('speak:Press "Next".');
    bubble.stop();
    tree.host.remove();
  });
});
