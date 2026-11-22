// The "Answered by" line and the reason Gemini didn't answer (21.3, 22.3), for the Speech_Bubble
// and the Caregiver_Panel. The fixed words come from text.ts. Google's own words, when there are
// any, go in quote marks as they came, so they read as Google's and not as the Ghost's.
import { CLOUD_KEY_CODES, CLOUD_RETRY_CODES } from '../shared/constants.ts';
import type { AnswerNote, AnswerProblem, CloudProblem } from '../shared/messages.ts';
import type { HelperName } from '../shared/types.ts';
import { ANSWER_NOTE_TEXT, ANSWERED_BY_LABELS, ANSWERED_INSTEAD_LABELS, CLOUD_PROBLEM_TEXT, CLOUD_REJECTED_TEXT } from './text.ts';

/** The CLOUD_REJECTED_TEXT entry for each answer check. */
const REJECTED_TEXT_KEY: Readonly<Record<AnswerProblem, keyof typeof CLOUD_REJECTED_TEXT>> = {
  schema: 'schema',
  'reading-grade': 'grade',
  'sentence-count': 'sentences',
  'quote-marks': 'quotes',
  'microsoft-mark': 'mark',
  evidence: 'evidence',
  wording: 'wording',
};

/** Why I didn't use an answer that Gemini sent, for the answer check it failed (22.4). */
export const rejectedText = (check: AnswerProblem): string => CLOUD_REJECTED_TEXT[REJECTED_TEXT_KEY[check]];

/** Whether Gemini was busy or briefly down: an HTTP status in CLOUD_RETRY_CODES, after every retry (22.5). */
export const isBusy = (problem: CloudProblem): boolean => problem.kind === 'http' && CLOUD_RETRY_CODES.includes(problem.code);

/** Whether the key may be wrong or blocked: an HTTP status in CLOUD_KEY_CODES (22.7). */
export const isKeyProblem = (problem: CloudProblem): boolean => problem.kind === 'http' && CLOUD_KEY_CODES.includes(problem.code);

/** Why Gemini didn't answer, in plain words, with Google's own words quoted. */
export function cloudProblemText(problem: CloudProblem): string {
  if (problem.kind === 'rejected') return rejectedText(problem.check);
  if (problem.kind !== 'http') return CLOUD_PROBLEM_TEXT[problem.kind];
  if (isBusy(problem)) return CLOUD_PROBLEM_TEXT.busy;
  const code = String(problem.code);
  // Only 400, 401, and 403 say to check the key (22.7), with Google's own words after it.
  const key = isKeyProblem(problem);
  if (problem.said === undefined) return (key ? CLOUD_PROBLEM_TEXT.key : CLOUD_PROBLEM_TEXT.http).replace('<code>', code);
  // A last full stop in Google's words would sit next to the template's own.
  const said = problem.said.replace(/\.+$/, '');
  return (key ? CLOUD_PROBLEM_TEXT.keySaid : CLOUD_PROBLEM_TEXT.httpSaid).replace('<code>', code).replace('<said>', () => `"${said}"`);
}

/**
 * The line that names the helper that answered, led by why Gemini didn't when it was tried first,
 * and ended by ANSWER_NOTE_TEXT when an AI answer was too hard at first (22.6).
 */
export function answeredByText(name: HelperName, problem?: CloudProblem, note?: AnswerNote): string {
  const line = problem === undefined || name === 'cloud' ? ANSWERED_BY_LABELS[name] : `${cloudProblemText(problem)} ${ANSWERED_INSTEAD_LABELS[name]}`;
  if (note === undefined || name === 'local-fallback') return line;
  // "Answered by the AI on this computer" has no full stop of its own.
  return `${/[.?]$/.test(line) ? line : `${line}.`} ${ANSWER_NOTE_TEXT[note][name]}`;
}
