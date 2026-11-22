// The content script's side of a help request (design.md "Main flows", "Deadlines"; 2.2, 4.1,
// 4.6, 4.8, 5.13). The Page_Outline is built only when the User acts, and each request gets an
// id. A result comes back only for the latest request and only within HELP_TIMEOUT_MS of the
// User's action; anything later, or for an older id, is dropped.
import { cloudProblemOf } from '../helper/cloud-problem.ts';
import { keepMatchingSteps, onlyMatch } from '../helper/grounding.ts';
import { noAiSafety } from '../helper/safety.ts';
import { HELP_TIMEOUT_MS, OUTLINE_MAX_CHARS, OUTLINE_MAX_CHARS_CLOUD, QUESTION_HISTORY_MAX, SAFETY_TEXT_MAX_CHARS } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem, ContentToWorkerMessage, HelpRequestMessage, SafetyReason } from '../shared/messages.ts';
import { cleanQuestion, cleanSelection } from '../shared/redact.ts';
import { SAFETY_VERDICTS } from '../helper/provider.ts';
import type { GuidanceStep, HelperName, PageSummary, QuestionTarget, QuestionTurn, SafetyFacts, SafetyReport, SafetySign } from '../shared/types.ts';
import { buildOutline } from './outline.ts';
import { readSafetyFacts } from './safety-facts.ts';

export type HelpReason = Extract<HelpRequestMessage, { task: 'summary' }>['reason'];

// cloudProblem: why Gemini didn't answer, when another helper answered instead (22.3)
// answerNote: how an AI answer that was too hard at first was used (22.6)
interface AnsweredBy {
  answeredBy?: HelperName;
  cloudProblem?: CloudProblem;
  answerNote?: AnswerNote;
}

export type HelpOutcome =
  | ({ task: 'summary'; summary: PageSummary } & AnsweredBy)
  | ({ task: 'steps'; steps: GuidanceStep[] } & AnsweredBy)     // only steps whose selector matches exactly one element (5.12)
  // target: only when its selector matches exactly one element now (5.12, task 23.1)
  | ({ task: 'question'; answer: string; target?: QuestionTarget } & AnsweredBy)
  // the checked answer to "Is this safe?" (task 27.4); requestSafety() gives the no-AI result, with answeredBy 'local-fallback', when no AI answered
  | ({ task: 'safety' } & SafetyReport & AnsweredBy)
  // 'slow': no AI answered a question because Gemini was slow or busy every time (task 23.9)
  | 'failed'
  | 'slow';

const HELPER_NAMES: readonly HelperName[] = ['on-device', 'cloud', 'local-fallback'];
const ANSWER_NOTES: readonly AnswerNote[] = ['simpler', 'kept'];

/**
 * The provider named in a reply, or nothing for a name that is not one of ours, the checked
 * CloudProblem, and a known answerNote for an AI answer.
 */
function answeredByOf(value: unknown, problem: unknown, noteValue: unknown): AnsweredBy {
  const name = HELPER_NAMES.find((known) => known === value);
  if (name === undefined) return {};
  const cloudProblem = name === 'cloud' ? undefined : cloudProblemOf(problem);
  const answerNote = name === 'local-fallback' ? undefined : ANSWER_NOTES.find((known) => known === noteValue);
  return {
    answeredBy: name,
    ...(cloudProblem === undefined ? {} : { cloudProblem }),
    ...(answerNote === undefined ? {} : { answerNote }),
  };
}

export interface HelpRequesterOptions {
  send: (message: ContentToWorkerMessage) => Promise<unknown>;
  pageKey: () => string;
  doc?: Document;
  /** Whether a website is one that the Caregiver trusts (17.4), for the facts of requestSafety(). */
  isTrusted?: (host: string) => boolean;
  /**
   * The outline cap for the next request: OUTLINE_MAX_CHARS_CLOUD while Gemini is chosen in
   * TabSettings, and OUTLINE_MAX_CHARS otherwise, the default (task 23.5).
   */
  outlineMaxChars?: () => number;
}

