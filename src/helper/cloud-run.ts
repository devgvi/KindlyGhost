// How the cloud provider asks Gemini for one answer (design.md Key Decision 3, "Helper"; 6.3,
// 6.4, 7.5, 7.7, 7.14), split from cloud.ts for task 23.4. This file reads no chrome API and no
// import.meta.env, so tools/check-real-sites.ts and tools/check-gemini.ts run the very same
// hedged requests and backup models with a key from the environment. cloud.ts gives it the key
// from chrome.storage.local and the address for the build. The key goes only in the
// x-goog-api-key header. Task 23.10 replaced the tries in turn with hedged requests, because a
// busy Gemini could use the whole CLOUD_TIMEOUT_MS on one model after another.
import {
  CLOUD_BACKUP_MODEL_IDS,
  CLOUD_HEDGE_MS,
  CLOUD_MAX_IN_FLIGHT,
  CLOUD_MIN_ATTEMPT_MS,
  CLOUD_MODEL_ID,
  CLOUD_RATE_LIMIT_MARGIN_MS,
  CLOUD_RETRY_CODES,
  CLOUD_TIMEOUT_MS,
  OUTLINE_MAX_CHARS_CLOUD,
  SAFETY_TEXT_MAX_CHARS,
  SPEECH_MODEL_ID,
} from '../shared/constants.ts';
import { trimOutline } from '../shared/outline-cap.ts';
import type { CloudProblem } from '../shared/messages.ts';
import { base64Bytes, speechWav, type WavAudio } from '../shared/pcm.ts';
import { cloudError, googleSaid, problemOfFailure, retryDelayMs, type CloudError } from './cloud-problem.ts';
import { buildCloudRequest, buildRewriteRequest, buildSpeechRequest, buildTranscribeRequest, type CloudRequest, type TranscribeRequest } from './cloud-request.ts';
import type { ModelProvider } from './provider.ts';

/** Where to send a request, and the key to send with it. */
export interface CloudAccess {
  /** The saved Gemini key, or '' when there is none. */
  readKey: () => Promise<string>;
  /** The generateContent address for one model. It holds no key. */
  url: (model: string) => string;
}

/** Google's id for one answer, logged only when it looks like an id, so no page text can reach the log. */
const RESPONSE_ID = /^[\w-]{1,128}$/;

/** Logs only the module, the error name or HTTP status, and Google's response id. */
function logCloud(problem: string, responseId?: unknown): void {
  const id = typeof responseId === 'string' && RESPONSE_ID.test(responseId) ? [responseId] : [];
  console.error('cloud:', problem, ...id);
}

interface GenerateContentReply {
  responseId?: unknown;
  candidates?: { content?: { parts?: { text?: unknown; thought?: unknown }[] } }[];
}

/** The answer text in a generateContent reply: its non-thought text parts, joined. */
function answerText(reply: GenerateContentReply): string {
  const parts = reply.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('');
}

/** Google's error reply body, or nothing when it can't be read. */
async function errorBody(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

/** Calls `stop` once the signal aborts, or at once when it already has. Returns the undo. */
function onAbort(signal: AbortSignal, stop: () => void): () => void {
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  return () => signal.removeEventListener('abort', stop);
}

/**
 * Asks one model for one answer, stopping after `ms` or when the signal aborts. Each rejection
 * is a CloudError whose message names only the problem and whose `problem` says why, for the
 * Caregiver_Panel and the Speech_Bubble (22.3).
 */
async function askModel(url: string, key: string, body: string, ms: number, signal: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  const timer = setTimeout(stop, ms);
  const undo = onAbort(signal, stop);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!response.ok) {
      const text = await errorBody(response);
      const said = googleSaid(text, key);
      const wait = response.status === 429 ? retryDelayMs(response.headers.get('retry-after'), text) : undefined;
      throw cloudError(`HTTP ${response.status}`, { kind: 'http', code: response.status, ...(said === undefined ? {} : { said }) }, wait);
    }
    const reply = (await response.json()) as GenerateContentReply;
    try {
      return JSON.parse(answerText(reply)) as unknown;
    } catch {
      logCloud('BadJson', reply.responseId);
      throw cloudError('BadJson', { kind: 'unreadable' });
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'CloudError') {
      if (error.message !== 'BadJson') logCloud(error.message);
      throw error;
    }
    const name = error instanceof Error ? error.name : 'Error';
    if (!signal.aborted) logCloud(name);         // a hedged request that lost is not a problem (task 23.10)
    throw cloudError(name, problemOfFailure(error));
  } finally {
    clearTimeout(timer);
    undo();
  }
}

