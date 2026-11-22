// Builds the text of each Helper request to an AI_Model (design.md "Helper", "Prompt contract";
// 6.4, 6.8). The only page content in a request is the Page_Outline as JSON between OUTLINE_TAGS,
// with no Struggle_Signals, settings, or full URL. HELPER_INSTRUCTIONS go to the model
// separately, as its system instructions, such as in the on-device provider's base session.
// A question request (task 23.1) also holds the User's question and earlier turns between
// QUESTION_TAGS, as data.
import { QUESTION_HISTORY_MAX } from '../shared/constants.ts';
import { cleanQuestion, cleanSelection } from '../shared/redact.ts';
import type { HelpTask, OutlineField, PageOutline } from '../shared/types.ts';
import type { AnyAnswer, QuestionInput } from './provider.ts';
import { cleanFacts } from './safety.ts';
import { ANSWER_TAGS, EVIDENCE_RETRY, FACT_TAGS, HEADER_TIP, OUTLINE_TAGS, QUESTION_TAGS, REWRITE_INSTRUCTIONS, SELECTION_INSTRUCTIONS, TASK_INSTRUCTIONS } from './text.ts';

type OutlineKey =
  | keyof PageOutline
  | keyof PageOutline['headings'][number]
  | keyof PageOutline['forms'][number]
  | keyof OutlineField
  | keyof PageOutline['dialogs'][number]
  | keyof PageOutline['links'][number];

/**
 * Every property name in a PageOutline, at any depth. JSON.stringify() keeps only these, in this
 * order, so a property that the type lacks, such as a field value, never reaches a model.
 */
const OUTLINE_KEYS = Object.keys({
  // What the User can act on comes before headings and body text (task 23.5). A dialog's own
  // `text` therefore comes after its buttons.
  domain: true, title: true, selector: true, label: true, type: true, autocomplete: true, required: true, filled: true,
  kind: true, hasError: true, search: true, submit: true, header: true, host: true, cookie: true, widget: true, visible: true, dialogs: true, forms: true,
  fields: true, formErrors: true, buttons: true, links: true, headings: true, level: true, text: true,
} satisfies Record<OutlineKey, true>);

/**
 * The outline as one line of JSON that JSON.parse() turns back into the same outline. Each "<"
 * is written as \u003c, so no page text can close OUTLINE_TAGS early or open a new tag, and each
 * one adds five characters to the length that buildOutline() capped at OUTLINE_MAX_CHARS.
 */
export function outlineJson(outline: PageOutline): string {
  return JSON.stringify(outline, OUTLINE_KEYS).replaceAll('<', '\\u003c');
}

/**
 * The question as one line of JSON (task 23.1): the question and at most QUESTION_HISTORY_MAX
 * earlier turns, each question run through cleanQuestion() again, and only these fields. Each
 * "<" is written as \u003c, as in outlineJson(), so no typed text can close QUESTION_TAGS. A
 * question about selected words (task 27.5) also holds `selection`, cut by cleanSelection(), as
 * data. A question without one has no `selection` field.
 */
export function questionJson(input: QuestionInput): string {
  const earlier = input.history.slice(-QUESTION_HISTORY_MAX).map((turn) => ({ question: cleanQuestion(turn.question), answer: turn.answer }));
  const selection = cleanSelection(input.selection);
  return JSON.stringify({ question: cleanQuestion(input.question), earlier, ...(selection === '' ? {} : { selection }) }).replaceAll('<', '\\u003c');
}

/**
 * The facts of a safety request as one line of JSON (task 27.4): only the five fact fields, as
 * cleanFacts() keeps them, with each "<" written as \u003c so no text can close FACT_TAGS.
 */
export function factsJson(input: QuestionInput | undefined): string {
  return JSON.stringify(cleanFacts(input?.facts)).replaceAll('<', '\\u003c');
}

/**
 * The request for one task: the outline between OUTLINE_TAGS, for a question the question
 * between QUESTION_TAGS, then the task's fixed instructions.
 */
export function helperPrompt(task: HelpTask, outline: PageOutline, question?: QuestionInput): string {
  const page = `${OUTLINE_TAGS.start}\n${outlineJson(outline)}\n${OUTLINE_TAGS.end}\n\n`;
  const asked = task === 'question' ? `${QUESTION_TAGS.start}\n${questionJson(question ?? { question: '', history: [] })}\n${QUESTION_TAGS.end}\n\n` : '';
  // The "top right" tip only when the outline has a header or navigation part (task 23.6).
  const tip = task === 'question' && hasHeader(outline) ? `\n${HEADER_TIP}` : '';
  // A question about selected words says how to treat the selection (task 27.5).
  const picked = task === 'question' && cleanSelection(question?.selection) !== '' ? `\n${SELECTION_INSTRUCTIONS}` : '';
  // The one retry of an answer whose quote was not in the outline says why (task 23.8).
  const retry = task === 'question' && question?.retry === 'evidence' ? `\n${EVIDENCE_RETRY}` : '';
  // A safety request holds the facts that the content script's detectors found, as data (task 27.4).
  const facts = task === 'safety' ? `${FACT_TAGS.start}\n${factsJson(question)}\n${FACT_TAGS.end}\n\n` : '';
  return `${page}${asked}${facts}${TASK_INSTRUCTIONS[task]}${picked}${tip}${retry}`;
}

/** Whether a button or link in the outline is marked `header`. */
function hasHeader(outline: PageOutline): boolean {
  return [...outline.buttons, ...outline.links].some((control) => control.header === true);
}

/** The answer's fields, and only those in its schema. */
function answerFields(answer: AnyAnswer): object {
  if ('steps' in answer) return { steps: answer.steps.map(({ selector, instruction }) => ({ selector, instruction })) };
  if ('verdict' in answer) {
    return { verdict: answer.verdict, summary: answer.summary, signs: answer.signs.map(({ evidence, sign }) => ({ evidence, sign })) };
  }
  if ('answer' in answer) return { evidence: answer.evidence, answer: answer.answer, ...(answer.target === undefined ? {} : { target: answer.target }) };
  return { purpose: answer.purpose, wants: answer.wants, ...(answer.extra === undefined ? {} : { extra: answer.extra }) };
}

/** The answer as one line of JSON with only its schema's fields, with each "<" written as \u003c, as in outlineJson(). */
export function answerJson(answer: AnyAnswer): string {
  return JSON.stringify(answerFields(answer)).replaceAll('<', '\\u003c');
}

/**
 * The rewrite request for an answer that scored above PLAIN_GRADE_MAX (task 22.6): the model's
 * own checked answer between ANSWER_TAGS, then REWRITE_INSTRUCTIONS with its grade to one decimal.
 * It holds no outline and no other page text.
 */
export function rewritePrompt(answer: AnyAnswer, grade: number): string {
  const instructions = REWRITE_INSTRUCTIONS.replace('<grade>', grade.toFixed(1));
  return `${ANSWER_TAGS.start}\n${answerJson(answer)}\n${ANSWER_TAGS.end}\n\n${instructions}`;
}
