// How the cloud provider asks Gemini for one answer (design.md Key Decision 3, "Helper"; 6.3,
// 6.4, 7.5, 7.7, 7.14), split from cloud.ts for task 23.4. This file reads no chrome API and no
// import.meta.env, so tools/check-real-sites.ts runs the very same tries, retries, and backup
// models with a key from the environment. cloud.ts gives it the key from chrome.storage.local
// and the address for the build. The key goes only in the x-goog-api-key header.
import {
  CLOUD_ATTEMPT_SHARE,
  CLOUD_BACKUP_MODEL_IDS,
  CLOUD_FIRST_ATTEMPT_MS,
  CLOUD_MIN_ATTEMPT_MS,
  CLOUD_MODEL_ID,
  CLOUD_RATE_LIMIT_MARGIN_MS,
  CLOUD_RETRY_CODES,
  CLOUD_RETRY_WAIT_MS,
  CLOUD_TIMEOUT_MS,
  OUTLINE_MAX_CHARS_CLOUD,
  SPEECH_MODEL_ID,
} from '../shared/constants.ts';
import { trimOutline } from '../shared/outline-cap.ts';
import type { CloudProblem } from '../shared/messages.ts';
import { pcmOfReply, type Pcm } from '../shared/pcm.ts';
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

/** Waits `ms`, or less when the signal aborts first. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let undo = (): void => undefined;
    const done = (): void => {
      clearTimeout(timer);
      undo();
      resolve();
    };
    const timer = setTimeout(done, ms);
    undo = onAbort(signal, done);
  });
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
    logCloud(name);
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
 * so the provider moves straight to the next model and never repeats a 429 at once.
 */
export function rateLimitWait(retryAfterMs: number | undefined, left: number): number | null {
  if (retryAfterMs === undefined || retryAfterMs < 0) return null;
  return retryAfterMs + CLOUD_MIN_ATTEMPT_MS + CLOUD_RATE_LIMIT_MARGIN_MS <= left ? retryAfterMs : null;
}

/**
 * What to do after a failed try: try the same model again, try the next model, or give up. A
 * 429 is tried again only once in a run, and only with a rateLimitWait() (rateWait not null).
 * Another busy reply from CLOUD_MODEL_ID gets one retry after CLOUD_RETRY_WAIT_MS.
 */
export function nextStep(problem: CloudProblem, index: number, retried: boolean, rateWait: number | null = null): 'retry' | 'next' | 'stop' {
  if (problem.kind === 'http' && problem.code === 429) return !retried && rateWait !== null ? 'retry' : 'next';
  if (problem.kind === 'http' && CLOUD_RETRY_CODES.includes(problem.code)) return index === 0 && !retried ? 'retry' : 'next';
  if (problem.kind === 'http' && problem.code === 404 && index > 0) return 'next';   // a backup id Google no longer offers
  if (problem.kind === 'timeout') return 'next';                                       // this try used up its share
  return 'stop';                                                                       // 400, 401, 403, and the rest
}

/**
 * Asks Gemini for one answer (22.5). A busy reply (CLOUD_RETRY_CODES) gets one retry of
 * CLOUD_MODEL_ID after CLOUD_RETRY_WAIT_MS, then each of CLOUD_BACKUP_MODEL_IDS in turn. A 429
 * instead waits once for Google's delay when it fits, or else goes to the next model (task 23.5). Every
 * try fits in CLOUD_TIMEOUT_MS from the start and stops when the chain's signal aborts, so the
 * later providers and the Local_Fallback still get their time. While another try could follow,
 * a try may use only CLOUD_ATTEMPT_SHARE of the time left, and a try of CLOUD_MODEL_ID at most
 * CLOUD_FIRST_ATTEMPT_MS (22.8). The error is the last try's.
 */
