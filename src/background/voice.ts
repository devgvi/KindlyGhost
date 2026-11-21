// Voice questions in the service worker (task 23.2; 12.8 to 12.10). A tab's voice-start comes
// from the User's press of the microphone button. The service worker records only while
// "Talk to me" is on, Gemini is chosen, and a key is saved, one tab at a time. It asks the
// offscreen document to record, sends the audio to Gemini once with the fixed transcription
// instructions, and drops it. The tab gets the heard words, cleaned by cleanQuestion(), and
// never the audio.
import { cloudSpeak, cloudTranscribe } from '../helper/cloud.ts';
import { tidySaid } from '../helper/cloud-problem.ts';
import { speechText } from '../helper/cloud-request.ts';
import type { SpeechResult } from '../helper/cloud-run.ts';
import { ensureOffscreen, ensureOffscreenInfo, OFFSCREEN_PATH, sendToOffscreen, type OffscreenInfo, type OffscreenUse } from '../helper/on-device.ts';
import {
  CLOUD_TIMEOUT_MS,
  PLAYBACK_START_MS,
  SPEECH_MODEL_ID,
  SPEECH_TIMEOUT_MS,
  SPEECH_VOICE_NAME,
  VOICE_MAX_MS,
  VOICE_SILENCE_MS,
  VOICE_TEST_END_MS,
  VOICE_TEST_SENTENCE,
} from '../shared/constants.ts';
import type {
  AudioEventMessage,
  PlayAudioMessage,
  PlayDetail,
  RecordReply,
  RecordStartMessage,
  RecordStopMessage,
  SpeakMessage,
  SpeakReply,
  SpeechEndedMessage,
  StopAudioMessage,
  VoiceProblem,
  VoiceProblemMessage,
  VoiceResult,
  VoiceTrace,
  WarmVoiceMessage,
} from '../shared/messages.ts';
import { cleanQuestion } from '../shared/redact.ts';
import { readSettings, talkToMeOn } from '../shared/settings.ts';
import {
  COPIED_MESSAGE,
  COPY_FAILED_MESSAGE,
  COULD_NOT_READ_MESSAGE,
  MARKED_ON_PAGE,
  NO_MICROPHONE_MESSAGE,
  NO_MORE_STEPS_MESSAGE,
  NO_STEP_MESSAGE,
  NOTHING_HEARD_MESSAGE,
  OFFER_MESSAGE,
  QUESTION_BUSY_MESSAGE,
  QUESTION_FAILED_MESSAGE,
  VOICE_BUSY_MESSAGE,
  VOICE_FAILED_MESSAGE,
  VOICE_OFF_MESSAGE,
  VOICE_WARNING_MESSAGE,
} from '../ui/text.ts';
import { ClipCache } from './clip-cache.ts';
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
  send: sendToOffscreen,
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
// The natural voice (task 23.3, 24.1, 24.4; 12.1, 12.2). A tab's speak message carries one shown
// answer. The service worker asks Gemini's speech model once, with the saved key, for at most
// SPEECH_TIMEOUT_MS, and has the offscreen document play the WAV file, which needs no click on
// the Page. The offscreen document opens while Gemini works, so the two waits overlap. The reply
// to the tab comes when the sound has started, and the tab never gets the audio. On any problem
// the service worker writes down why (`lastVoiceProblem`) before the reply says so, and the tab
// then reads the text with a local voice only if the Caregiver allowed it (`localVoiceFallback`,
// task 24.6). Every shown text is read this way, not only answers. The audio of fixed sentences
// (the offer, the notices) is kept in memory (ClipCache, up to 30), and a warm-voice message
// fetches the offer's audio early without playing it. Each tab has at most one reading: a newer text, a
// stop-speech, or a closed tab ends the one before. The "Try the voice" button in the settings
// page runs the very same steps (runSpeech) with a fixed sentence.