/**
 * The wait before trying a model again after an HTTP 429 (task 23.5): the delay that Google
 * asked for, when that wait and one more try of at least CLOUD_MIN_ATTEMPT_MS fit in the time
 * left with CLOUD_RATE_LIMIT_MARGIN_MS to spare. Null when Google gave no delay or it doesn't fit,
 * so the provider never repeats a 429 at once.
 */
export function rateLimitWait(retryAfterMs: number | undefined, left: number): number | null {
  if (retryAfterMs === undefined || retryAfterMs < 0) return null;
  return retryAfterMs + CLOUD_MIN_ATTEMPT_MS + CLOUD_RATE_LIMIT_MARGIN_MS <= left ? retryAfterMs : null;
}

/**
 * What to do after a failed request (task 23.10): start the same model again, start the next
 * model at once, or give up. A model is spent after one failure. Only CLOUD_MODEL_ID, when it is
 * the only model, gets one more try (canRetry), and after a 429 only with a rateLimitWait()
 * (rateWait not null). `index` is 0 for CLOUD_MODEL_ID.
 */
export function nextStep(problem: CloudProblem, index: number, canRetry: boolean, rateWait: number | null = null): 'retry' | 'next' | 'stop' {
  if (problem.kind === 'http' && problem.code === 429) return canRetry && rateWait !== null ? 'retry' : 'next';
  if (problem.kind === 'http' && CLOUD_RETRY_CODES.includes(problem.code)) return canRetry ? 'retry' : 'next';
  if (problem.kind === 'http' && problem.code === 404 && index > 0) return 'next';   // a backup id Google no longer offers
  if (problem.kind === 'timeout') return 'next';
  return 'stop';                                                                       // 400, 401, 403, and the rest
}

/** One model that runCloud() may start, and the earliest time it may start. */
interface Candidate {
  model: string;
  notBefore: number;
  retry: boolean;
}

/**
 * Asks Gemini for one answer with hedged requests (task 23.10). CLOUD_MODEL_ID starts first. When
 * no request has answered CLOUD_HEDGE_MS after the last one started, the next model in
 * CLOUD_BACKUP_MODEL_IDS starts beside it, with at most CLOUD_MAX_IN_FLIGHT running at once. A
 * failure, such as a 429 or a 5xx, or an answer that `accept` turns down, spends that model and
 * starts the next one at once. The first answer that `accept` takes wins, and the other requests
 * are aborted. A model that Google asked to wait (Retry-After, task 23.5) is not started again
 * until the wait is over, also in later runs, as `cooling` remembers it. Every request stops
 * CLOUD_TIMEOUT_MS after the start or when the chain's signal aborts. When no answer was taken,
 * the first turned-down answer comes back, so the chain checks it as before, or else the error of
 * the last failed request, or a timeout.
 */
