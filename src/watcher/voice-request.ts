// The content script's side of a voice question (task 23.2). The tab never touches the
// microphone: it asks the service worker, which records in the offscreen document and has
// Gemini write down what was said. The reply holds only the heard words, never audio.
import { CLOUD_TIMEOUT_MS, VOICE_MAX_MS } from '../shared/constants.ts';
import type { ContentToWorkerMessage, VoiceResult } from '../shared/messages.ts';
import { cleanQuestion } from '../shared/redact.ts';

/** The longest wait for a voice-start reply: the recording, Gemini's tries, and a little more. */
const VOICE_REPLY_MS = VOICE_MAX_MS + CLOUD_TIMEOUT_MS + 5_000;

export interface VoiceRequester {
  /** Starts recording after the User's press. Resolves when the words are written down, or with why not. */
  listen(): Promise<VoiceResult>;
  /** The User's second press: stops recording, and the words are still written down. */
  stop(): void;
  /** A close: stops recording, and nothing goes to Gemini. */
  cancel(): void;
}

const PROBLEMS: readonly Extract<VoiceResult, { ok: false }>['problem'][] = ['off', 'no-permission', 'busy', 'failed'];

/** The checked reply. Anything else counts as a failure. The words are cleaned again here. */
export function voiceResultOf(reply: unknown): VoiceResult {
  if (typeof reply !== 'object' || reply === null) return { ok: false, problem: 'failed' };
  const value = reply as Record<string, unknown>;
  if (value.ok === true && typeof value.text === 'string') return { ok: true, text: cleanQuestion(value.text) };
  const problem = PROBLEMS.find((known) => known === value.problem);
  return { ok: false, problem: problem ?? 'failed' };
}

export function voiceRequester(send: (message: ContentToWorkerMessage) => Promise<unknown>): VoiceRequester {
  return {
    listen() {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<VoiceResult>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, problem: 'failed' }), VOICE_REPLY_MS);
      });
      const reply = send({ type: 'voice-start' }).then(voiceResultOf, (): VoiceResult => ({ ok: false, problem: 'failed' }));
      return Promise.race([reply, late]).finally(() => clearTimeout(timer));
    },
    stop() {
      send({ type: 'voice-stop' }).catch(() => undefined);
    },
    cancel() {
      send({ type: 'voice-stop', cancel: true }).catch(() => undefined);
    },
  };
}