export interface SpeakDeps {
  readSettings: () => Promise<unknown>;
  speak: (text: string, signal: AbortSignal) => Promise<SpeechResult>;
  ensureOffscreen: (use: OffscreenUse) => Promise<OffscreenInfo>;
  /** Sends play-audio to the offscreen document, and gives its reply. */
  play: (message: PlayAudioMessage) => Promise<unknown>;
  stopAudio: (tabId: number) => Promise<unknown>;
  tellTab: (tabId: number, message: SpeechEndedMessage) => Promise<unknown>;
  /** Writes down why the natural voice failed last, or with null that it works. */
  writeProblem: (problem: VoiceProblem | null) => Promise<void>;
}

/** The sentences that never change, whatever the Page says. Only these are kept as clips, and only these may be warmed. */
const FIXED_TEXTS: ReadonlySet<string> = new Set([
  OFFER_MESSAGE,
  COULD_NOT_READ_MESSAGE,
  NO_STEP_MESSAGE,
  NO_MORE_STEPS_MESSAGE,
  QUESTION_FAILED_MESSAGE,
  QUESTION_BUSY_MESSAGE,
  MARKED_ON_PAGE,
  NOTHING_HEARD_MESSAGE,
  VOICE_FAILED_MESSAGE,
  NO_MICROPHONE_MESSAGE,
  VOICE_OFF_MESSAGE,
  VOICE_BUSY_MESSAGE,
  VOICE_WARNING_MESSAGE,
  COPIED_MESSAGE,
  COPY_FAILED_MESSAGE,
]);

/** The generated audio of fixed sentences. It goes when the service worker restarts. */
const clips = new ClipCache();
/** Fixed sentences whose speech request runs now, so a second ask waits for it and sends no second request. */
const pending = new Map<string, Promise<SpeechResult>>();

/**
 * The speech for a text: a kept clip for a fixed sentence, or one speech request. A fixed
 * sentence's clip is kept for the next time. A page-dependent text is never kept here (the
 * answer cache keeps those answers). A request that a warm-voice message started is joined, not repeated.
 */
async function speechFor(text: string, deps: Pick<SpeakDeps, 'speak'>): Promise<SpeechResult> {
  if (!FIXED_TEXTS.has(text)) return deps.speak(text, AbortSignal.timeout(SPEECH_TIMEOUT_MS));
  const key = ClipCache.key(SPEECH_VOICE_NAME, text);
  const kept = clips.get(key);
  if (kept !== undefined) return kept;
  const running = pending.get(key);
  if (running !== undefined) {
    try {
      return await running;
    } catch {
      // The early request failed, so this one asks again.
    }
  }
  const request = deps.speak(text, AbortSignal.timeout(SPEECH_TIMEOUT_MS));
  pending.set(key, request);
  try {
    const clip = await request;
    clips.set(key, clip);
    return clip;
  } finally {
    if (pending.get(key) === request) pending.delete(key);
  }
}

const REAL_SPEAK: SpeakDeps = {
  readSettings: REAL.readSettings,
  speak: cloudSpeak,
  ensureOffscreen: ensureOffscreenInfo,
  play: sendToOffscreen,
  stopAudio: (tabId) => chrome.runtime.sendMessage({ type: 'stop-audio', tabId } satisfies StopAudioMessage),
  tellTab: (tabId, message) => chrome.tabs.sendMessage(tabId, message),
  writeProblem: async (problem) => {
    if (problem === null) await chrome.storage.session.remove('lastVoiceProblem');
    else await chrome.storage.session.set({ lastVoiceProblem: problem });
  },
};

/** The newest speechId that each tab asked for, until its sound ends or is stopped. */
const wanted = new Map<number, string>();

/** Whether the saved settings allow the natural voice: "Read my words out loud" on, Gemini chosen, and a key saved. */
export function speechAllowed(raw: unknown): boolean {
  const settings = readSettings(raw);
  return settings.voiceOutput && settings.modelLocation === 'cloud' && settings.cloudApiKey !== '';
}

/** The name of an error and its message, in one line with no key. */
function describeError(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'Error';
  const { name, message } = error as { name?: unknown; message?: unknown };
  const label = typeof name === 'string' && name !== '' ? name : 'Error';
  // A cloud error's message is the whole reason, such as "HTTP 404", and its name is only "CloudError".
  if (label === 'CloudError' && typeof message === 'string') return tidySaid(message, '');
  return tidySaid(typeof message === 'string' && message !== '' ? `${label}: ${message}` : label, '');
}

