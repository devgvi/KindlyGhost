// Why Gemini didn't answer (task 22.3; 7.7, 7.14). The cloud provider attaches a CloudProblem to
// each error it throws, and the router carries it to the Caregiver_Panel and the Speech_Bubble.
// Google's own words come only from the `error.status` and `error.message` fields of its JSON
// error reply, cut to SAID_MAX characters, with the key and anything shaped like a key removed.
// This file reads no chrome API and no import.meta.env, so tools/check-gemini.ts can import it.
import { CLOUD_RETRY_CODES } from '../shared/constants.ts';
import type { AnswerProblem, CloudProblem } from '../shared/messages.ts';

/** Whether Gemini was slow or busy: it timed out, or sent an HTTP status in CLOUD_RETRY_CODES after every retry (task 23.9). */
export function isSlowProblem(problem: CloudProblem | undefined): boolean {
  if (problem === undefined) return false;
  return problem.kind === 'timeout' || (problem.kind === 'http' && CLOUD_RETRY_CODES.includes(problem.code));
}

/** The most characters of Google's own words that are kept. */
export const SAID_MAX = 200;

/** Anything shaped like a Gemini key: the older "AIza" keys and the newer "AQ." keys. */
const KEY_SHAPE = /(?:AIza|AQ\.)[\w.-]{16,}/g;

/** One line of text with no control characters, no key, and at most SAID_MAX characters. */
export function tidySaid(text: string, key: string): string {
  let clean = text.replace(/\p{Cc}+/gu, ' ');
  if (key !== '') clean = clean.split(key).join('…');
  clean = clean.replace(KEY_SHAPE, '…').replace(/\s+/g, ' ').trim();
  return clean.length > SAID_MAX ? `${clean.slice(0, SAID_MAX - 1)}…` : clean;
}

/** Google's `error.status` and `error.message` from an error reply body, as "STATUS: message", or nothing. */
export function googleSaid(body: string, key: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  const error = typeof parsed === 'object' && parsed !== null ? (parsed as { error?: unknown }).error : undefined;
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, message } = error as { status?: unknown; message?: unknown };
  const parts = [status, message].filter((part): part is string => typeof part === 'string' && part.trim() !== '');
  if (parts.length === 0) return undefined;
  const said = tidySaid(parts.join(': '), key);
  return said === '' ? undefined : said;
}

/** A google.rpc.RetryInfo retryDelay, such as "13s" or "0.5s". */
const RETRY_DELAY = /^(\d+(?:\.\d+)?)s$/;

/**
 * How long Google asks us to wait before trying again, in ms, or nothing when it doesn't say
 * (task 23.5). It reads the Retry-After header, in seconds or as an HTTP date, and else the
 * `retryDelay` of a RetryInfo entry in the JSON error reply's `error.details`.
 */
export function retryDelayMs(retryAfter: string | null, body: string, now = Date.now()): number | undefined {
  const header = (retryAfter ?? '').trim();
  if (/^\d+$/.test(header)) return Number(header) * 1_000;
  if (header !== '') {
    const at = Date.parse(header);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  const details = (parsed as { error?: { details?: unknown } } | null)?.error?.details;
  if (!Array.isArray(details)) return undefined;
  for (const detail of details as unknown[]) {
    if (typeof detail !== 'object' || detail === null) continue;
    const { '@type': type, retryDelay } = detail as Record<string, unknown>;
    if (typeof type !== 'string' || !type.endsWith('google.rpc.RetryInfo') || typeof retryDelay !== 'string') continue;
    const match = RETRY_DELAY.exec(retryDelay.trim());
    if (match) return Math.round(Number(match[1]) * 1_000);
  }
  return undefined;
}

/** The problem for a failed fetch: a stop is a timeout, and anything else means Google was out of reach. */
export function problemOfFailure(error: unknown): CloudProblem {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  if (name === 'AbortError' || name === 'TimeoutError') return { kind: 'timeout' };
  if (name === 'SyntaxError') return { kind: 'unreadable' };
  return { kind: 'network' };
}

/** An error whose message names only the problem, and which carries the CloudProblem. */
export interface CloudError extends Error {
  readonly problem: CloudProblem;
  /** For an HTTP 429, the wait that Google asked for, from retryDelayMs(). Never sent on to a tab. */
  readonly retryAfterMs?: number;
}

export function cloudError(message: string, problem: CloudProblem, retryAfterMs?: number): CloudError {
  const error = Object.assign(new Error(message), { problem, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) });
  error.name = 'CloudError';
  return error;
}

/** The answer checks, by the names that AnswerProblem gives them. */
export const ANSWER_PROBLEMS: readonly AnswerProblem[] = ['schema', 'quote-marks', 'sentence-count', 'reading-grade', 'microsoft-mark', 'evidence', 'wording'];

/** The error for an answer that failed an answer check. It names only the check, never the answer (22.4). */
export function answerRejected(check: AnswerProblem): CloudError {
  return cloudError('AnswerRejected', { kind: 'rejected', check });
}

const KINDS: readonly CloudProblem['kind'][] = ['http', 'network', 'timeout', 'unreadable', 'no-key', 'rejected'];

/**
 * A CloudProblem checked field by field, from a cloud error or from a message, or nothing. Only
 * the known fields are kept, and `said` is tidied again, so nothing else can pass through.
 */
export function cloudProblemOf(value: unknown): CloudProblem | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const source = 'problem' in value && value instanceof Error ? (value as { problem?: unknown }).problem : value;
  if (typeof source !== 'object' || source === null) return undefined;
  const { kind, code, said, check } = source as { kind?: unknown; code?: unknown; said?: unknown; check?: unknown };
  const known = KINDS.find((each) => each === kind);
  if (known === undefined) return undefined;
  if (known === 'rejected') {
    const name = ANSWER_PROBLEMS.find((each) => each === check);
    return name === undefined ? undefined : { kind: 'rejected', check: name };
  }
  if (known !== 'http') return { kind: known };
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 100 || code > 599) return undefined;
  const tidy = typeof said === 'string' ? tidySaid(said, '') : '';
  return tidy === '' ? { kind: 'http', code } : { kind: 'http', code, said: tidy };
}
