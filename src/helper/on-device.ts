// The on-device provider (design.md Key Decision 1, "Helper"; 6.4, 7.8). It runs in the service
// worker and sends each prompt in a `model-run` message to the offscreen document, which calls
// the Prompt API (`LanguageModel`) with the task's answer schema as `responseConstraint`.
// Chrome's documentation says the Prompt API is not available in Web Workers, and the service
// worker is one, so the offscreen document is the place that works (docs/on-device-ai.md). If
// the offscreen document says it has no `LanguageModel`, the worker tries its own, which only
// helps if a future Chrome adds it to workers (task 24.3).
import { FALLBACK_RESERVE_MS, HELP_TIMEOUT_MS, OUTLINE_MAX_CHARS, SAFETY_TEXT_MAX_CHARS } from '../shared/constants.ts';
import { trimOutline } from '../shared/outline-cap.ts';
import { answerModelRun } from '../offscreen/model-run.ts';
import type { ModelRunMessage, ModelRunReply, ModelStatusMessage, ModelStatusReply } from '../shared/messages.ts';
import type { HelpTask, OnDeviceStatus, PageOutline } from '../shared/types.ts';
import { helperPrompt, rewritePrompt } from './prompt.ts';
import { MODEL_MISSING, readAvailability, type Availability, type AvailabilityReading } from './prompt-api.ts';
import { ANSWER_SCHEMAS, type ModelProvider } from './provider.ts';

/** The offscreen document's path in the build output (vite.config.ts). */
export const OFFSCREEN_PATH = 'offscreen/index.html';

export type { Availability };

/** The On_Device_Status for an `availability()` result, or for no `LanguageModel` at all (undefined). */
export function statusFromAvailability(availability: Availability | undefined): OnDeviceStatus {
  switch (availability) {
    case 'available':
      return 'ready';
    case 'downloadable':
      return 'needs a download';
    case 'downloading':
      return 'downloading';
    default:
      return 'cannot run';
  }
}

/** Why the offscreen document is opened: the on-device AI, a voice question too (task 23.2), or the Gemini voice too (task 24.1). */
export type OffscreenUse = 'model' | 'record' | 'speak';

/** What ensureOffscreenInfo() found: whether it opened the document now, and the reasons that the document was opened with. */
export interface OffscreenInfo {
  created: boolean;
  reasons: string[];
}

type OffscreenReason = `${chrome.offscreen.Reason}`;
const MODEL_REASONS: OffscreenReason[] = ['WORKERS'];
const RECORD_REASONS: OffscreenReason[] = ['WORKERS', 'USER_MEDIA'];
// AUDIO_PLAYBACK lets the document play sound with no click in any Page, which is why the Gemini
// voice plays here, and BLOBS covers the WAV object URL that the <audio> element plays (task 24.4).
// Chrome closes a document with AUDIO_PLAYBACK after 30 seconds without sound (the Offscreen API
// page, "Reasons"), and no other reason limits its life. The worker therefore opens the document
// again when a play message finds it gone (voice.ts), and a sentence that plays is never cut.
const SPEAK_REASONS: OffscreenReason[] = ['WORKERS', 'USER_MEDIA', 'BLOBS', 'AUDIO_PLAYBACK'];

/** How long the worker waits for the new document's `offscreen-ready` message before it goes on anyway (task 24.8). */
export const OFFSCREEN_READY_WAIT_MS = 2_000;
/** How long the worker waits before it sends once more to a document that was not listening yet. */
export const OFFSCREEN_RETRY_MS = 300;

const readyWaiters = new Set<() => void>();

/** The offscreen document says that its listener is registered. */
export function noteOffscreenReady(): void {
  for (const resolve of [...readyWaiters]) resolve();
  readyWaiters.clear();
}

/** Resolves on the next offscreen-ready message, or after the wait. */
function readyOrTimeout(): { done: Promise<void>; cancel: () => void } {
  let resolveReady: () => void = () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<void>((resolve) => {
    resolveReady = () => {
      clearTimeout(timer);
      resolve();
    };
    readyWaiters.add(resolveReady);
    timer = setTimeout(resolveReady, OFFSCREEN_READY_WAIT_MS);
  });
  return { done, cancel: () => { clearTimeout(timer); readyWaiters.delete(resolveReady); } };
}

/** Whether an error says that the offscreen document was not listening (yet). */
function notListening(error: unknown): boolean {
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : undefined;
  return typeof message === 'string' && (message.includes('Receiving end does not exist') || message.includes('Could not establish connection'));
}

/**
 * Sends a message to the offscreen document. When Chrome says that nobody is listening, it waits
 * 300 ms and sends once more (task 24.8). Any other error, or a second one, goes to the caller.
 */
export async function sendToOffscreen(message: unknown): Promise<unknown> {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch (error) {
    if (!notListening(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, OFFSCREEN_RETRY_MS));
    return chrome.runtime.sendMessage(message);
  }
}

/** The reasons of the document that this worker opened, or null when none is open or the worker restarted since. */
let openReasons: OffscreenReason[] | null = null;
/** The last call, so calls run one after another and never share an open that has the wrong reasons. */
let last: Promise<unknown> = Promise.resolve();

