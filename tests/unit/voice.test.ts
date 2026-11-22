// @vitest-environment jsdom
// Checks "Ask by voice" (task 23.2) with fakes only: no real microphone and no real Gemini call.
// The setting gate, the microphone button's visibility, the recorder's limits and track stops,
// the transcription request, the heard words, and a refused microphone.
// Criteria: 2.7, 12.8, 12.9, 12.10.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerVoiceStart, resetVoice, voiceAllowed, type VoiceDeps } from '../../src/background/voice.ts';
import { makeCloudTranscriber } from '../../src/helper/cloud-run.ts';
import { TRANSCRIBE_INSTRUCTIONS } from '../../src/helper/text.ts';
import { record, stopRecording, type RecorderDeps } from '../../src/offscreen/recorder.ts';
import { aiSection } from '../../src/panel/ai.ts';
import { TALK_TO_ME_DENIED } from '../../src/panel/text.ts';
import { REDACTED_TEXT, VOICE_MAX_MS, VOICE_SILENCE_MS } from '../../src/shared/constants.ts';
import type { VoiceResult } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS, readSettings, talkToMeOn } from '../../src/shared/settings.ts';
import { startBubble, type BubbleSettings, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { BUTTON_LABELS, NOTHING_HEARD_MESSAGE, heardMessage } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import type { HelpRequester } from '../../src/watcher/help-request.ts';
import type { VoiceRequester } from '../../src/watcher/voice-request.ts';

const KEY = `AIza${'a'.repeat(35)}`;
const ON = { ...DEFAULT_SETTINGS, talkToMe: true, modelLocation: 'cloud' as const, cloudApiKey: KEY };
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('the setting gate', () => {
  beforeEach(() => resetVoice());

  it('is off by default, and needs Gemini and a key before the service worker records', async () => {
    expect(DEFAULT_SETTINGS.talkToMe).toBe(false);
    expect(readSettings({}).talkToMe).toBe(false);
    expect(talkToMeOn({ talkToMe: true, modelLocation: 'on-device' })).toBe(false);
    expect(voiceAllowed({ ...ON, cloudApiKey: '' })).toBe(false);
    expect(voiceAllowed(ON)).toBe(true);
    const send = vi.fn(async () => undefined);
    const deps: VoiceDeps = { readSettings: async () => ({ ...ON, modelLocation: 'on-device' }), ensureOffscreen: vi.fn(async () => undefined), send, transcribe: vi.fn() };
    expect(await answerVoiceStart({ tab: { id: 1 } as chrome.tabs.Tab }, deps)).toEqual({ ok: false, problem: 'off' });
    expect(send).not.toHaveBeenCalled();
  });

  it('records in the offscreen document opened to record, and cleans the heard words', async () => {
    const ensure = vi.fn(async () => undefined);
    const send = vi.fn(async () => ({ ok: true, audio: 'UklGRg==', mimeType: 'audio/webm' }));
    const transcribe = vi.fn(async () => '  My card is 4111 1111 1111 1111  ');
    const result = await answerVoiceStart({ tab: { id: 1 } as chrome.tabs.Tab }, { readSettings: async () => ON, ensureOffscreen: ensure, send, transcribe });
    expect(ensure).toHaveBeenCalledWith('record');
    expect(send).toHaveBeenCalledWith({ type: 'record-start', maxMs: VOICE_MAX_MS, silenceMs: VOICE_SILENCE_MS });
    expect(transcribe).toHaveBeenCalledWith('UklGRg==', 'audio/webm', expect.any(AbortSignal));
    expect(result).toEqual({ ok: true, text: `My card is ${REDACTED_TEXT}` });
  });
});

describe('the transcription request', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('holds the audio and the fixed instructions only, with the key in the header', async () => {
    const bodies: string[] = [];
    const headers: Record<string, string>[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      headers.push(init.headers as Record<string, string>);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"text":""}' }] } }] }), { status: 200 });
    });
    const transcribe = makeCloudTranscriber({ readKey: async () => KEY, url: (model) => `https://example.test/${model}` });
    expect(await transcribe('UklGRg==', 'audio/ogg', new AbortController().signal)).toBe('');
    const body = JSON.parse(bodies[0] ?? '{}');
    expect(body.systemInstruction).toEqual({ parts: [{ text: TRANSCRIBE_INSTRUCTIONS }] });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/ogg', data: 'UklGRg==' } }] }]);
    expect(body.generationConfig.responseJsonSchema).toEqual({ type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false });
    expect(bodies[0]).not.toContain(KEY);
    expect(headers[0]?.['x-goog-api-key']).toBe(KEY);
  });
});

