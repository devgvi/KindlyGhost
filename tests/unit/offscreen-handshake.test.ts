// @vitest-environment jsdom
// Checks that the sound page answers the service worker (task 24.8) with fakes only: who may
// send to the offscreen document, the ready handshake and the one retry, Chrome's own error text
// in the "Try the voice" record, and the always-shown button. No Gemini call and no real sound.
// Criteria: 12.1, 12.2, 2.7, 12.9.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerTestVoice, resetSpeech, type SpeakDeps } from '../../src/background/voice.ts';
import { ensureOffscreen, noteOffscreenReady, sendToOffscreen } from '../../src/helper/on-device.ts';
import { LAST_PROBLEM_NONE, TRY_VOICE_LABEL, TRY_VOICE_NEEDS_GEMINI } from '../../src/panel/text.ts';
import { lastProblemText, readVoiceProblem, voiceTestPart, voiceTraceLines } from '../../src/panel/voice-test.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { wavOfPcm } from '../../src/shared/pcm.ts';
import { installChromeFake } from '../support/chrome-fake.ts';

const GONE = 'Could not establish connection. Receiving end does not exist.';
const WAV = wavOfPcm({ audio: btoa('\u0001\u0000\u0002\u0000'), sampleRate: 24_000 });
const CLOUD = { ...DEFAULT_SETTINGS, voiceOutput: true, modelLocation: 'cloud' as const, cloudApiKey: `AIza${'k'.repeat(35)}` };

beforeEach(() => {
  vi.stubGlobal('chrome', {
    runtime: { id: 'kindly', getURL: (path: string) => `chrome-extension://kindly/${path}`, onMessage: { addListener: vi.fn() }, sendMessage: vi.fn(async () => undefined) },
  });
});

afterEach(() => {
  resetSpeech();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('who may send to the sound page', () => {
  it('accepts the service worker with no url, and refuses a tab and another extension', async () => {
    const { fromServiceWorker } = await import('../../src/offscreen/index.ts');
    expect(fromServiceWorker({ id: 'kindly' })).toBe(true);
    expect(fromServiceWorker({ id: 'kindly', origin: 'chrome-extension://kindly' })).toBe(true);
    expect(fromServiceWorker({ id: 'kindly', url: 'chrome-extension://kindly/background.js' })).toBe(true);
    expect(fromServiceWorker({ id: 'kindly', url: 'https://example.com/', tab: { id: 7 } as chrome.tabs.Tab })).toBe(false);
    expect(fromServiceWorker({ id: 'kindly', origin: 'https://example.com' })).toBe(false);
    expect(fromServiceWorker({ id: 'other', url: 'chrome-extension://kindly/background.js' })).toBe(false);
    expect(fromServiceWorker({ id: 'other' })).toBe(false);
  });
});

describe('the ready handshake and the retry', () => {
  it('waits for offscreen-ready after creating the document, and goes on after 2 seconds without it', async () => {
    vi.useFakeTimers();
    let open = false;
    const createDocument = vi.fn(async () => {
      open = true;
    });
    vi.stubGlobal('chrome', { offscreen: { hasDocument: async () => open, createDocument, closeDocument: async () => undefined } });
    let done = false;
    const first = ensureOffscreen('speak').then(() => (done = true));
    await vi.advanceTimersByTimeAsync(500);
    expect(createDocument).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);
    noteOffscreenReady();
    await first;
    expect(done).toBe(true);

    open = false;                                // a second document that never says it is ready
    done = false;
    const second = ensureOffscreen('record').then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1_900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    await second;
    expect(done).toBe(true);
  });

  it('sends once more after 300 ms when nobody was listening yet', async () => {
    vi.useFakeTimers();
    const sendMessage = vi.fn().mockRejectedValueOnce(new Error(GONE)).mockResolvedValueOnce({ event: 'started' });
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    const reply = sendToOffscreen({ type: 'play-audio' });
    await vi.advanceTimersByTimeAsync(299);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2);
    expect(await reply).toEqual({ event: 'started' });
    expect(sendMessage).toHaveBeenCalledTimes(2);
  });
});

describe('Chrome\'s own words in the "Try the voice" record', () => {
  function deps(play: SpeakDeps['play']): SpeakDeps & { problems: unknown[] } {
    const problems: unknown[] = [];
    return {
      problems,
      readSettings: async () => CLOUD,
      speak: async () => ({ audio: WAV, sampleRate: 24_000, status: 200, bytes: 50 }),
      ensureOffscreen: async () => ({ created: true, reasons: ['WORKERS'] }),
      play,
      stopAudio: async () => undefined,
      tellTab: async () => undefined,
      writeProblem: async (problem) => void problems.push(problem),
    };
  }

  it('carries the rejection message in the trace and in lastVoiceProblem, and shows it after the plain sentence', async () => {
    const run = deps(async () => Promise.reject(new Error(GONE)));
    const trace = await answerTestVoice(run);
    expect(trace.failed).toEqual({ step: 'playback', detail: 'NoReply', chrome: GONE });
    expect(run.problems[0]).toEqual({ step: 'playback', detail: 'NoReply', chrome: GONE, at: expect.any(Number) });
    const lines = voiceTraceLines(trace);
    expect(lines.at(-2)).toBe('The Gemini voice failed at step 3, the sound: the sound page did not answer.');
    expect(lines.at(-1)).toBe(`Chrome said: ${GONE}`);
    expect(lastProblemText(readVoiceProblem(run.problems[0]))).toMatch(/the sound page did not answer, at .* Chrome said: Could not establish/);

    const quiet = await answerTestVoice(deps(async () => undefined));
    expect(quiet.failed?.chrome).toBe('The reply was undefined.');
  });
});

describe('the button always shows', () => {
  it('is disabled, with a plain note, while Gemini is not chosen, and does nothing when pressed', () => {
    const fake = installChromeFake();
    const send = vi.spyOn(fake.runtime, 'sendMessage');
    const part = voiceTestPart(document, DEFAULT_SETTINGS);
    document.body.append(part);
    const button = [...part.querySelectorAll('button')].find((node) => node.textContent === TRY_VOICE_LABEL) as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(part.hidden || (part.firstElementChild as HTMLElement).hidden).toBe(false);
    const note = document.getElementById('try-voice-note') as HTMLElement;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe(TRY_VOICE_NEEDS_GEMINI);
    expect(button.getAttribute('aria-describedby')).toBe('try-voice-note');
    button.click();
    expect(send).not.toHaveBeenCalled();
    expect(document.getElementById('last-voice-problem')?.textContent).toBe(LAST_PROBLEM_NONE);
  });
});