async function open(use: OffscreenUse): Promise<OffscreenInfo> {
  if (await chrome.offscreen.hasDocument()) {
    // A document serves the model and the microphone whatever reasons it has (the microphone grant
    // belongs to the extension's origin). Playing sound needs AUDIO_PLAYBACK, which Chrome cannot
    // add to a document that is open, so one that may lack it is closed and opened again.
    if (use !== 'speak' || openReasons?.includes('AUDIO_PLAYBACK') === true) return { created: false, reasons: openReasons ?? [] };
    await chrome.offscreen.closeDocument();
  }
  const reasons = use === 'speak' ? SPEAK_REASONS : use === 'record' ? RECORD_REASONS : MODEL_REASONS;
  // The wait starts before the document is created, so a message that comes at once is not missed.
  const ready = readyOrTimeout();
  // Chrome may show the justification to the User, so it says in plain words what the page does.
  try {
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons,
      justification:
        use === 'speak'
          ? 'Plays the spoken answer out loud, runs the language model on this computer, and records a spoken question only while the user presses the microphone button.'
          : use === 'record'
            ? 'Runs the language model on this computer, and records a spoken question only while the user presses the microphone button.'
            : 'Runs the language model on this computer that writes help for the page.',
    });
  } catch (error) {
    ready.cancel();
    throw error;
  }
  // The page says when its listener is ready. After 2 seconds the worker goes on anyway.
  await ready.done;
  openReasons = reasons;
  return { created: true, reasons };
}

/**
 * Opens the offscreen document unless it is open with what the use needs, and says whether it
 * opened it and with which reasons. Calls run one after another, because Chrome allows only one
 * document.
 */
export function ensureOffscreenInfo(use: OffscreenUse = 'model'): Promise<OffscreenInfo> {
  const run = last.then(() => open(use));
  last = run.catch(() => undefined);
  return run;
}

/** Opens the offscreen document unless it is open with what the use needs. */
export async function ensureOffscreen(use: OffscreenUse = 'model'): Promise<void> {
  await ensureOffscreenInfo(use);
}

/** A promise that rejects with an AbortError when the signal aborts. */
function whenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = (): void => reject(new DOMException('The model call was stopped.', 'AbortError'));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
}

/** Sends one prompt for the task's answer schema to the offscreen document, which holds the fixed instructions. */
async function runOnDevice(task: HelpTask, prompt: string, signal: AbortSignal): Promise<unknown> {
  const stopped = whenAborted(signal);
  stopped.catch(() => undefined);                // the race below reports it
  await Promise.race([ensureOffscreen(), stopped]);
  const message: ModelRunMessage = {
    type: 'model-run',
    prompt,
    schema: ANSWER_SCHEMAS[task] as Record<string, unknown>,
    // A sent message cannot be recalled, so the offscreen document also stops a prompt that
    // runs past the longest time any request allows.
    timeoutMs: HELP_TIMEOUT_MS - FALLBACK_RESERVE_MS,
  };
  let reply = (await Promise.race([sendToOffscreen(message), stopped])) as ModelRunReply | undefined;
  // The offscreen document has no `LanguageModel`, so this worker tries its own.
  if (reply?.ok === false && reply.error === MODEL_MISSING) reply = await Promise.race([answerModelRun(message), stopped]);
  if (reply?.ok !== true) throw new Error(reply?.error ?? 'NoReply');
  return reply.json;
}

/** How long the offscreen document gets to answer a status question before it counts as no answer. */
const STATUS_TIMEOUT_MS = 5_000;

/**
 * The On_Device_Status now, from the context that can run the model: the offscreen document
 * first, then this worker (task 24.3). Nothing else in the extension saves this status, so the
 * Helper calls this when it has none. It throws when no context could be asked at all, so the
 * caller keeps what it had.
 */
export async function currentOnDeviceStatus(): Promise<OnDeviceStatus> {
  // The offscreen document first, because the docs say workers have no `LanguageModel`.
  const asked = await askOffscreen();
  if (asked !== undefined && asked !== 'missing' && asked !== 'error') return statusFromAvailability(asked);
  const own = await readAvailability();
  if (own !== 'missing' && own !== 'error') return statusFromAvailability(own);
  if (asked === undefined && own === 'missing') throw new Error('No context could be asked.');
  return statusFromAvailability(undefined);
}

async function askOffscreen(): Promise<AvailabilityReading | undefined> {
  try {
    await ensureOffscreen();
    const message: ModelStatusMessage = { type: 'model-status' };
    const timeout = new Promise<undefined>((resolve) => setTimeout(resolve, STATUS_TIMEOUT_MS, undefined));
    const reply = (await Promise.race([sendToOffscreen(message), timeout])) as ModelStatusReply | undefined;
    return reply?.availability ?? 'error';
  } catch {
    return undefined;
  }
}

/** The On_Device_Model as a provider. Use it only when the On_Device_Status is "ready" (7.3). */
export const onDeviceProvider: ModelProvider = {
  name: 'on-device',
  // An outline built for Gemini, with OUTLINE_MAX_CHARS_CLOUD, is trimmed to fit this model's input (task 23.5).
  run: (task, outline: PageOutline, signal, _onModel, question) =>
    runOnDevice(task, helperPrompt(task, trimOutline(outline, OUTLINE_MAX_CHARS, task === 'safety' ? SAFETY_TEXT_MAX_CHARS : 0), question), signal),
  // A too-hard answer gets one rewrite request with no page text (task 22.6).
  rewrite: (task, answer, grade, signal) => runOnDevice(task, rewritePrompt(answer, grade), signal),
};
