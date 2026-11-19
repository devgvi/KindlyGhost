// The recorded "stuck" sessions in tests/sessions/ (design.md "Recorded "stuck" sessions").
// tests/e2e/sessions.spec.ts replays them, and tests/unit/sessions.test.ts checks them. Both read
// them with loadSessions(), which rejects a file that does not follow the format in
// tests/sessions/README.md. A step keeps key presses only as a count, never as text, which
// matches what the Watcher may read (Requirement 1 criterion 6), so a step with any property
// that the format does not list makes the file fail.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import type { SignalType } from '../../src/shared/types.ts';

// From import.meta.dirname, because Vite rewrites new URL(path, import.meta.url) in jsdom tests.
export const SESSIONS_DIR = join(import.meta.dirname, '..', 'sessions');

/** The four Struggle_Signal types. */
export const SIGNAL_TYPES = Object.keys(SIGNAL_WEIGHTS) as SignalType[];

/**
 * One thing that the person did: wait `ms`; press the main mouse button at the middle of the
 * target `times` times, `everyMs` apart; press `count` keys in the target field; or press Enter
 * in the target field, which sends its form. `note` says why, for people who read the file.
 */
export type SessionStep =
  | { do: 'pause'; ms: number; note?: string }
  | { do: 'click'; target: string; times: number; everyMs: number; note?: string }
  | { do: 'keys'; target: string; count: number; note?: string }
  | { do: 'submit'; target: string; note?: string };

export interface Session {
  /** What the person tries to do, and what makes them stuck. */
  title: string;
  /** The fixture page that the session starts on: a file name in tests/fixtures/. */
  page: string;
  steps: SessionStep[];
  /** How many Struggle_Signals of each type the Watcher records for the page. */
  signals: Record<SignalType, number>;
}

type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isCount(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

/** Throws unless the object has every required property and no property outside both lists. */
function checkProperties(fields: Fields, where: string, required: readonly string[], optional: readonly string[] = []): void {
  for (const key of required) {
    if (!Object.hasOwn(fields, key)) throw new Error(`${where} has no "${key}"`);
  }
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(fields)) {
    if (!allowed.has(key)) throw new Error(`${where} has "${key}", which the format does not allow`);
  }
}

/** The step's CSS selector for the element that the person used. */
function targetOf(raw: Fields, where: string): string {
  if (!isText(raw.target)) throw new Error(`${where} has no "target" selector`);
  return raw.target;
}

function parseStep(raw: unknown, where: string): SessionStep {
  if (!isFields(raw)) throw new Error(`${where} is not an object`);
  const { note } = raw;
  if (note !== undefined && !isText(note)) throw new Error(`${where} has a "note" that is not text`);
  const withNote = note === undefined ? {} : { note };
  switch (raw.do) {
    case 'pause':
      checkProperties(raw, where, ['do', 'ms'], ['note']);
      if (!isCount(raw.ms, 1)) throw new Error(`${where} has an "ms" that is not a whole number above 0`);
      return { do: 'pause', ms: raw.ms, ...withNote };
    case 'click': {
      checkProperties(raw, where, ['do', 'target'], ['times', 'everyMs', 'note']);
      const { times = 1, everyMs = 0 } = raw;
      if (!isCount(times, 1)) throw new Error(`${where} has a "times" that is not a whole number above 0`);
      if (!isCount(everyMs, times > 1 ? 1 : 0)) throw new Error(`${where} needs an "everyMs" above 0 for more than one press`);
      return { do: 'click', target: targetOf(raw, where), times, everyMs, ...withNote };
    }
    case 'keys':
      checkProperties(raw, where, ['do', 'target', 'count'], ['note']);
      if (!isCount(raw.count, 1)) throw new Error(`${where} has a "count" that is not a whole number above 0`);
      return { do: 'keys', target: targetOf(raw, where), count: raw.count, ...withNote };
    case 'submit':
      checkProperties(raw, where, ['do', 'target'], ['note']);
      return { do: 'submit', target: targetOf(raw, where), ...withNote };
    default:
      throw new Error(`${where} has a "do" that is not pause, click, keys, or submit`);
  }
}

/** Reads one session file's JSON, or throws an error that names the problem. */
export function parseSession(raw: unknown, file: string): Session {
  if (!isFields(raw)) throw new Error(`${file} is not an object`);
  checkProperties(raw, file, ['title', 'page', 'steps', 'signals']);
  if (!isText(raw.title)) throw new Error(`${file} has no "title"`);
  if (typeof raw.page !== 'string' || !/^[\w-]+\.html$/.test(raw.page)) {
    throw new Error(`${file} has a "page" that is not a file name in tests/fixtures/`);
  }
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) throw new Error(`${file} has no "steps"`);
  const steps = raw.steps.map((step: unknown, index) => parseStep(step, `${file} step ${index + 1}`));
  const { signals } = raw;
  if (!isFields(signals)) throw new Error(`${file} has "signals" that is not an object`);
  checkProperties(signals, `${file} "signals"`, SIGNAL_TYPES);
  for (const type of SIGNAL_TYPES) {
    if (!isCount(signals[type], 0)) throw new Error(`${file} "signals" has a "${type}" that is not a whole number`);
  }
  return { title: raw.title, page: raw.page, steps, signals: signals as Record<SignalType, number> };
}

/** Every session in tests/sessions/, in file name order. Throws on the first file that is not a valid session. */
export function loadSessions(): { file: string; session: Session }[] {
  return readdirSync(SESSIONS_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((file) => ({ file, session: parseSession(JSON.parse(readFileSync(join(SESSIONS_DIR, file), 'utf8')), file) }));
}