describe('the offscreen recorder', () => {
  let stops: number;
  let level: number;
  let recorderStopped: boolean;
  function fakes(denied?: string): RecorderDeps {
    return {
      getUserMedia: async () => {
        if (denied !== undefined) throw new DOMException('No', denied);
        return { getTracks: () => [{ stop: () => (stops += 1) }, { stop: () => (stops += 1) }] };
      },
      createRecorder: () => {
        const recorder = {
          mimeType: 'audio/webm;codecs=opus',
          ondataavailable: null as ((event: { data: Blob }) => void) | null,
          onstop: null as (() => void) | null,
          onerror: null,
          start: () => undefined,
          stop: () => {
            recorderStopped = true;
            recorder.ondataavailable?.({ data: new Blob(['voice']) });
            recorder.onstop?.();
          },
        };
        return recorder;
      },
      meter: () => ({ level: () => level, close: () => undefined }),
    };
  }
  beforeEach(() => {
    vi.useFakeTimers();
    stops = 0;
    level = 0.5;
    recorderStopped = false;
  });
  afterEach(() => vi.useRealTimers());

  it('stops after 2 seconds of silence, with every track stopped, and returns the audio once', async () => {
    level = 0;
    const done = record({ type: 'record-start', maxMs: VOICE_MAX_MS, silenceMs: VOICE_SILENCE_MS }, fakes());
    await vi.advanceTimersByTimeAsync(VOICE_SILENCE_MS - 200);
    expect(recorderStopped).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(recorderStopped).toBe(true);
    expect(stops).toBe(2);
    expect(await done).toEqual({ ok: true, audio: btoa('voice'), mimeType: 'audio/webm' });
  });

  it('stops at 15 seconds while the User keeps talking, and at once on a second press', async () => {
    const long = record({ type: 'record-start', maxMs: 60_000, silenceMs: VOICE_SILENCE_MS }, fakes());
    await vi.advanceTimersByTimeAsync(VOICE_MAX_MS - 100);
    expect(recorderStopped).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect((await long).ok).toBe(true);
    expect(stops).toBe(2);
    recorderStopped = false;
    const pressed = record({ type: 'record-start', maxMs: VOICE_MAX_MS, silenceMs: VOICE_SILENCE_MS }, fakes());
    await vi.advanceTimersByTimeAsync(500);
    stopRecording();
    expect(recorderStopped).toBe(true);
    expect((await pressed).ok).toBe(true);
    expect(stops).toBe(4);
  });

  it('reports a missing microphone grant plainly', async () => {
    expect(await record({ type: 'record-start', maxMs: VOICE_MAX_MS, silenceMs: VOICE_SILENCE_MS }, fakes('NotAllowedError'))).toEqual({ ok: false, error: 'no-permission' });
  });
});

