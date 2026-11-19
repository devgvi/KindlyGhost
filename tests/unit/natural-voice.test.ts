// @vitest-environment jsdom
// Checks the natural voice (task 23.3) with fakes only: no real Gemini call and no real audio.
// The speech request, the setting gate, the fallback to the local voice on an error, a timeout,
// and a blocked play, the stop paths, and that two voices never talk at once.
// Criteria: 12.1, 12.2, 12.4, 12.5.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerSpeak } from '../../src/background/voice.ts';
import { buildSpeechRequest } from '../../src/helper/cloud-request.ts';
import { makeCloudSpeech } from '../../src/helper/cloud-run.ts';
import { SPEECH_STYLE } from '../../src/helper/text.ts';
import { SPEECH_MAX_CHARS, SPEECH_MODEL_ID, SPEECH_TIMEOUT_MS, SPEECH_VOICE_NAME } from '../../src/shared/constants.ts';
import type { SpeakReply } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { createNaturalSpeaker, type AudioPlayer, type Playback } from '../../src/ui/natural-speaker.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import type { Speaker } from '../../src/ui/speaker.ts';
import { BUTTON_LABELS } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';

const KEY = `AIza${'a'.repeat(35)}`;
const ON = { ...DEFAULT_SETTINGS, voiceOutput: true, modelLocation: 'cloud' as const, cloudApiKey: KEY };
const TAB = { tab: { id: 1 } as chrome.tabs.Tab };
const AUDIO: SpeakReply = { ok: true, audio: 'AAAA', sampleRate: 24_000 };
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

/** A player whose plays are written down, and blocked when `blocked` is set. */
function fakePlayer(blocked = false): AudioPlayer & { played: string[]; stopped: number } {
  const player = {
    played: [] as string[],
    stopped: 0,
    play: async (audio: string): Promise<Playback | null> => {
      if (blocked) return null;
      player.played.push(audio);
      return { stop: () => (player.stopped += 1), ended: new Promise(() => undefined) };
    },
    close: () => undefined,
  };
  return player;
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
    expect(await speak('Press "Sign in".', new AbortController().signal)).toEqual({ audio: btoa('\u0001\u0000\u0002\u0000'), sampleRate: 24_000 });
    expect(urls).toEqual([`https://example.test/${SPEECH_MODEL_ID}`]);
    expect(JSON.parse(bodies[0] ?? '{}')).toEqual(buildSpeechRequest('Press "Sign in".'));
    expect(bodies[0]).not.toContain(KEY);
  });
});

describe('the setting gate', () => {
  it('makes no speech call when "Read my words out loud" is off or Gemini is not chosen', async () => {
    const speak = vi.fn(async () => ({ audio: 'AAAA', sampleRate: 24_000 }));
    for (const settings of [{ ...ON, voiceOutput: false }, { ...ON, modelLocation: 'on-device' as const }, { ...ON, cloudApiKey: '' }]) {
      expect(await answerSpeak({ type: 'speak', text: 'Hello.' }, TAB, { readSettings: async () => settings, speak })).toEqual({ ok: false, problem: 'off' });
    }
    expect(speak).not.toHaveBeenCalled();
    expect(await answerSpeak({ type: 'speak', text: 'Hello.' }, TAB, { readSettings: async () => ON, speak })).toEqual({ ok: true, ...{ audio: 'AAAA', sampleRate: 24_000 } });
    expect(speak).toHaveBeenCalledWith('Hello.', expect.any(AbortSignal));

    // In the tab: Gemini not chosen, or text that is not an answer, goes to the local voice only.
    const request = vi.fn(async () => AUDIO);
    let cloud = false;
    const local = fakeLocal();
    const speaker = createNaturalSpeaker({ local, useCloud: () => cloud, request, player: fakePlayer() });
    speaker?.speak('An answer.', true);
    cloud = true;
    speaker?.speak('I am looking at this page now.');
    expect(request).not.toHaveBeenCalled();
    expect(local.calls).toEqual(['speak:An answer.', 'speak:I am looking at this page now.']);
  });
});

