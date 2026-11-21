// @vitest-environment jsdom
// Checks task 24.6 with fakes only: no real Gemini call and no real audio. With Gemini chosen,
// every shown text is read by the natural voice, the waiting message is not read, a failure is
// silent unless the Caregiver allowed the computer's voice, and the service worker keeps clips
// of fixed sentences and warms the offer's clip without playing it.
// Criteria: 12.1, 12.2, 12.4, 12.5, 13.1.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClipCache, CLIP_CACHE_MAX } from '../../src/background/clip-cache.ts';
import { answerSpeak, answerWarmVoice, resetSpeech, type SpeakDeps } from '../../src/background/voice.ts';
import { NATURAL_VOICE_WAIT_MS, SLOW_WAIT_MS } from '../../src/shared/constants.ts';
import type { SpeakReply } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS, readSettings } from '../../src/shared/settings.ts';
import type { GuidanceStep } from '../../src/shared/types.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { createNaturalSpeaker, type RemoteVoice } from '../../src/ui/natural-speaker.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import type { Speaker } from '../../src/ui/speaker.ts';
import { OFFER_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';

const ON = { ...DEFAULT_SETTINGS, voiceOutput: true, modelLocation: 'cloud' as const, cloudApiKey: `AIza${'a'.repeat(35)}` };
const TAB = { tab: { id: 1 } as chrome.tabs.Tab };
const SPEECH = { audio: 'UklGRg==', sampleRate: 24_000, status: 200, bytes: 4 };
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function fakeLocal(): Speaker & { calls: string[] } {
  const listeners: ((speaking: boolean) => void)[] = [];
  const calls: string[] = [];
  return {
    calls,
    speak: (text) => void calls.push(`speak:${text}`),
    stop: () => void calls.push('stop'),
    onSpeakingChange: (listener) => void listeners.push(listener),
    dispose: () => undefined,
  };
}

function fakeRemote(): RemoteVoice & { requests: string[]; answers: ((reply: SpeakReply) => void)[]; reports: number } {
  const remote = {
    requests: [] as string[],
    answers: [] as ((reply: SpeakReply) => void)[],
    reports: 0,
    report: async () => void (remote.reports += 1),
    request: (text: string): Promise<SpeakReply> => {
      remote.requests.push(text);
      return new Promise((resolve) => remote.answers.push(resolve));
    },
    stop: () => undefined,
    onEnded: () => undefined,
  };
  return remote;
}

function makeBubble(speaker: Speaker | null): ReturnType<typeof startBubble> {
  const tree = buildOverlay(100);
  document.body.append(tree.host);
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  return startBubble({
    overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined },
    link,
    help: helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' }),
    pageKey: () => 'k',
    speaker,
    settings: { voiceOutput: true, summonShortcut: 'Alt+Shift+H' },
  });
}

function workerDeps(over: Partial<SpeakDeps> = {}): SpeakDeps {
  return {
    readSettings: async () => ON,
    speak: vi.fn(async () => SPEECH),
    ensureOffscreen: vi.fn(async () => ({ created: false, reasons: [] })),
    play: vi.fn(async () => ({ event: 'started' })),
    stopAudio: vi.fn(async () => undefined),
    tellTab: vi.fn(async () => undefined),
    writeProblem: vi.fn(async () => undefined),
    ...over,
  };
}

beforeEach(() => {
  resetSpeech();
  vi.useRealTimers();
});

describe('Gemini voice for every text', () => {
  it('sends every kind of shown text to the natural voice, and none to the local voice', () => {
    const local = fakeLocal();
    const remote = fakeRemote();
    const bubble = makeBubble(createNaturalSpeaker({ local, useCloud: () => true, remote }));
    const step = { selector: '#a', instruction: 'Click "Next".' } as GuidanceStep;
    bubble.show({ kind: 'offer' });
    bubble.show({ kind: 'summary', text: 'This page asks you to sign in.' });
    bubble.show({ kind: 'step', step });
    bubble.show({ kind: 'answer', text: 'Click "Pay".' });
    bubble.show({ kind: 'notice', text: 'I have no more steps for this page.', tryAgain: false });
    expect(remote.requests).toEqual([OFFER_MESSAGE, 'This page asks you to sign in.', 'Click "Next".', 'Click "Pay".', 'I have no more steps for this page.']);
    expect(local.calls.filter((call) => call.startsWith('speak:'))).toEqual([]);
    bubble.stop();
  });

  it('does not read the waiting message or "Still working on it."', () => {
    vi.useFakeTimers();
    const local = fakeLocal();
    const remote = fakeRemote();
    const bubble = makeBubble(createNaturalSpeaker({ local, useCloud: () => true, remote }));
    bubble.show({ kind: 'waiting' });
    vi.advanceTimersByTime(SLOW_WAIT_MS + 1);
    expect(remote.requests).toEqual([]);
    expect(local.calls.filter((call) => call.startsWith('speak:'))).toEqual([]);
    bubble.stop();
  });

  it('never puts the notes, the "Answered by" line, or settings text in the speech request', () => {
    const remote = fakeRemote();
    const bubble = makeBubble(createNaturalSpeaker({ local: fakeLocal(), useCloud: () => true, remote }));
    const step = { selector: '#a', instruction: 'Type your name.', safetyNote: 'Only type it on a site you trust.' } as GuidanceStep;
    bubble.show({ kind: 'step', step, hint: 'Your browser can fill this in for you.', answeredBy: 'local-fallback', cloudProblem: { kind: 'http', code: 503 } });
    bubble.show({ kind: 'notice', text: 'Gemini is busy right now. Ask again in a minute.', tryAgain: false, quiet: true });
    expect(remote.requests).toEqual(['Type your name. Only type it on a site you trust.']);
    bubble.stop();
  });
});