/** The note for a send that got an `undefined` reply and no error. */
const NO_REPLY_NOTE = 'The reply was undefined.';

/** The message of an error, on one line with no key, or the name when it has none. */
function errorText(error: unknown): string {
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : error;
  return tidySaid(typeof message === 'string' && message !== '' ? message : describeError(error), '');
}

/** What the offscreen document said about the sound, with every field checked. Anything else counts as no reply. */
function playbackOf(reply: unknown): { event: 'started' | 'error' | 'none'; detail: PlayDetail } {
  const none: PlayDetail = { via: 'none', started: false, ended: false, state: '', startMs: 0, playMs: 0, errorName: 'NoReply' };
  if (typeof reply !== 'object' || reply === null) return { event: 'none', detail: none };
  const value = reply as { event?: unknown; detail?: unknown };
  const event = value.event === 'started' ? 'started' : 'error';
  const raw = (typeof value.detail === 'object' && value.detail !== null ? value.detail : {}) as Record<string, unknown>;
  const text = (field: unknown): string | undefined => (typeof field === 'string' ? tidySaid(field, '') : undefined);
  const count = (field: unknown): number => (typeof field === 'number' && Number.isFinite(field) ? Math.max(0, Math.round(field)) : 0);
  const via = raw.via === 'audio-element' || raw.via === 'web-audio' ? raw.via : 'none';
  const errorName = text(raw.errorName);
  const errorMessage = text(raw.errorMessage);
  return {
    event,
    detail: {
      via,
      started: event === 'started',
      ended: raw.ended === true,
      state: text(raw.state) ?? '',
      startMs: count(raw.startMs),
      playMs: count(raw.playMs),
      ...(errorName === undefined ? (event === 'error' && raw.started !== true ? { errorName: 'NoReply' } : {}) : { errorName }),
      ...(errorMessage === undefined || errorMessage === '' ? {} : { errorMessage }),
    },
  };
}

interface SpeechRun {
  speechId: string;
  tabId: number;
  /** For the test: wait this long for the end of the sound. */
  untilEndMs?: number;
  /** Whether this reading is still the one that its tab wants. */
  stillWanted: () => boolean;
}

/**
 * The three steps of one reading, in order: the speech request, the offscreen document, and the
 * playing. The offscreen document opens while the request runs. The trace holds what each step
 * did, and `failed` names the first one that broke. `stopped` is set when a newer reading or a
 * stop ended this one, which is no failure.
 */
