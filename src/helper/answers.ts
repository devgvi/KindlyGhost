// Checks each AI_Model answer before the Helper uses it (design.md "Helper", "Answer checks";
// 4.3 to 4.5, 4.9, 5.4, 15.6). An answer passes when it matches its JSON schema, each step is one
// sentence and the summary 2 or 3 in Plain_Language, and it holds no Microsoft_Mark that the outline's
// text lacks. The router moves on to the next provider when an answer fails. Selectors are
// checked against the outline later, in grounding.ts (5.11). A failure on the reading grade alone
// carries the grade, so runChain() can ask for a rewrite (task 22.6).
import { PLAIN_GRADE_MAX } from '../shared/constants.ts';
import { findMicrosoftMarks } from '../shared/microsoft-marks.ts';
import { checkPlainLanguage, splitSentences } from '../shared/plain-language.ts';
import { cleanSelection } from '../shared/redact.ts';
import type { AnswerProblem } from '../shared/messages.ts';
import type { HelpTask, PageOutline } from '../shared/types.ts';
import {
  ANSWER_SCHEMAS,
  EVIDENCE_WORDS_MAX,
  SAFETY_SIGN_WORDS_MAX,
  SAFETY_SUMMARY_SENTENCES_MAX,
  SAFETY_SUMMARY_WORDS_MAX,
  type AnswerOf,
  type JsonSchema,
  type QuestionAnswer,
  type SafetyAnswer,
  type StepsAnswer,
  type SummaryAnswer,
} from './provider.ts';
import { claimsWithoutLikelihood, definiteClaim, saysWhatToDo } from './safety.ts';
import { FALLBACK_QUESTION } from './text.ts';

/** Why an answer failed its checks. The name is safe to log, because it holds no page text. */
export type { AnswerProblem };

/**
 * The result of the checks. An answer whose only problem is its reading grade fails with
 * 'reading-grade', its highest field grade, and the checked answer, so runChain() can ask for a
 * rewrite or keep it within AI_GRADE_TOLERANCE (task 22.6). Any other problem wins over the grade.
 */
export type AnswerCheck<T> =
  | { ok: true; answer: T }
  | { ok: false; problem: Exclude<AnswerProblem, 'reading-grade'> }
  | { ok: false; problem: 'reading-grade'; grade: number; answer: T };

/** A field's problem other than its grade, or its grade when it has none. */
type FieldCheck = { problem: Exclude<AnswerProblem, 'reading-grade'> } | { grade: number };

/** What the sentence checks need from the outline. */
interface SentenceContext {
  readonly domain: string;
  /** Outline texts that hold a double quote mark, straightened, longest first. */
  readonly quotedTexts: readonly string[];
  /** The Microsoft_Marks that the outline's text holds, which answers may repeat (15.6). */
  readonly marks: ReadonlySet<string>;
}

/** The curly double quote marks, which checkPlainLanguage() pairs as it pairs straight ones. */
const CURLY_QUOTES = /[“”]/g;

function matchesSchema(value: unknown, schema: JsonSchema): boolean {
  switch (schema.type) {
    case 'string':
      return typeof value === 'string' && (schema.enum === undefined || schema.enum.includes(value));
    case 'array':
      return (
        Array.isArray(value) &&
        value.length <= (schema.maxItems ?? Infinity) &&
        value.every((item) => matchesSchema(item, schema.items))
      );
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
      return (
        schema.required.every((key) => Object.hasOwn(value, key)) &&
        Object.entries(value).every(([key, item]) => {
          const property = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
          return property !== undefined && matchesSchema(item, property);
        })
      );
    }
  }
}

/**
 * The outline with the words that the User selected (task 27.5) added to its texts, for the answer
 * checks only: a quote (the `evidence`) of a question about the selection may come from the
 * selection or from the page. The outline that goes to a model is not changed.
 */
export function withSelection(outline: PageOutline, selection: string | undefined): PageOutline {
  const text = cleanSelection(selection);
  return text === '' ? outline : { ...outline, text: [...outline.text, text] };
}

