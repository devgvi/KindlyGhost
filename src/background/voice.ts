// Voice questions in the service worker (task 23.2; 12.8 to 12.10). A tab's voice-start comes
// from the User's press of the microphone button. The service worker records only while
// "Talk to me" is on, Gemini is chosen, and a key is saved, one tab at a time. It asks the
// offscreen document to record, sends the audio to Gemini once with the fixed transcription
// instructions, and drops it. The tab gets the heard words, cleaned by cleanQuestion(), and
// never the audio.
import { cloudSpeak, cloudTranscribe } from '../helper/cloud.ts';
import { speechText } from '../helper/cloud-request.ts';
import { ensureOffscreen, type OffscreenUse } from '../helper/on-device.ts';
import { CLOUD_TIMEOUT_MS, SPEECH_TIMEOUT_MS, VOICE_MAX_MS, VOICE_SILENCE_MS } from '../shared/constants.ts';
import type { RecordReply, RecordStartMessage, RecordStopMessage, SpeakMessage, SpeakReply, VoiceResult } from '../shared/messages.ts';
import type { Pcm } from '../shared/pcm.ts';
import { cleanQuestion } from '../shared/redact.ts';
import { readSettings, talkToMeOn } from '../shared/settings.ts';
import { readLocal } from './storage.ts';

export interface VoiceDeps {
  readSettings: () => Promise<unknown>;
  ensureOffscreen: (use: OffscreenUse) => Promise<void>;
  send: (message: RecordStartMessage | RecordStopMessage) => Promise<unknown>;
  transcribe: (audio: string, mimeType: string, signal: AbortSignal) => Promise<string>;
}

const REAL: VoiceDeps = {
  readSettings: async () => (await readLocal('settings')).settings,
  ensureOffscreen,
  send: (message) => chrome.runtime.sendMessage(message),
  transcribe: cloudTranscribe,
};

/** The tab whose recording runs now, or null. */
let recordingTab: number | null = null;
/** Whether the running recording was cancelled, so its audio goes to no one. */
let cancelled = false;

/** Whether the saved settings allow a voice question: "Talk to me" on, Gemini chosen, and a key saved. */
export function voiceAllowed(raw: unknown): boolean {
  const settings = readSettings(raw);
  return talkToMeOn(settings) && settings.cloudApiKey !== '';
}

function recordReplyOf(reply: unknown): RecordReply {
  if (typeof reply !== 'object' || reply === null) return { ok: false, error: 'failed' };
  const value = reply as Record<string, unknown>;
  if (value.ok === true && typeof value.audio === 'string' && typeof value.mimeType === 'string') {
    return { ok: true, audio: value.audio, mimeType: value.mimeType };
  }
  return { ok: false, error: value.error === 'no-permission' || value.error === 'busy' ? value.error : 'failed' };
}

/** Answers a tab's voice-start: records, then writes down what was said. */
export async function answerVoiceStart(sender: chrome.runtime.MessageSender, deps: VoiceDeps = REAL): Promise<VoiceResult> {
  const tabId = sender.tab?.id;
  if (tabId === undefined) return { ok: false, problem: 'failed' };
  if (!voiceAllowed(await deps.readSettings())) return { ok: false, problem: 'off' };
  if (recordingTab !== null) return { ok: false, problem: 'busy' };
  recordingTab = tabId;
  cancelled = false;
  let reply: RecordReply;
  try {
    await deps.ensureOffscreen('record');
    reply = recordReplyOf(await deps.send({ type: 'record-start', maxMs: VOICE_MAX_MS, silenceMs: VOICE_SILENCE_MS }));
  } catch {
    reply = { ok: false, error: 'failed' };
  } finally {
    recordingTab = null;
  }
  if (!reply.ok) return { ok: false, problem: reply.error };
  if (cancelled) return { ok: false, problem: 'failed' };
  try {
    // The audio is in this request only, and goes out of scope with it.
    const text = await deps.transcribe(reply.audio, reply.mimeType, AbortSignal.timeout(CLOUD_TIMEOUT_MS));
    return { ok: true, text: cleanQuestion(text) };
  } catch {
    return { ok: false, problem: 'failed' };
  }
}

/**
 * Stops the recording for a tab's voice-stop, or for a closed tab (cancel). Another tab's
 * recording goes on. A cancelled recording is never sent to Gemini.
 */
export async function stopVoiceForTab(tabId: number | undefined, cancel: boolean, deps: Pick<VoiceDeps, 'send'> = REAL): Promise<void> {
  if (tabId === undefined || tabId !== recordingTab) return;
  if (cancel) cancelled = true;
  await deps.send({ type: 'record-stop' }).catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------
// The natural voice (task 23.3; 12.1, 12.2). A tab's speak message carries one shown answer.
// The service worker asks Gemini's speech model once, with the saved key, for at most
// SPEECH_TIMEOUT_MS, and replies with raw PCM. On any problem the reply says so, and the tab
// reads the text with a local voice.

export interface SpeakDeps {
  readSettings: () => Promise<unknown>;
  speak: (text: string, signal: AbortSignal) => Promise<Pcm>;
}

const REAL_SPEAK: SpeakDeps = { readSettings: REAL.readSettings, speak: cloudSpeak };

/** Whether the saved settings allow the natural voice: "Read my words out loud" on, Gemini chosen, and a key saved. */
export function speechAllowed(raw: unknown): boolean {
  const settings = readSettings(raw);
  return settings.voiceOutput && settings.modelLocation === 'cloud' && settings.cloudApiKey !== '';
}

/** Answers a tab's speak message with the answer read aloud, or with why there is no audio. */
export async function answerSpeak(message: SpeakMessage, sender: chrome.runtime.MessageSender, deps: SpeakDeps = REAL_SPEAK): Promise<SpeakReply> {
  if (sender.tab?.id === undefined || typeof message.text !== 'string') return { ok: false, problem: 'failed' };
  if (!speechAllowed(await deps.readSettings())) return { ok: false, problem: 'off' };
  const text = speechText(message.text);
  if (text === '') return { ok: false, problem: 'failed' };
  try {
    const { audio, sampleRate } = await deps.speak(text, AbortSignal.timeout(SPEECH_TIMEOUT_MS));
    return { ok: true, audio, sampleRate };
  } catch {
    return { ok: false, problem: 'failed' };
  }
}

/** Forgets the recording tab. For tests. */
export function resetVoice(): void {
  recordingTab = null;
  cancelled = false;
}