async function runCloud(access: CloudAccess, request: CloudRequest | TranscribeRequest, signal: AbortSignal, onModel?: (model: string) => void): Promise<unknown> {
  const key = await access.readKey();
  if (key === '') throw cloudError('NoKey', { kind: 'no-key' });
  const body = JSON.stringify(request);
  const endAt = Date.now() + CLOUD_TIMEOUT_MS;
  const all = new AbortController();
  const stopAll = (): void => all.abort();
  const timer = setTimeout(stopAll, CLOUD_TIMEOUT_MS);
  const undo = onAbort(signal, stopAll);
  const models = [CLOUD_MODEL_ID, ...CLOUD_BACKUP_MODEL_IDS];
  let index = 0;
  let retried = false;
  let last: CloudError | undefined;
  try {
    while (index < models.length) {
      const left = endAt - Date.now();
      if (all.signal.aborted || left < CLOUD_MIN_ATTEMPT_MS) break;
      const more = index < models.length - 1 || (index === 0 && !retried);
      const share = Math.min(Math.round(left * CLOUD_ATTEMPT_SHARE), index === 0 ? CLOUD_FIRST_ATTEMPT_MS : Infinity);
      const ms = more && left - share >= CLOUD_MIN_ATTEMPT_MS ? share : left;
      const model = models[index] as string;
      try {
        const answer = await askModel(access.url(model), key, body, ms, all.signal);
        onModel?.(model);
        return answer;
      } catch (error) {
        last = error as CloudError;                // askModel rejects only with a CloudError
        if (all.signal.aborted) break;
        const rateWait = rateLimitWait(last.retryAfterMs, endAt - Date.now());
        const step = nextStep(last.problem, index, retried, rateWait);
        if (step === 'stop') break;
        if (step === 'retry') {
          retried = true;
          await pause(rateWait ?? CLOUD_RETRY_WAIT_MS, all.signal);
        } else {
          index += 1;
        }
      }
    }
    if (last !== undefined) throw last;
    logCloud('AbortError');
    throw cloudError('AbortError', { kind: 'timeout' });
  } finally {
    clearTimeout(timer);
    undo();
  }
}

/** The Cloud_Model as a provider that gets its key and address from `access`. */
export function makeCloudProvider(access: CloudAccess): ModelProvider {
  return {
    name: 'cloud',
    // No outline over OUTLINE_MAX_CHARS_CLOUD goes to Gemini, whatever the tab sent (task 23.5).
    run: (task, outline, signal, onModel, question) =>
      runCloud(access, buildCloudRequest(task, trimOutline(outline, OUTLINE_MAX_CHARS_CLOUD), question), signal, onModel),
    rewrite: (task, answer, grade, signal, onModel) => runCloud(access, buildRewriteRequest(task, answer, grade), signal, onModel),
  };
}

/**
 * Asks Gemini to write down one recorded voice question (task 23.2), with the same tries and
 * backup models as runCloud(). Resolves to the heard text, '' when Gemini heard no words, and
 * rejects with a CloudError, or with a BadJson CloudError for an answer with no `text` string.
 * The audio goes in this one request and is kept nowhere.
 */
export function makeCloudTranscriber(access: CloudAccess): (audio: string, mimeType: string, signal: AbortSignal) => Promise<string> {
  return async (audio, mimeType, signal) => {
    const answer = await runCloud(access, buildTranscribeRequest(audio, mimeType), signal);
    const text = typeof answer === 'object' && answer !== null ? (answer as { text?: unknown }).text : undefined;
    if (typeof text !== 'string') throw cloudError('BadJson', { kind: 'unreadable' });
    return text;
  };
}

interface SpeechReply {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] } }[];
}

/**
 * Asks Gemini's speech model to read one shown answer aloud (task 23.3), once, with no retry
 * and no backup model, until the signal aborts (SPEECH_TIMEOUT_MS in the service worker).
 * Resolves to raw PCM with its sample rate, and rejects with a CloudError that names only the
 * problem. Only the error name or HTTP status is logged.
 */
export function makeCloudSpeech(access: CloudAccess): (text: string, signal: AbortSignal) => Promise<Pcm> {
  return async (text, signal) => {
    const key = await access.readKey();
    if (key === '') throw cloudError('NoKey', { kind: 'no-key' });
    let reply: SpeechReply;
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
      const pcm = typeof mimeType === 'string' && typeof data === 'string' ? pcmOfReply(data, mimeType) : null;
      if (pcm !== null) return pcm;
    }
    console.error('speech:', 'NoAudio');
    throw cloudError('NoAudio', { kind: 'unreadable' });
  };
}