/** Every page text in the outline: all of it but the selectors and the field types. */
function outlineTexts(outline: PageOutline): string[] {
  const controls = [
    ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons]),
    ...outline.dialogs.flatMap((dialog) => dialog.buttons),
    ...outline.buttons,
    ...outline.links,
  ];
  return [
    outline.domain,
    outline.title,
    ...outline.headings.map((heading) => heading.text),
    ...outline.text,
    ...outline.dialogs.map((dialog) => dialog.text),
    ...outline.formErrors,
    ...controls.map((control) => control.label),
    ...outline.links.map((link) => link.host),
  ];
}

function sentenceContext(outline: PageOutline): SentenceContext {
  const texts = outlineTexts(outline);
  const quoted = new Set(texts.map((text) => text.replace(CURLY_QUOTES, '"')).filter((text) => text.includes('"')));
  return {
    domain: outline.domain,
    quotedTexts: [...quoted].sort((a, b) => b.length - a.length),
    marks: new Set(findMicrosoftMarks(texts.join('\n'))),
  };
}

/**
 * The copy of the text that the Plain_Language check scores. Its quote marks are straightened,
 * and each quote mark inside an outline text that the text quotes whole becomes an apostrophe.
 * A label such as 12" pizza then pairs as one quoted label, so it cannot shift the pairing of
 * the quote marks after it and hide a sentence break inside a false label.
 */
function scoringCopy(text: string, quotedTexts: readonly string[]): string {
  let copy = text.replace(CURLY_QUOTES, '"');
  for (const quoted of quotedTexts) {
    const label = `"${quoted.replaceAll('"', "'")}"`;
    copy = copy.replaceAll(`"${quoted}"`, () => label);
  }
  return copy;
}

/** The most sentences that a whole Page_Summary may have (4.4). */
const SUMMARY_SENTENCES_MAX = 3;

/**
 * A field's problem other than its grade, or else its Flesch-Kincaid grade. It must have 1 to
 * maxSentences sentences: 1 for a Guidance_Step (5.4).
 */