/** The result of requestSafety(): always a verdict, a summary, and signs, and who answered. */
export type SafetyOutcome = Extract<HelpOutcome, { task: 'safety' }>;

export interface HelpRequester {
  /** Asks for a Page_Summary or Guidance_Steps. Resolves to 'failed' on an error, after HELP_TIMEOUT_MS, or when a newer request or cancel() replaces it. */
  requestHelp(task: 'summary' | 'steps', reason: HelpReason): Promise<HelpOutcome>;
  /**
   * Asks a typed question with a fresh outline and the last QUESTION_HISTORY_MAX turns (task
   * 23.1). The question is cleaned with cleanQuestion() first. Resolves as requestHelp() does.
   * `selection` (task 27.5) is the words that the User chose to ask about, cut by cleanSelection()
   * and sent only when it is not empty.
   */
  askQuestion(question: string, history: readonly QuestionTurn[], selection?: string): Promise<HelpOutcome>;
  /**
   * Asks "Is this safe?" about the Page now (task 27.4): a fresh outline with up to
   * SAFETY_TEXT_MAX_CHARS of main text, and the facts from the detectors. It resolves to the
   * checked AI answer with its "Answered by" data, or to the no-AI result built from the facts
   * (answeredBy 'local-fallback') when no AI answers, an answer is rejected, or the time runs out.
   * A request that cancel() or a newer request replaces also resolves to the no-AI result, so the
   * caller shows it only while its bubble is still open.
   */
  requestSafety(reason: SafetyReason): Promise<SafetyOutcome>;
  /** Drops the pending request, for a Speech_Bubble that the User closed (4.10). */
  cancel(): void;
}

function outcomeOf(reply: unknown, requestId: string, doc: Document): HelpOutcome {
  if (typeof reply !== 'object' || reply === null) return 'failed';
  const result = reply as {
    requestId?: unknown;
    ok?: unknown;
    task?: unknown;
    summary?: PageSummary;
    steps?: GuidanceStep[];
    answeredBy?: unknown;
    cloudProblem?: unknown;
    answerNote?: unknown;
    answer?: unknown;
    target?: unknown;
    slow?: unknown;
    verdict?: unknown;
    signs?: unknown;
  };
  if (result.requestId !== requestId) return 'failed';
  if (result.ok !== true) return result.slow === true ? 'slow' : 'failed';
  const by = answeredByOf(result.answeredBy, result.cloudProblem, result.answerNote);
  if (result.task === 'summary' && result.summary) return { task: 'summary', summary: result.summary, ...by };
  if (result.task === 'steps' && Array.isArray(result.steps)) {
    const steps = keepMatchingSteps(result.steps, doc);
    return steps.length > 0 ? { task: 'steps', steps, ...by } : 'failed';
  }
  if (result.task === 'question' && typeof result.answer === 'string') {
    const target = targetOf(result.target, doc);
    return { task: 'question', answer: result.answer, ...(target === null ? {} : { target }), ...by };
  }
  if (result.task === 'safety') {
    const report = safetyOf(result.verdict, result.summary, result.signs);
    return report === null ? 'failed' : { task: 'safety', ...report, ...by };
  }
  return 'failed';
}

/** The reply's verdict, summary, and signs, only when they are well formed. */
function safetyOf(verdict: unknown, summary: unknown, signs: unknown): SafetyReport | null {
  const known = SAFETY_VERDICTS.find((value) => value === verdict);
  if (known === undefined || typeof summary !== 'string' || !Array.isArray(signs)) return null;
  const kept: SafetySign[] = [];
  for (const item of signs as unknown[]) {
    const { sign, quote } = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>;
    if (typeof sign === 'string' && typeof quote === 'string') kept.push({ sign, quote });
  }
  return { verdict: known, summary, signs: kept };
}