async function runSpeech(text: string, run: SpeechRun, deps: SpeakDeps): Promise<VoiceTrace> {
  const began = Date.now();
  const opening = deps.ensureOffscreen('speak').then(
    (info) => ({ info }),
    (error: unknown) => ({ error }),
  );
  const trace: VoiceTrace = { request: { ok: false, ms: 0, model: SPEECH_MODEL_ID, voice: SPEECH_VOICE_NAME, bytes: 0 } };
  let speech: SpeechResult;
  try {
    speech = await speechFor(text, deps);
    trace.request = { ...trace.request, ok: true, status: speech.status, ms: Date.now() - began, bytes: speech.bytes };
  } catch (error) {
    const detail = describeError(error);
    const code = (error as { problem?: { kind?: unknown; code?: unknown } } | null)?.problem;
    trace.request = { ...trace.request, ms: Date.now() - began, error: detail, ...(code?.kind === 'http' && typeof code.code === 'number' ? { status: code.code } : {}) };
    trace.failed = { step: 'request', detail };
    return trace;
  }
  const opened = await opening;
  if ('error' in opened) {
    const detail = describeError(opened.error);
    trace.offscreen = { ok: false, created: false, reasons: [], error: detail };
    trace.failed = { step: 'offscreen', detail };
    return trace;
  }
  trace.offscreen = { ok: true, created: opened.info.created, reasons: opened.info.reasons };
  if (!run.stillWanted()) return { ...trace, stopped: true };
  const message: PlayAudioMessage = {
    type: 'play-audio',
    audio: speech.audio,
    sampleRate: speech.sampleRate,
    speechId: run.speechId,
    tabId: run.tabId,
    timeoutMs: PLAYBACK_START_MS,
    ...(run.untilEndMs === undefined ? {} : { untilEndMs: run.untilEndMs }),
  };
  // What Chrome said about the last send that got no answer, word for word (task 24.8).
  let chromeSaid: string | undefined;
  const send = async (): Promise<unknown> => {
    try {
      const answer = await deps.play(message);
      chromeSaid = answer === undefined ? NO_REPLY_NOTE : undefined;
      return answer;
    } catch (error) {
      chromeSaid = errorText(error);
      return undefined;
    }
  };
  let reply = await send();
  if (reply === undefined) {
    // Chrome closes a document that has the AUDIO_PLAYBACK reason after 30 seconds without sound,
    // so one more try opens it again.
    try {
      const again = await deps.ensureOffscreen('speak');
      trace.offscreen = { ok: true, created: trace.offscreen.created || again.created, reasons: again.reasons.length > 0 ? again.reasons : trace.offscreen.reasons };
    } catch (error) {
      const detail = describeError(error);
      trace.offscreen = { ok: false, created: false, reasons: [], error: detail };
      trace.failed = { step: 'offscreen', detail };
      return trace;
    }
    if (!run.stillWanted()) return { ...trace, stopped: true };
    reply = await send();
  }
  const { event, detail } = playbackOf(reply);
  const ok = event === 'started' && detail.started && (run.untilEndMs === undefined || detail.ended);
  trace.playback = { ok, ...detail };
  if (!ok) {
    const said = detail.errorName === undefined ? 'NotEnded' : detail.errorMessage === undefined ? detail.errorName : `${detail.errorName}: ${detail.errorMessage}`;
    trace.failed = { step: 'playback', detail: said, ...(event === 'none' && chromeSaid !== undefined ? { chrome: chromeSaid } : {}) };
  }
  return trace;
}

/** Writes down the failure of a trace, or clears the last one when the voice worked. Never throws. */
async function recordTrace(trace: VoiceTrace, deps: Pick<SpeakDeps, 'writeProblem'>): Promise<void> {
  const problem: VoiceProblem | null =
    trace.failed === undefined ? null : { step: trace.failed.step, detail: trace.failed.detail, ...(trace.failed.chrome === undefined ? {} : { chrome: trace.failed.chrome }), at: Date.now() };
  await deps.writeProblem(problem).catch(() => undefined);
}

/** Answers a tab's speak message with the answer read aloud, or with why there is no sound. */
export async function answerSpeak(message: SpeakMessage, sender: chrome.runtime.MessageSender, deps: SpeakDeps = REAL_SPEAK): Promise<SpeakReply> {
  const tabId = sender.tab?.id;
  if (tabId === undefined || typeof message.text !== 'string' || typeof message.speechId !== 'string' || message.speechId === '') {
    return { ok: false, problem: 'failed' };
  }
  const { speechId } = message;
  wanted.set(tabId, speechId);
  const current = (): boolean => wanted.get(tabId) === speechId;
  const settings = await deps.readSettings();
  // "Read my words out loud" off means silence, so the tab must not read with its own voice either.
  if (!readSettings(settings).voiceOutput) return { ok: false, problem: 'muted' };
  if (!speechAllowed(settings)) return { ok: false, problem: 'off' };
  const text = speechText(message.text);
  if (text === '') return { ok: false, problem: 'failed' };
  try {
    const trace = await runSpeech(text, { speechId, tabId, stillWanted: current }, deps);
    if (trace.stopped === true || !current()) {
      // A stop that came while the sound started wins.
      if (trace.stopped !== true) await deps.stopAudio(tabId).catch(() => undefined);
      return { ok: false, problem: 'failed' };
    }
    // The failure is written down before the reply, and the tab reads with its own voice only after the reply.
    await recordTrace(trace, deps);
    return trace.failed === undefined ? { ok: true } : { ok: false, problem: 'failed' };
  } catch {
    return { ok: false, problem: 'failed' };
  }
}

