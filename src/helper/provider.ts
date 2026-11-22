// The Helper's provider interface and answer shapes (design.md "Helper", Key Decision 3). The
// On_Device_Model, the Cloud_Model, and the Local_Fallback each implement ModelProvider, so the
// router runs the Requirement 7 fallback chain over an ordered list of providers. Each answer
// shape is defined once, as a type and as the JSON schema that the Prompt API takes as
// `responseConstraint` and Gemini takes as `responseJsonSchema`.
import { MAX_STEPS } from '../shared/constants.ts';
import type { HelperName, HelpTask, PageOutline, QuestionTurn, SafetyFacts, SafetyVerdict } from '../shared/types.ts';

export interface ModelProvider {
  readonly name: HelperName;
  /**
   * Answers one task about the outline. The result is the answer's parsed JSON, not yet
   * checked: the router passes it to checkAnswer() before using it. The call rejects on an
   * error and when the signal aborts. The cloud provider calls onModel with the id of the
   * Gemini model that answered, for the Caregiver_Panel's test result (22.5). `accept` is the
   * router's own check: the cloud provider uses it to pick, among its hedged requests, the first
   * answer that passes (task 23.10). Other providers ignore it.
   */
  run(
    task: HelpTask,
    outline: PageOutline,
    signal: AbortSignal,
    onModel?: (model: string) => void,
    question?: QuestionInput,
    accept?: (raw: unknown) => boolean,
  ): Promise<unknown>;
  /**
   * Asks once more for the same answer in simpler words, for an answer that failed only on its
   * reading grade (task 22.6). The request holds the fixed instructions and the earlier checked
   * answer, and no page text. The result is unchecked, as with run(). AI providers only.
   */
  rewrite?(task: HelpTask, answer: AnyAnswer, grade: number, signal: AbortSignal, onModel?: (model: string) => void): Promise<unknown>;
}

/** The User's question and the earlier turns, for the `question` task only (task 23.1). */
export interface QuestionInput {
  question: string;
  history: readonly QuestionTurn[];
  /** Set only in the one retry of an answer whose evidence was not in the outline (task 23.8). */
  retry?: 'evidence';
  /**
   * For the `question` task only (task 27.5): the words the User selected on the Page and chose to
   * ask about. Each provider cleans it again with cleanSelection(), and no answer or cache holds it.
   */
  selection?: string;
  /**
   * For the `safety` task only (task 27.4): the facts from the content script's detectors. The
   * task has no question, so `question` is '' and `history` is empty. This input is the one
   * extra argument that every provider already takes, so the facts need no new plumbing.
   */
  facts?: SafetyFacts;
}

/**
 * The answer to a typed question: 1 to 3 sentences, the outline selector of the one element that
 * answers it, if any, and the evidence (task 23.7): a short quote of at most EVIDENCE_WORDS_MAX
 * words, copied from the outline, that supports the answer. It is empty only for an answer that
 * says it can't find the thing. checkAnswer() rejects any other answer whose evidence is empty or
 * is not in the outline, and no bubble shows the evidence.
 */
export interface QuestionAnswer {
  answer: string;
  target?: string;
  evidence: string;
}

/** What the Page is for and what it wants, one sentence each. The Page_Summary joins them. */
export interface SummaryAnswer {
  purpose: string;
  wants: string;
  extra?: string;
}

/** At most MAX_STEPS steps, in the order of the Helper's plan, each with a one-sentence instruction. */
export interface StepsAnswer {
  steps: { selector: string; instruction: string }[];
}

/**
 * The answer to "Is this safe?" (task 27.4): a verdict, a summary of at most 3 sentences and
 * SAFETY_SUMMARY_WORDS_MAX words that says what to do next, and up to SAFETY_SIGNS_MAX signs. Each
 * sign is one plain sentence of at most SAFETY_SIGN_WORDS_MAX words, with a short quote from the
 * outline as its evidence.
 */
export interface SafetyAnswer {
  verdict: SafetyVerdict;
  summary: string;
  signs: { sign: string; evidence: string }[];
}

/** The answer type of each task. */
export interface AnswerOf {
  summary: SummaryAnswer;
  steps: StepsAnswer;
  question: QuestionAnswer;
  safety: SafetyAnswer;
}

/** Any task's answer. */
export type AnyAnswer = AnswerOf[HelpTask];

/** The part of JSON Schema that the answer schemas use, which the Prompt API and Gemini both support. */
export type JsonSchema =
  | { readonly type: 'string'; readonly enum?: readonly string[] }
  | { readonly type: 'array'; readonly items: JsonSchema; readonly maxItems?: number }
  | {
      readonly type: 'object';
      readonly properties: Readonly<Record<string, JsonSchema>>;
      readonly required: readonly string[];
      readonly additionalProperties: false;
    };

/** The most words in a question answer's `evidence` (task 23.7). */
export const EVIDENCE_WORDS_MAX = 12;

/** The limits of a safety answer (task 27.4). */
export const SAFETY_SIGNS_MAX = 3;
export const SAFETY_SIGN_WORDS_MAX = 20;
export const SAFETY_SUMMARY_SENTENCES_MAX = 3;
export const SAFETY_SUMMARY_WORDS_MAX = 40;

/** The four verdicts, in the order that the schema lists them. */
export const SAFETY_VERDICTS: readonly SafetyVerdict[] = ['looks-ok', 'be-careful', 'looks-like-a-scam', 'not-sure'];

const TEXT: JsonSchema = { type: 'string' };

/** The JSON schema of each task's answer. Gemini keeps the property order given here. */
export const ANSWER_SCHEMAS: Readonly<Record<HelpTask, JsonSchema>> = {
  summary: {
    type: 'object',
    properties: { purpose: TEXT, wants: TEXT, extra: TEXT },
    required: ['purpose', 'wants'],
    additionalProperties: false,
  },
  steps: {
    type: 'object',
    properties: {
      steps: {
        type: 'array',
        maxItems: MAX_STEPS,
        items: {
          type: 'object',
          properties: { selector: TEXT, instruction: TEXT },
          required: ['selector', 'instruction'],
          additionalProperties: false,
        },
      },
    },
    required: ['steps'],
    additionalProperties: false,
  },
  question: {
    type: 'object',
    // The evidence comes first, so the model quotes the page before it writes its answer.
    properties: { evidence: TEXT, answer: TEXT, target: TEXT },
    required: ['evidence', 'answer'],
    additionalProperties: false,
  },
  safety: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: SAFETY_VERDICTS },
      summary: TEXT,
      signs: {
        type: 'array',
        maxItems: SAFETY_SIGNS_MAX,
        items: {
          type: 'object',
          // The quote comes first in each sign, so the model finds it on the page before it writes the sign.
          properties: { evidence: TEXT, sign: TEXT },
          required: ['evidence', 'sign'],
          additionalProperties: false,
        },
      },
    },
    required: ['verdict', 'summary', 'signs'],
    additionalProperties: false,
  },
};