async function runCloud(
  access: CloudAccess,
  cooling: Map<string, number>,
  request: CloudRequest | TranscribeRequest,
  signal: AbortSignal,
  onModel?: (model: string) => void,
  accept?: (raw: unknown) => boolean,
): Promise<unknown> {
  const key = await access.readKey();
  if (key === '') throw cloudError('NoKey', { kind: 'no-key' });
  const body = JSON.stringify(request);
  const endAt = Date.now() + CLOUD_TIMEOUT_MS;
  const models = [CLOUD_MODEL_ID, ...CLOUD_BACKUP_MODEL_IDS];
  const all = new AbortController();
  return new Promise<unknown>((resolve, reject) => {
    const waiting: Candidate[] = models.map((model) => ({ model, notBefore: cooling.get(model) ?? 0, retry: false }));
    let running = 0;
    let nextAt = Date.now();                       // when the next model may start
    let wake: ReturnType<typeof setTimeout> | undefined;
    let held: { answer: unknown; model: string } | undefined;
    let failure: CloudError | undefined;
    let done = false;
    let undo = (): void => undefined;

    const finish = (outcome: () => void): void => {
      if (done) return;
      done = true;
      clearTimeout(wake);
      clearTimeout(endTimer);
      undo();
      all.abort();                                 // stops every request still running
      outcome();
    };
    const giveUp = (): void =>
      finish(() => {
        if (held !== undefined) {
          onModel?.(held.model);
          resolve(held.answer);
        } else if (failure !== undefined) {
          reject(failure);
        } else {
          logCloud('AbortError');
          reject(cloudError('AbortError', { kind: 'timeout' }));
        }
      });

    const settle = (candidate: Candidate, outcome: { answer: unknown } | { error: CloudError }): void => {
      running -= 1;
      if (done) return;
      const now = Date.now();
      nextAt = now;                                // an answer that lost or a failure starts the next model at once
      if ('answer' in outcome) {
        let taken = accept === undefined;
        try {
          taken ||= accept?.(outcome.answer) === true;
        } catch {
          taken = false;
        }
        if (taken) {
          finish(() => {
            onModel?.(candidate.model);
            resolve(outcome.answer);
          });
          return;
        }
        held ??= { answer: outcome.answer, model: candidate.model };
      } else {
        const error = outcome.error;
        failure = error;
        if (error.retryAfterMs !== undefined && error.retryAfterMs >= 0) cooling.set(candidate.model, now + error.retryAfterMs);
        const rateWait = rateLimitWait(error.retryAfterMs, endAt - now);
        const canRetry = models.length === 1 && !candidate.retry;
        const step = nextStep(error.problem, candidate.model === CLOUD_MODEL_ID ? 0 : 1, canRetry, rateWait);
        if (step === 'stop') {
          giveUp();
          return;
        }
        if (step === 'retry') waiting.unshift({ model: candidate.model, notBefore: now + (rateWait ?? 0), retry: true });
      }
      schedule();
    };

    const start = (candidate: Candidate): void => {
      running += 1;
      nextAt = Date.now() + CLOUD_HEDGE_MS;
      askModel(access.url(candidate.model), key, body, endAt - Date.now(), all.signal).then(
        (answer) => settle(candidate, { answer }),
        (error: unknown) => settle(candidate, { error: error as CloudError }),   // askModel rejects only with a CloudError
      );
    };

    function schedule(): void {
      if (done) return;
      clearTimeout(wake);
      wake = undefined;
      const now = Date.now();
      // A model that could not start with CLOUD_MIN_ATTEMPT_MS left is dropped.
      for (let index = waiting.length - 1; index >= 0; index -= 1) {
        if (endAt - Math.max((waiting[index] as Candidate).notBefore, now) < CLOUD_MIN_ATTEMPT_MS) waiting.splice(index, 1);
      }
      if (running === 0 && waiting.length === 0) {
        giveUp();
        return;
      }
      if (running >= CLOUD_MAX_IN_FLIGHT || waiting.length === 0) return;   // a settle calls again
      const ready = waiting.findIndex((candidate) => candidate.notBefore <= now);
      if (now >= nextAt && ready >= 0) {
        start(waiting.splice(ready, 1)[0] as Candidate);
        schedule();
        return;
      }
      const soonest = Math.min(...waiting.map((candidate) => candidate.notBefore));
      wake = setTimeout(schedule, Math.max(nextAt, soonest) - now);
    }

    const endTimer = setTimeout(giveUp, CLOUD_TIMEOUT_MS);
    undo = onAbort(signal, giveUp);
    schedule();
  });
}