function fieldCheck(text: string, context: SentenceContext, maxSentences = 1): FieldCheck {
  const scored = scoringCopy(text, context.quotedTexts);
  if ((scored.match(/"/g)?.length ?? 0) % 2 !== 0) return { problem: 'quote-marks' };
  const result = checkPlainLanguage(scored, { domain: context.domain });
  if (result.sentences.length < 1 || result.sentences.length > maxSentences) return { problem: 'sentence-count' };
  if (findMicrosoftMarks(text).some((mark) => !context.marks.has(mark))) return { problem: 'microsoft-mark' };
  return { grade: result.grade };
}

/** The pass, or the 'reading-grade' failure with the highest field grade, for an answer with no other problem. */
function byGrade<T>(answer: T, grade: number): AnswerCheck<T> {
  return grade <= PLAIN_GRADE_MAX ? { ok: true, answer } : { ok: false, problem: 'reading-grade', grade, answer };
}

/**
 * The problem with one sentence of Helper text about this outline, or null when it has none. It
 * must be exactly one sentence that passes checkPlainLanguage(), with each quoted label and the
 * outline's domain scored as one one-syllable word, and every Microsoft_Mark in it must also be
 * in the outline's text (15.6). Its double quote marks must pair up once the quote marks inside
 * quoted outline texts are set aside, or it fails with 'quote-marks', because its labels could
 * not be scored.
 */
export function sentenceProblem(text: string, outline: PageOutline): AnswerProblem | null {
  const check = fieldCheck(text, sentenceContext(outline));
  if ('problem' in check) return check.problem;
  return check.grade <= PLAIN_GRADE_MAX ? null : 'reading-grade';
}

/**
 * The Flesch-Kincaid grade that the checks give an answer's text of up to 3 sentences, scored as
 * checkAnswer() scores it, or null when it fails a check other than the grade. For
 * tools/check-real-sites.ts (task 23.4).
 */
export function answerGrade(text: string, outline: PageOutline): number | null {
  const check = fieldCheck(text, sentenceContext(outline), SUMMARY_SENTENCES_MAX);
  return 'grade' in check ? check.grade : null;
}

/** The Page_Summary text of an answer: its sentences in order, joined by spaces. */
export function summaryText(answer: SummaryAnswer): string {
  return [answer.purpose, answer.wants, answer.extra]
    .flatMap((part) => (part === undefined ? [] : [part.trim()]))
    .join(' ');
}

function checkSummary(raw: unknown, outline: PageOutline): AnswerCheck<SummaryAnswer> {
  if (!matchesSchema(raw, ANSWER_SCHEMAS.summary)) return { ok: false, problem: 'schema' };
  const { purpose, wants, extra } = raw as SummaryAnswer;
  // A model can fill an optional field with an empty string, which counts as leaving it out.
  const answer: SummaryAnswer = extra === undefined || extra.trim() === '' ? { purpose, wants } : { purpose, wants, extra };
  const context = sentenceContext(outline);
  const fields = answer.extra === undefined ? [purpose, wants] : [purpose, wants, answer.extra];
  // A field may hold more than one sentence while the whole summary stays within 1 to 3 (4.4,
  // task 22.4). Each field needs at least one, so the purpose and the want are both stated (4.3, 4.5).
  const fieldMax = SUMMARY_SENTENCES_MAX - (fields.length - 1);
  let sentences = 0;
  let grade = -Infinity;
  for (const field of fields) {
    const check = fieldCheck(field, context, fieldMax);
    if ('problem' in check) return { ok: false, problem: check.problem };
    grade = Math.max(grade, check.grade);
    sentences += splitSentences(scoringCopy(field, context.quotedTexts), { domain: context.domain }).length;
  }
  // The joined text keeps each field's sentences apart, so no field runs into the next one.
  const joined = scoringCopy(summaryText(answer), context.quotedTexts);
  if (sentences > SUMMARY_SENTENCES_MAX || splitSentences(joined, { domain: context.domain }).length !== sentences) {
    return { ok: false, problem: 'sentence-count' };
  }
  return byGrade(answer, grade);
}

function checkSteps(raw: unknown, outline: PageOutline): AnswerCheck<StepsAnswer> {
  if (!matchesSchema(raw, ANSWER_SCHEMAS.steps)) return { ok: false, problem: 'schema' };
  const steps = (raw as StepsAnswer).steps.map(({ selector, instruction }) => ({ selector, instruction }));
  const context = sentenceContext(outline);
  let grade = -Infinity;
  for (const step of steps) {
    const check = fieldCheck(step.instruction, context);
    if ('problem' in check) return { ok: false, problem: check.problem };
    grade = Math.max(grade, check.grade);
  }
  return byGrade({ steps }, grade);
}

/** The most sentences that an answer to a typed question may have (task 23.1). */
const QUESTION_SENTENCES_MAX = 3;

/** Apostrophes and single quote marks, straight and curly, which the evidence check drops, so "don't" and "dont" match. */
const APOSTROPHES = /['‘’`´]/g;

/** An ellipsis, as one character or as three or more dots, which joins the parts of a quote (task 23.8). */
const ELLIPSIS = /…|\.{3,}/;

/**
 * The text for the evidence check (task 23.8): lower case, with apostrophes dropped and every
 * other run of characters that are not letters or digits, such as punctuation, double quote
 * marks, ellipses, and spaces, as one space.
 */
export function evidenceForm(text: string): string {
  return text.toLowerCase().replace(APOSTROPHES, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The parts of a quote that an ellipsis joins, each in evidenceForm(), without empty ones. */
function quoteParts(evidence: string): string[] {
  return evidence.split(new RegExp(ELLIPSIS, 'g')).map(evidenceForm).filter((part) => part !== '');
}

/** The outline texts in evidenceForm(), each with a space at both ends, so a quote matches whole words only. */
function evidenceTexts(outline: PageOutline): string[] {
  return outlineTexts(outline).map((text) => ` ${evidenceForm(text)} `);
}

/** The most words in a row that two word lists share. */
function longestRun(a: readonly string[], b: readonly string[]): number {
  let best = 0;
  let previous = new Array<number>(b.length + 1).fill(0);
  for (const word of a) {
    const current = new Array<number>(b.length + 1).fill(0);
    for (let index = 0; index < b.length; index += 1) {
      if (b[index] === word) {
        current[index + 1] = (previous[index] ?? 0) + 1;
        best = Math.max(best, current[index + 1] ?? 0);
      }
    }
    previous = current;
  }
  return best;
}

/**
 * The outline text that shares the longest run of words with the evidence, and how many words
 * that is, or null when no text shares a word (task 23.8). For tools/check-real-sites.ts only,
 * so a rejected quote can be compared with the page.
 */
export function closestOutlineText(evidence: string, outline: PageOutline): { text: string; words: number } | null {
  const wordsOf = (text: string): string[] => evidenceForm(text).split(' ').filter((word) => word !== '');
  const quote = wordsOf(evidence);
  let best: { text: string; words: number } | null = null;
  for (const text of outlineTexts(outline)) {
    const words = longestRun(quote, wordsOf(text));
    if (words > 0 && (best === null || words > best.words)) best = { text, words };
  }
  return best;
}

/** Whether the answer says that the page does not show what was asked, or is the Local_Fallback's own reply. Neither states a fact about the page. */
function makesNoClaim(text: string): boolean {
  const form = evidenceForm(text);
  return /^i (cant|can not|cannot) find\b/.test(form) || form === evidenceForm(FALLBACK_QUESTION);
}

/**
 * Whether the evidence looks like a piece of the outline's own data, such as "required":false,
 * in place of page words (task 23.9): it holds a quote mark followed by a colon, a brace, or a
 * backslash before a quote mark.
 */
export function looksLikeJson(evidence: string): boolean {
  return /["“”]\s*:|[{}]|\\["“”]/.test(evidence);
}

/** Whether the answer says that nothing on the page needs filling in (task 23.9). */
function saysNothingToFill(text: string): boolean {
  const form = evidenceForm(text);
  return /\bfill/.test(form) && /\b(nothing|no boxes|no box|no fields|no field|dont|do not|doesnt|does not|no need)\b/.test(form);
}

/** Whether any field in the outline must be filled in. */
const hasRequiredField = (outline: PageOutline): boolean => outline.forms.some((form) => form.fields.some((field) => field.required));

/**
 * The first EVIDENCE_WORDS_MAX words of the quote, kept in its ellipsis parts (task 23.9), so a
 * long quote can still be checked by its start.
 */
function firstWords(parts: readonly string[]): string[] {
  const kept: string[] = [];
  let left = EVIDENCE_WORDS_MAX;
  for (const part of parts) {
    if (left <= 0) break;
    const words = part.split(' ');
    kept.push(words.slice(0, left).join(' '));
    left -= words.length;
  }
  return kept;
}

/**
 * Whether the evidence supports the answer (task 23.7). An answer that makes no claim needs none,
 * and neither does one that says nothing needs filling in on a page with no required field
 * (task 23.9). Any other answer needs a quote whose words appear in a row inside one outline
 * text: the title, the domain, a heading, a text entry, a dialog's text, a form error, a
 * control's label, or a link's host. Case, punctuation, quote marks, ellipses, and spaces don't
 * count (task 23.8). A quote whose parts an ellipsis joins passes when each part is in the
 * outline. A quote longer than EVIDENCE_WORDS_MAX words passes when it is in the outline whole,
 * or else when its first EVIDENCE_WORDS_MAX words are (task 23.9). A quote that looks like the
 * outline's own data, such as "required":false, never passes. Nothing looser counts, so a
 * made-up quote still fails.
 */
export function hasEvidence(answer: string, evidence: string, outline: PageOutline): boolean {
  if (makesNoClaim(answer)) return true;
  if (looksLikeJson(evidence)) return false;
  const parts = quoteParts(evidence);
  if (parts.length === 0) return saysNothingToFill(answer) && !hasRequiredField(outline);
  return partsFound(parts, outline);
}

/** Whether every part of the quote is in one outline text, or else the first EVIDENCE_WORDS_MAX words of a longer quote are (task 23.9). */
function partsFound(parts: readonly string[], outline: PageOutline): boolean {
  const texts = evidenceTexts(outline);
  const found = (quote: readonly string[]): boolean => quote.every((part) => texts.some((text) => text.includes(` ${part} `)));
  if (found(parts)) return true;
  return parts.join(' ').split(' ').length > EVIDENCE_WORDS_MAX && found(firstWords(parts));
}

/**
 * Whether a non-empty quote is found in the outline, with the same fair match as hasEvidence()
 * (tasks 23.8, 23.9), for the signs of a safety answer (task 27.4). An empty quote never counts,
 * and neither does one that looks like the outline's own data.
 */
export function quoteFound(evidence: string, outline: PageOutline): boolean {
  if (looksLikeJson(evidence)) return false;
  const parts = quoteParts(evidence);
  return parts.length > 0 && partsFound(parts, outline);
}

/**
 * An answer to a typed question (task 23.1): 1 to 3 Plain_Language sentences, and evidence from
 * the outline for any claim (task 23.7). A blank `target` counts as none. The target is only a
 * selector, so it is not scored; grounding.ts keeps it only when it is in the outline.
 */
function checkQuestion(raw: unknown, outline: PageOutline): AnswerCheck<QuestionAnswer> {
  if (!matchesSchema(raw, ANSWER_SCHEMAS.question)) return { ok: false, problem: 'schema' };
  const { answer: text, target, evidence } = raw as QuestionAnswer;
  const answer: QuestionAnswer = target === undefined || target.trim() === '' ? { answer: text, evidence } : { answer: text, target, evidence };
  const check = fieldCheck(text, sentenceContext(outline), QUESTION_SENTENCES_MAX);
  if ('problem' in check) return { ok: false, problem: check.problem };
  // An answer with no proof in the outline is never kept, however easy it reads (task 23.7).
  if (!hasEvidence(text, evidence, outline)) return { ok: false, problem: 'evidence' };
  return byGrade(answer, check.grade);
}

/** The number of words that checkPlainLanguage() counts in the text, as checkAnswer() scores it. */
function wordsIn(text: string, context: SentenceContext): number {
  return checkPlainLanguage(scoringCopy(text, context.quotedTexts), { domain: context.domain }).wordCount;
}

/**
 * An answer to "Is this safe?" (task 27.4). The checks, in this order: the schema; a summary of
 * 1 to 3 sentences and at most SAFETY_SUMMARY_WORDS_MAX words; at most SAFETY_SIGNS_MAX signs,
 * each exactly one sentence of at most SAFETY_SIGN_WORDS_MAX words, with a quote found in the
 * outline (evidence); wording that never claims for sure that a page is a scam, fake, a fraud,
 * or phishing, names a scam only with a likelihood word, and says what to do next; and then the
 * reading grade. A verdict of "looks-like-a-scam" needs at least one sign.
 */
function checkSafety(raw: unknown, outline: PageOutline): AnswerCheck<SafetyAnswer> {
  if (!matchesSchema(raw, ANSWER_SCHEMAS.safety)) return { ok: false, problem: 'schema' };
  const { verdict, summary, signs } = raw as SafetyAnswer;
  const answer: SafetyAnswer = { verdict, summary, signs: signs.map(({ sign, evidence }) => ({ sign, evidence: evidence.trim() })) };
  const context = sentenceContext(outline);
  let grade = -Infinity;
  const summaryCheck = fieldCheck(summary, context, SAFETY_SUMMARY_SENTENCES_MAX);
  if ('problem' in summaryCheck) return { ok: false, problem: summaryCheck.problem };
  if (wordsIn(summary, context) > SAFETY_SUMMARY_WORDS_MAX) return { ok: false, problem: 'sentence-count' };
  grade = Math.max(grade, summaryCheck.grade);
  for (const { sign } of answer.signs) {
    const check = fieldCheck(sign, context);
    if ('problem' in check) return { ok: false, problem: check.problem };
    if (wordsIn(sign, context) > SAFETY_SIGN_WORDS_MAX) return { ok: false, problem: 'sentence-count' };
    grade = Math.max(grade, check.grade);
  }
  // Every sign needs a quote that is on the page, and a verdict that warns needs at least one sign.
  if (!answer.signs.every(({ evidence }) => quoteFound(evidence, outline))) return { ok: false, problem: 'evidence' };
  if (verdict === 'looks-like-a-scam' && answer.signs.length === 0) return { ok: false, problem: 'evidence' };
  // Wording: no sure claim anywhere, a likelihood word wherever a scam is named, and a next step in the summary.
  const texts = [summary, ...answer.signs.map(({ sign }) => sign)];
  if (texts.some((text) => definiteClaim(text) || claimsWithoutLikelihood(text)) || !saysWhatToDo(summary)) return { ok: false, problem: 'wording' };
  return byGrade(answer, grade);
}

/**
 * The text with the first letter of each sentence in capitals (task 23.5): the first letter of
 * the text, and the first letter after a ".", "?", or "!" and a space. A sentence that starts
 * with a quote mark is left as it is, and nothing between quote marks changes, so quoted labels
 * stay letter for letter.
 */
export function capitalizeSentences(text: string): string {
  let result = '';
  let inQuote = false;
  let atStart = true;
  let afterEnd = false;
  for (const char of text) {
    if (atStart && !/\s/.test(char)) {
      atStart = false;
      if (!inQuote && /\p{Ll}/u.test(char)) {
        result += char.toUpperCase();
        continue;
      }
    }
    if (char === '"' || char === '“' || char === '”') inQuote = char === '“' ? true : char === '”' ? false : !inQuote;
    if (!inQuote && afterEnd && /\s/.test(char)) atStart = true;
    afterEnd = !inQuote && /[.?!]/.test(char);
    result += char;
  }
  return result;
}

/** An AI_Model answer that passed its checks, with each text's sentences starting in capitals (task 23.5). */
export function tidyAnswer<T extends HelpTask>(task: T, answer: AnswerOf[T]): AnswerOf[T] {
  if (task === 'question') {
    const { answer: text, ...rest } = answer as QuestionAnswer;
    return { ...rest, answer: capitalizeSentences(text) } as AnswerOf[T];
  }
  if (task === 'steps') {
    const { steps } = answer as StepsAnswer;
    return { steps: steps.map((step) => ({ ...step, instruction: capitalizeSentences(step.instruction) })) } as AnswerOf[T];
  }
  if (task === 'safety') {
    const { verdict, summary, signs } = answer as SafetyAnswer;
    return { verdict, summary: capitalizeSentences(summary), signs: signs.map(({ sign, evidence }) => ({ sign: capitalizeSentences(sign), evidence })) } as AnswerOf[T];
  }
  const { purpose, wants, extra } = answer as SummaryAnswer;
  const tidy: SummaryAnswer = { purpose: capitalizeSentences(purpose), wants: capitalizeSentences(wants) };
  if (extra !== undefined) tidy.extra = capitalizeSentences(extra);
  return tidy as AnswerOf[T];
}

/**
 * Checks a provider's raw answer to the task about this outline. A passing answer comes back as
 * a new object with the same fields, except that a blank `extra` or `target` is left out.
 */
export function checkAnswer<T extends HelpTask>(task: T, raw: unknown, outline: PageOutline): AnswerCheck<AnswerOf[T]> {
  if (task === 'question') return checkQuestion(raw, outline) as AnswerCheck<AnswerOf[T]>;
  if (task === 'safety') return checkSafety(raw, outline) as AnswerCheck<AnswerOf[T]>;
  return (task === 'summary' ? checkSummary(raw, outline) : checkSteps(raw, outline)) as AnswerCheck<AnswerOf[T]>;
}
