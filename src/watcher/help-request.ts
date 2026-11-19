// The content script's side of a help request (design.md "Main flows", "Deadlines"; 2.2, 4.1,
// 4.6, 4.8, 5.13). The Page_Outline is built only when the User acts, and each request gets an
// id. A result comes back only for the latest request and only within HELP_TIMEOUT_MS of the
// User's action; anything later, or for an older id, is dropped.
import { cloudProblemOf } from '../helper/cloud-problem.ts';
import { keepMatchingSteps, onlyMatch } from '../helper/grounding.ts';
import { HELP_TIMEOUT_MS, OUTLINE_MAX_CHARS, QUESTION_HISTORY_MAX } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem, ContentToWorkerMessage, HelpRequestMessage } from '../shared/messages.ts';
import { cleanQuestion } from '../shared/redact.ts';
import type { GuidanceStep, HelperName, PageSummary, QuestionTarget, QuestionTurn } from '../shared/types.ts';
import { buildOutline } from './outline.ts';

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
  /**
   * The outline cap for the next request: OUTLINE_MAX_CHARS_CLOUD while Gemini is chosen in
   * TabSettings, and OUTLINE_MAX_CHARS otherwise, the default (task 23.5).
   */
  outlineMaxChars?: () => number;
}

export interface HelpRequester {
  /** Asks for a Page_Summary or Guidance_Steps. Resolves to 'failed' on an error, after HELP_TIMEOUT_MS, or when a newer request or cancel() replaces it. */
  requestHelp(task: 'summary' | 'steps', reason: HelpReason): Promise<HelpOutcome>;
  /**
   * Asks a typed question with a fresh outline and the last QUESTION_HISTORY_MAX turns (task
   * 23.1). The question is cleaned with cleanQuestion() first. Resolves as requestHelp() does.
   */
  askQuestion(question: string, history: readonly QuestionTurn[]): Promise<HelpOutcome>;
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
  return 'failed';
}

/** The reply's target, only when it is well formed and its selector matches exactly one element. */
function targetOf(value: unknown, doc: Document): QuestionTarget | null {
  if (typeof value !== 'object' || value === null) return null;
  const { selector, label, safetyNote } = value as Record<string, unknown>;
  if (typeof selector !== 'string' || typeof label !== 'string' || onlyMatch(doc, selector) === null) return null;
  return { selector, label, ...(typeof safetyNote === 'string' ? { safetyNote } : {}) };
}

export function helpRequester({ send, pageKey, doc = document, outlineMaxChars = () => OUTLINE_MAX_CHARS }: HelpRequesterOptions): HelpRequester {
  let current: { id: string; settle: (outcome: HelpOutcome) => void } | null = null;

  function cancel(): void {
    current?.settle('failed');
    current = null;
  }

  type Ask = { task: 'summary'; reason: HelpReason } | { task: 'steps' } | { task: 'question'; question: string; history: QuestionTurn[] };

  function requestHelp(task: 'summary' | 'steps', reason: HelpReason): Promise<HelpOutcome> {
    return request(task === 'summary' ? { task, reason } : { task });
  }

  function askQuestion(question: string, history: readonly QuestionTurn[]): Promise<HelpOutcome> {
    const turns = history.slice(-QUESTION_HISTORY_MAX).map((turn) => ({ question: cleanQuestion(turn.question), answer: turn.answer }));
    return request({ task: 'question', question: cleanQuestion(question), history: turns });
  }

  function request(ask: Ask): Promise<HelpOutcome> {
    cancel();
    const requestId = crypto.randomUUID();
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
        const outline = buildOutline(doc, { maxChars: outlineMaxChars() });   // built now, as the User acts (2.2)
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

  return { requestHelp, askQuestion, cancel };
}
