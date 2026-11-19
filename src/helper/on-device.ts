// The on-device provider (design.md Key Decision 1, "Helper"; 6.4, 7.8). It runs in the service
// worker and sends each prompt in a `model-run` message to the offscreen document, which calls
// the Prompt API (`LanguageModel`) with the task's answer schema as `responseConstraint`.
// The service worker may be able to call `LanguageModel` itself, which would make the offscreen
// document unneeded. Check that by hand in Chrome 138 or later before removing it.
import { FALLBACK_RESERVE_MS, HELP_TIMEOUT_MS, OUTLINE_MAX_CHARS } from '../shared/constants.ts';
import { trimOutline } from '../shared/outline-cap.ts';
import type { ModelRunMessage, ModelRunReply } from '../shared/messages.ts';
import type { HelpTask, OnDeviceStatus, PageOutline } from '../shared/types.ts';
import { helperPrompt, rewritePrompt } from './prompt.ts';
import { ANSWER_SCHEMAS, type ModelProvider } from './provider.ts';

/** The offscreen document's path in the build output (vite.config.ts). */
export const OFFSCREEN_PATH = 'offscreen/index.html';

/** What `LanguageModel.availability()` can return. */
export type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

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

let opening: Promise<void> | null = null;

/** Why the offscreen document is opened: the on-device AI, or a voice question too (task 23.2). */
export type OffscreenUse = 'model' | 'record';

/**
 * Opens the offscreen document unless it is open. Chrome allows only one, so calls share one
 * open. A document opened to record also gives the USER_MEDIA reason. A document that is
 * already open serves both uses, because the microphone grant belongs to the extension's
 * origin, whatever reasons the document was opened with.
 */
export function ensureOffscreen(use: OffscreenUse = 'model'): Promise<void> {
  opening ??= (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument(
      use === 'record'
        ? {
            url: OFFSCREEN_PATH,
            reasons: ['WORKERS', 'USER_MEDIA'],
            justification: 'Runs the on-device language model, and records a spoken question only while the user presses the microphone button.',
          }
        : {
            url: OFFSCREEN_PATH,
            reasons: ['WORKERS'],
            justification: 'Runs the on-device language model that writes help for the page.',
          },
    );
  })().finally(() => {
    opening = null;
  });
  return opening;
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
  const reply = (await Promise.race([chrome.runtime.sendMessage(message), stopped])) as ModelRunReply | undefined;
  if (reply?.ok !== true) throw new Error(reply?.error ?? 'NoReply');
  return reply.json;
}

/** The On_Device_Model as a provider. Use it only when the On_Device_Status is "ready" (7.3). */
export const onDeviceProvider: ModelProvider = {
  name: 'on-device',
  // An outline built for Gemini, with OUTLINE_MAX_CHARS_CLOUD, is trimmed to fit this model's input (task 23.5).
  run: (task, outline: PageOutline, signal, _onModel, question) =>
    runOnDevice(task, helperPrompt(task, trimOutline(outline, OUTLINE_MAX_CHARS), question), signal),
  // A too-hard answer gets one rewrite request with no page text (task 22.6).
  rewrite: (task, answer, grade, signal) => runOnDevice(task, rewritePrompt(answer, grade), signal),
};