describe('the fallback to the local voice', () => {
  it('reads the text locally on an error reply, with nothing shown, and on a blocked play', async () => {
    const local = fakeLocal();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, request: async () => ({ ok: false, problem: 'failed' }), player: fakePlayer() });
    speaker?.speak('Press "Next".', true);
    await settle();
    expect(local.calls).toEqual(['stop', 'speak:Press "Next".']);

    const blockedLocal = fakeLocal();
    const blocked = createNaturalSpeaker({ local: blockedLocal, useCloud: () => true, request: async () => AUDIO, player: fakePlayer(true) });
    blocked?.speak('Press "Next".', true);
    await settle();
    expect(blockedLocal.calls).toEqual(['stop', 'speak:Press "Next".']);
  });

  it('reads the text locally after SPEECH_TIMEOUT_MS without audio, and drops the late audio', async () => {
    vi.useFakeTimers();
    let answer: (reply: SpeakReply) => void = () => undefined;
    const local = fakeLocal();
    const player = fakePlayer();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, request: () => new Promise((resolve) => (answer = resolve)), player });
    speaker?.speak('Press "Pay".', true);
    vi.advanceTimersByTime(SPEECH_TIMEOUT_MS - 1);
    expect(local.calls).toEqual(['stop']);
    vi.advanceTimersByTime(1);
    expect(local.calls).toEqual(['stop', 'speak:Press "Pay".']);
    answer(AUDIO);
    await settle();
    expect(player.played).toEqual([]);
  });
});

describe('the stop paths and one voice at a time', () => {
  it('stops the natural voice on a new text and on close, and never plays it over the local voice', async () => {
    const local = fakeLocal();
    const player = fakePlayer();
    const replies: ((reply: SpeakReply) => void)[] = [];
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, request: () => new Promise((resolve) => replies.push(resolve)), player });
    const { bubble, tree, stopButton } = makeBubble(speaker);

    bubble.show({ kind: 'summary', text: 'This page is for signing in.', answeredBy: 'cloud' });
    expect(stopButton()?.hidden).toBe(false);
    // A notice is not an answer, so the local voice reads it, and the first reply comes too late.
    bubble.show({ kind: 'notice', text: 'I have no more steps.', tryAgain: false });
    replies[0]?.(AUDIO);
    await settle();
    expect(player.played).toEqual([]);
    expect(local.calls.at(-1)).toBe('speak:I have no more steps.');

    bubble.show({ kind: 'answer', text: 'Press "Sign in" at the top.', answeredBy: 'cloud' });
    expect(local.calls.at(-1)).toBe('stop');                    // the local voice stops before the natural one plays
    replies[1]?.(AUDIO);
    await settle();
    expect(player.played).toEqual(['AAAA']);
    expect(replies).toHaveLength(2);                             // the "Answered by" line was never sent
    bubble.show(null);
    expect(player.stopped).toBe(1);
    expect(stopButton()?.hidden).toBe(true);
    bubble.stop();
    tree.host.remove();
  });

  it('stops on pagehide, the setting turned off, and the stop-speaking button, as the local voice does', async () => {
    const local = fakeLocal();
    const player = fakePlayer();
    const speaker = createNaturalSpeaker({ local, useCloud: () => true, request: async () => AUDIO, player });
    const { bubble, tree, stopButton } = makeBubble(speaker);
    const playAnswer = async (): Promise<void> => {
      bubble.show({ kind: 'answer', text: 'Press "Next".', answeredBy: 'cloud' });
      await settle();
    };
    await playAnswer();
    window.dispatchEvent(new Event('pagehide'));
    expect(player.stopped).toBe(1);
    await playAnswer();
    bubble.updateSettings({ voiceOutput: false, summonShortcut: '' });
    expect(player.stopped).toBe(2);
    bubble.updateSettings({ voiceOutput: true, summonShortcut: '' });
    await playAnswer();
    stopButton()?.click();
    expect(player.stopped).toBe(3);
    expect(player.played).toHaveLength(3);
    expect(local.calls).not.toContain('speak:Press "Next".');   // the local voice never read over it
    bubble.stop();
    tree.host.remove();
  });
});