describe('the microphone button in the Speech_Bubble', () => {
  let regions: OverlayRegions;
  let bubble: SpeechBubble;
  let questions: string[];
  let listen: (result: VoiceResult) => void;
  let voice: VoiceRequester;
  let stopSpy: ReturnType<typeof vi.fn<() => void>>;
  let cancelSpy: ReturnType<typeof vi.fn<() => void>>;
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const labels = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
  const press = (label: string): void => [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label)?.click();
  function open(settings: BubbleSettings): void {
    const tree = buildOverlay(100);
    regions = tree.regions;
    document.body.append(tree.host);
    questions = [];
    const help: HelpRequester = {
      requestHelp: () => new Promise(() => undefined),
      askQuestion: async (question) => {
        questions.push(question);
        return 'failed';
      },
      requestSafety: () => new Promise(() => undefined),
      cancel: () => undefined,
    };
    stopSpy = vi.fn<() => void>();
    cancelSpy = vi.fn<() => void>();
    voice = { listen: () => new Promise((resolve) => (listen = resolve)), stop: () => stopSpy(), cancel: () => cancelSpy() };
    bubble = startBubble({ overlay: { regions, root: tree.root, setGhost: () => undefined }, link, help, pageKey: () => 'k', settings, voice });
    bubble.show({ kind: 'summary', text: 'This page is for paying.' });
  }
  const on: BubbleSettings = { voiceOutput: false, summonShortcut: '', talkToMe: true, modelLocation: 'cloud' };
  afterEach(() => {
    bubble.stop();
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it('shows only with "Talk to me" on and Gemini chosen, and goes when a Scam_Warning card shows', async () => {
    open({ ...on, talkToMe: false });
    expect(labels()).not.toContain(BUTTON_LABELS.talk);
    bubble.updateSettings({ ...on, modelLocation: 'on-device' });
    bubble.show({ kind: 'summary', text: 'This page is for paying.' });
    expect(labels()).not.toContain(BUTTON_LABELS.talk);
    bubble.updateSettings(on);
    bubble.show({ kind: 'summary', text: 'This page is for paying.' });
    expect(labels()).toContain(BUTTON_LABELS.talk);
    regions.warnings.append(document.createElement('div'));
    await settle();
    expect(labels()).not.toContain(BUTTON_LABELS.talk);
  });

  it('listens with a stop button and a status line, and says calmly when it heard no words', async () => {
    open(on);
    press(BUTTON_LABELS.talk);
    expect(bubble.state).toEqual({ kind: 'listening' });
    expect(labels()).toContain(BUTTON_LABELS.stopListening);
    expect(regions.status.textContent).toMatch(/listening/);
    press(BUTTON_LABELS.stopListening);
    expect(stopSpy).toHaveBeenCalled();
    listen({ ok: true, text: '' });
    await settle();
    expect(bubble.state).toMatchObject({ kind: 'notice', text: NOTHING_HEARD_MESSAGE });
  });

  it('sends the heard words after 1.5 seconds, or lets the User stop, fix, and send them', async () => {
    vi.useFakeTimers();
    open(on);
    press(BUTTON_LABELS.talk);
    listen({ ok: true, text: 'Where do I pay' });
    await settle();
    expect(regions.content.textContent).toContain(heardMessage('Where do I pay'));
    await vi.advanceTimersByTimeAsync(1_600);
    expect(questions).toEqual(['Where do I pay']);
    bubble.show({ kind: 'summary', text: 'This page is for paying.' });
    press(BUTTON_LABELS.talk);
    listen({ ok: true, text: 'Where do I pey' });
    await settle();
    press(BUTTON_LABELS.dontSend);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(questions).toHaveLength(1);
    const box = regions.content.querySelector('input') as HTMLInputElement;
    box.value = 'Where do I pay now';
    press(BUTTON_LABELS.send);
    await settle();
    expect(questions).toEqual(['Where do I pay', 'Where do I pay now']);
    // A close while listening cancels the recording, so it goes to no one.
    press(BUTTON_LABELS.talk);
    press(BUTTON_LABELS.close);
    expect(cancelSpy).toHaveBeenCalled();
  });
});

/** The page shows "Talk to me" apart from the AI helper section (task 27.2), so a test holds both in one box. */
const withTalk = ({ section, talk }: ReturnType<typeof aiSection>): HTMLElement => {
  const box = document.createElement('div');
  box.append(talk, section);
  return box;
};
describe('the "Talk to me" checkbox on the settings page', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'mediaDevices');
    document.body.replaceChildren();
  });
  const section = (persist = vi.fn()) => {
    const node = withTalk(aiSection(document, { ...ON }, document.createElement('p'), persist));
    document.body.append(node);
    return { box: node.querySelector('#setting-talkToMe') as HTMLInputElement, node, persist };
  };

  it('is disabled without Gemini, and a refused microphone keeps it off with a calm message', async () => {
    const off = withTalk(aiSection(document, { ...ON, modelLocation: 'on-device' }, document.createElement('p'), vi.fn()));
    expect((off.querySelector('#setting-talkToMe') as HTMLInputElement).disabled).toBe(true);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => Promise.reject(new DOMException('No', 'NotAllowedError')) } });
    const { box, node, persist } = section();
    box.checked = false;
    box.click();
    await settle();
    expect(box.checked).toBe(false);
    expect(node.querySelector('#setting-talkToMe-message')?.textContent).toBe(TALK_TO_ME_DENIED);
    expect(persist).not.toHaveBeenCalled();
  });

  it('asks for the microphone on this page, stops every track at once, and saves the setting', async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop }] }));
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    const { box, persist } = section();
    box.checked = false;
    box.click();
    await settle();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(box.checked).toBe(true);
    const change = persist.mock.calls[0]?.[0] as (current: typeof ON) => typeof ON;
    expect(change({ ...ON, talkToMe: false }).talkToMe).toBe(true);
  });
});