/** The reply's target, only when it is well formed and its selector matches exactly one element. */
function targetOf(value: unknown, doc: Document): QuestionTarget | null {
  if (typeof value !== 'object' || value === null) return null;
  const { selector, label, safetyNote } = value as Record<string, unknown>;
  if (typeof selector !== 'string' || typeof label !== 'string' || onlyMatch(doc, selector) === null) return null;
  return { selector, label, ...(typeof safetyNote === 'string' ? { safetyNote } : {}) };
}

/**
 * A new request id. crypto.randomUUID() exists only on a secure Page, and a content script runs on
 * http: Pages too, where a Summon would fail without this fallback. The id only has to differ
 * from the ids of the requests before it, so getRandomValues() (which every Page has) is enough.
 */
function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function helpRequester({ send, pageKey, doc = document, outlineMaxChars = () => OUTLINE_MAX_CHARS, isTrusted }: HelpRequesterOptions): HelpRequester {
  let current: { id: string; settle: (outcome: HelpOutcome) => void } | null = null;

  function cancel(): void {
    current?.settle('failed');
    current = null;
  }

  type Ask =
    | { task: 'summary'; reason: HelpReason }
    | { task: 'steps' }
    | { task: 'question'; question: string; history: QuestionTurn[]; selection?: string }
    | { task: 'safety'; reason: SafetyReason; facts: SafetyFacts };

  function requestHelp(task: 'summary' | 'steps', reason: HelpReason): Promise<HelpOutcome> {
    return request(task === 'summary' ? { task, reason } : { task });
  }

  function askQuestion(question: string, history: readonly QuestionTurn[], selection?: string): Promise<HelpOutcome> {
    const turns = history.slice(-QUESTION_HISTORY_MAX).map((turn) => ({ question: cleanQuestion(turn.question), answer: turn.answer }));
    const words = cleanSelection(selection);
    return request({ task: 'question', question: cleanQuestion(question), history: turns, ...(words === '' ? {} : { selection: words }) });
  }

  async function requestSafety(reason: SafetyReason): Promise<SafetyOutcome> {
    let facts: SafetyFacts;
    try {
      facts = readSafetyFacts(doc, doc.location?.hostname ?? new URL(doc.URL).hostname, isTrusted);
    } catch {
      facts = { host: '', lookalikeBrand: null, techSupportScore: 0, brandLoginMismatch: false, knownSigns: [] };
    }
    const outcome = await request({ task: 'safety', reason, facts });
    if (typeof outcome === 'object' && outcome.task === 'safety') return outcome;
    return { task: 'safety', ...noAiSafety(facts), answeredBy: 'local-fallback' };
  }

  function request(ask: Ask): Promise<HelpOutcome> {
    cancel();
    const requestId = newRequestId();
    return new Promise<HelpOutcome>((resolve) => {
      let done = false;
      const settle = (outcome: HelpOutcome): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (current?.id === requestId) current = null;
        resolve(outcome);
      };
      const timer = setTimeout(() => settle('failed'), HELP_TIMEOUT_MS);
      current = { id: requestId, settle };
      let message: HelpRequestMessage;
      try {
        // built now, as the User acts (2.2); an "Is this safe?" check takes a larger excerpt of the main text (task 27.4)
        const outline = buildOutline(
          doc,
          ask.task === 'safety' ? { maxChars: OUTLINE_MAX_CHARS_CLOUD, textMaxChars: SAFETY_TEXT_MAX_CHARS } : { maxChars: outlineMaxChars() },
        );
        message = { type: 'help-request', requestId, pageKey: pageKey(), outline, ...ask };
      } catch {
        settle('failed');
        return;
      }
      send(message).then(
        (reply) => settle(outcomeOf(reply, requestId, doc)),
        () => settle('failed'),
      );
    });
  }

  return { requestHelp, askQuestion, requestSafety, cancel };
}