describe('when the natural voice fails', () => {
  it('is silent with the fallback off: no local voice, the reason is recorded, and the stop button goes', async () => {
    vi.useFakeTimers();
    const local = fakeLocal();
    const remote = fakeRemote();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, remote });
    const shown: boolean[] = [];
    speaker?.onSpeakingChange((speaking) => shown.push(speaking));
    speaker?.speak('First.');
    remote.answers[0]?.({ ok: false, problem: 'failed' });
    await settle();
    speaker?.speak('Second.');
    await vi.advanceTimersByTimeAsync(NATURAL_VOICE_WAIT_MS);
    expect(local.calls.filter((call) => call.startsWith('speak:'))).toEqual([]);
    expect(remote.reports).toBe(1);                                // the wait that ran out is written down
    expect(shown.at(-1)).toBe(false);
    // The service worker writes a failed request down before it answers.
    const deps = workerDeps({ speak: vi.fn(async () => Promise.reject(new Error('HTTP 500'))) });
    expect(await answerSpeak({ type: 'speak', text: 'First.', speechId: 'speech-1' }, TAB, deps)).toEqual({ ok: false, problem: 'failed' });
    expect(deps.writeProblem).toHaveBeenCalledWith(expect.objectContaining({ step: 'request' }));
  });

  it('reads once with the computer\'s voice with the fallback on, and always when Gemini is not chosen', async () => {
    const local = fakeLocal();
    const remote = fakeRemote();
    createNaturalSpeaker({ local, useCloud: () => true, localFallback: () => true, remote })?.speak('Press "Next".');
    remote.answers[0]?.({ ok: false, problem: 'failed' });
    await settle();
    expect(local.calls.filter((call) => call === 'speak:Press "Next".')).toHaveLength(1);
    const plain = fakeLocal();
    const none = fakeRemote();
    createNaturalSpeaker({ local: plain, useCloud: () => false, localFallback: () => false, remote: none })?.speak('Hello.');
    expect(plain.calls).toEqual(['speak:Hello.']);
    expect(none.requests).toEqual([]);
    expect(readSettings({}).localVoiceFallback).toBe(false);
  });
});

describe('kept clips', () => {
  it('plays a fixed sentence at once the second time, and keeps no page-dependent answer', async () => {
    const deps = workerDeps();
    const say = (text: string): Promise<SpeakReply> => answerSpeak({ type: 'speak', text, speechId: 'speech-1' }, TAB, deps);
    expect(await say(OFFER_MESSAGE)).toEqual({ ok: true });
    expect(await say(OFFER_MESSAGE)).toEqual({ ok: true });
    expect(deps.speak).toHaveBeenCalledTimes(1);
    expect(deps.play).toHaveBeenCalledTimes(2);
    await say('This page asks for your card.');
    await say('This page asks for your card.');
    expect(deps.speak).toHaveBeenCalledTimes(3);
  });

  it('keeps at most 30 clips and drops the oldest first', () => {
    expect(CLIP_CACHE_MAX).toBe(30);
    const cache = new ClipCache();
    for (let i = 0; i < 31; i++) cache.set(ClipCache.key('Voice', `Text ${i}`), SPEECH);
    expect(cache.size).toBe(30);
    expect(cache.get(ClipCache.key('Voice', 'Text 0'))).toBeUndefined();
    expect(cache.get(ClipCache.key('Voice', 'Text 1'))).toBe(SPEECH);
    expect(cache.get(ClipCache.key('Other', 'Text 1'))).toBeUndefined();   // the voice is part of the key
  });

  it('warms the offer\'s clip without playing it, and ignores other text and a muted setting', async () => {
    const deps = workerDeps();
    await answerWarmVoice({ type: 'warm-voice', text: 'Send this to Gemini.' }, deps);
    await answerWarmVoice({ type: 'warm-voice', text: OFFER_MESSAGE }, { ...deps, readSettings: async () => ({ ...ON, voiceOutput: false }) });
    expect(deps.speak).not.toHaveBeenCalled();
    await answerWarmVoice({ type: 'warm-voice', text: OFFER_MESSAGE }, deps);
    expect(deps.speak).toHaveBeenCalledTimes(1);
    expect(deps.ensureOffscreen).not.toHaveBeenCalled();
    expect(deps.play).not.toHaveBeenCalled();
    expect(deps.writeProblem).not.toHaveBeenCalled();
    await answerSpeak({ type: 'speak', text: OFFER_MESSAGE, speechId: 'speech-1' }, TAB, deps);
    expect(deps.speak).toHaveBeenCalledTimes(1);                   // the warm clip plays with no new request
    expect(deps.play).toHaveBeenCalledTimes(1);
  });
});