/** The Cloud_Model as a provider that gets its key and address from `access`. */
export function makeCloudProvider(access: CloudAccess): ModelProvider {
  const cooling = new Map<string, number>();
  return {
    name: 'cloud',
    // No outline over OUTLINE_MAX_CHARS_CLOUD goes to Gemini, whatever the tab sent (task 23.5).
    run: (task, outline, signal, onModel, question, accept) =>
      runCloud(access, cooling, buildCloudRequest(task, trimOutline(outline, OUTLINE_MAX_CHARS_CLOUD, task === 'safety' ? SAFETY_TEXT_MAX_CHARS : 0), question), signal, onModel, accept),
    rewrite: (task, answer, grade, signal, onModel) => runCloud(access, cooling, buildRewriteRequest(task, answer, grade), signal, onModel),
  };
}

/**
 * Asks Gemini to write down one recorded voice question (task 23.2), with the same tries and
 * backup models as runCloud(). Resolves to the heard text, '' when Gemini heard no words, and
 * rejects with a CloudError, or with a BadJson CloudError for an answer with no `text` string.
 * The audio goes in this one request and is kept nowhere.
 */
export function makeCloudTranscriber(access: CloudAccess): (audio: string, mimeType: string, signal: AbortSignal) => Promise<string> {
  const cooling = new Map<string, number>();
  return async (audio, mimeType, signal) => {
    const answer = await runCloud(access, cooling, buildTranscribeRequest(audio, mimeType), signal);
    const text = typeof answer === 'object' && answer !== null ? (answer as { text?: unknown }).text : undefined;
    if (typeof text !== 'string') throw cloudError('BadJson', { kind: 'unreadable' });
    return text;
  };
}

interface SpeechReply {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] } }[];
}

export interface SpeechResult extends WavAudio {
  status: number;
  bytes: number;
}

/**
 * Asks Gemini's speech model to read one shown answer aloud (task 23.3), once, with no retry
 * and no backup model, until the signal aborts (SPEECH_TIMEOUT_MS in the service worker).
 * Resolves to a whole WAV file with its sample rate (Google's own, kept as it came, or raw PCM
 * wrapped in a header, task 24.4), the HTTP status, and the size in bytes. It rejects with a
 * CloudError that names only the problem. Only the error name or HTTP status is logged.
 */
export function makeCloudSpeech(access: CloudAccess): (text: string, signal: AbortSignal) => Promise<SpeechResult> {
  return async (text, signal) => {
    const key = await access.readKey();
    if (key === '') throw cloudError('NoKey', { kind: 'no-key' });
    let reply: SpeechReply;
    let status: number;
    try {
      const response = await fetch(access.url(SPEECH_MODEL_ID), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(buildSpeechRequest(text)),
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw cloudError(`HTTP ${response.status}`, { kind: 'http', code: response.status });
      status = response.status;
      reply = (await response.json()) as SpeechReply;
    } catch (error) {
      const name = error instanceof Error ? (error.name === 'CloudError' ? error.message : error.name) : 'Error';
      console.error('speech:', name);
      if (error instanceof Error && error.name === 'CloudError') throw error;
      throw cloudError(name, problemOfFailure(error));
    }
    const parts = reply.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const { mimeType, data } = part.inlineData ?? {};
      const wav = typeof mimeType === 'string' && typeof data === 'string' ? speechWav(data, mimeType) : null;
      if (wav !== null) return { ...wav, status, bytes: base64Bytes(wav.audio) };
    }
    console.error('speech:', 'NoAudio');
    throw cloudError('NoAudio', { kind: 'unreadable' });
  };
}