/**
 * Answers the settings page's "Try the voice" button: asks Gemini for the fixed test sentence,
 * has the offscreen document play it, and says what each step did. Only the settings page may
 * ask. It needs Gemini and a saved key, and it ignores "Read my words out loud", because it
 * tests the voice and not the setting. Its outcome is written down like any other reading's.
 */
export async function answerTestVoice(deps: SpeakDeps = REAL_SPEAK): Promise<VoiceTrace> {
  const settings = readSettings(await deps.readSettings());
  if (settings.modelLocation !== 'cloud' || settings.cloudApiKey === '') {
    return { request: { ok: false, ms: 0, model: SPEECH_MODEL_ID, voice: SPEECH_VOICE_NAME, bytes: 0, error: 'NoKey' }, failed: { step: 'request', detail: 'NoKey' } };
  }
  const trace = await runSpeech(VOICE_TEST_SENTENCE, { speechId: 'voice-test', tabId: -1, untilEndMs: VOICE_TEST_END_MS, stillWanted: () => true }, deps);
  await recordTrace(trace, deps);
  return trace;
}

/** A tab says that the natural voice did not start in time. It is written down before the reply, so the tab reads locally only after that. */
export async function answerVoiceProblem(message: VoiceProblemMessage, deps: Pick<SpeakDeps, 'writeProblem'> = REAL_SPEAK): Promise<void> {
  if (message.step !== 'wait') return;
  await deps.writeProblem({ step: 'wait', detail: '', at: Date.now() }).catch(() => undefined);
}

/** Ends the tab's reading: a stop-speech, a close, or a new document. Another tab's sound goes on. */
export async function stopSpeechForTab(tabId: number | undefined, deps: Pick<SpeakDeps, 'stopAudio'> = REAL_SPEAK): Promise<void> {
  if (tabId === undefined) return;
  wanted.delete(tabId);
  await deps.stopAudio(tabId).catch(() => undefined);
}

/**
 * The offscreen document says that a sound ended, broke, or was replaced. Only the extension's
 * own offscreen document may say so (not a tab, not another page). The tab that it names gets
 * a speech-ended message, which the tab ignores unless the speechId is its newest.
 */
export async function answerAudioEvent(message: AudioEventMessage, sender: chrome.runtime.MessageSender, deps: Pick<SpeakDeps, 'tellTab'> = REAL_SPEAK): Promise<void> {
  if (!fromOffscreen(sender) || typeof message.speechId !== 'string' || typeof message.tabId !== 'number') return;
  if (wanted.get(message.tabId) === message.speechId) wanted.delete(message.tabId);
  await deps.tellTab(message.tabId, { type: 'speech-ended', speechId: message.speechId }).catch(() => undefined);
}

/** Whether a message comes from this extension's offscreen document. */
export function fromOffscreen(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && sender.tab === undefined && sender.url === chrome.runtime.getURL(OFFSCREEN_PATH);
}

/**
 * Gets the speech for a fixed sentence ready while the tab shows it (task 24.6). It fetches the
 * audio and keeps the clip, and plays nothing, writes nothing down, and opens no offscreen
 * document. It needs the same settings as the natural voice, and ignores any other text, so a
 * tab can't use it to send arbitrary text to Gemini.
 */
export async function answerWarmVoice(message: WarmVoiceMessage, deps: Pick<SpeakDeps, 'readSettings' | 'speak'> = REAL_SPEAK): Promise<void> {
  if (typeof message.text !== 'string' || !FIXED_TEXTS.has(message.text)) return;
  if (!speechAllowed(await deps.readSettings())) return;
  await speechFor(message.text, deps).catch(() => undefined);
}

/** Forgets every reading and every kept clip. For tests. */
export function resetSpeech(): void {
  wanted.clear();
  clips.clear();
  pending.clear();
}

/** Forgets the recording tab. For tests. */
export function resetVoice(): void {
  recordingTab = null;
  cancelled = false;
}
