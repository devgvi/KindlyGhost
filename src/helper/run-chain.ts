// The Helper's chain rules (design.md "Helper", "Chain" and "Deadlines"; 7.3, 7.11, 7.14,
// 7.15), split from chain.ts for task 23.4. The router tries each provider in order. An error,
// an abort, or an answer that fails checkAnswer() moves it to the next one. Every model call
// aborts at the request's deadline, FALLBACK_RESERVE_MS before the User's HELP_TIMEOUT_MS ends,
// so the Local_Fallback still answers in time. Before the on-device AI, the cloud provider stops
// ON_DEVICE_RESERVE_MS earlier still, so the on-device AI gets its turn. An AI answer that fails
// only on reading grade gets one rewrite within the same provider's time. A question answer whose
// quote is not in the outline gets one retry in the same way, and then CANT_FIND (task 23.8). This file imports no
// provider, so tools/check-real-sites.ts can run it in Node with its own cloud provider.
import {
  AI_GRADE_LIMIT_QUESTION,
  AI_GRADE_TOLERANCE,
  CLOUD_TIMEOUT_MS,
  EVIDENCE_RETRY_MIN_MS,
  FALLBACK_RESERVE_MS,
  HELP_TIMEOUT_MS,
  ON_DEVICE_RESERVE_MS,
  REWRITE_MIN_MS,
} from '../shared/constants.ts';
import type { AnswerNote } from '../shared/messages.ts';
import type { HelpTask, PageOutline } from '../shared/types.ts';
import { checkAnswer, tidyAnswer, withSelection, type AnswerCheck } from './answers.ts';
import { answerRejected } from './cloud-problem.ts';
import type { AnswerOf, AnyAnswer, ModelProvider, QuestionAnswer, QuestionInput } from './provider.ts';
import { CANT_FIND } from './text.ts';

/** The time at which every model call for a request aborts: the User's action time plus HELP_TIMEOUT_MS minus FALLBACK_RESERVE_MS. */
export const helpDeadline = (actionAt: number): number => actionAt + HELP_TIMEOUT_MS - FALLBACK_RESERVE_MS;

/**
 * When one provider in the chain must stop: at the request's deadline, less ON_DEVICE_RESERVE_MS
 * while the on-device AI still waits after it, and for the cloud also CLOUD_TIMEOUT_MS after it
 * starts. So each later provider, and the Local_Fallback last, still gets its share of the time.
 */
export function providerDeadline(chain: readonly ModelProvider[], index: number, deadline: number, now: number): number {
  const provider = chain[index];
  const onDeviceLater = chain.slice(index + 1).some((next) => next.name === 'on-device');
  const shared = onDeviceLater ? deadline - ON_DEVICE_RESERVE_MS : deadline;
  return provider?.name === 'cloud' ? Math.min(shared, now + CLOUD_TIMEOUT_MS) : shared;
}

export interface ChainAnswer<T extends HelpTask> {
  answer: AnswerOf[T];
  provider: ModelProvider['name'];
  /** Set only when an AI answer first scored above PLAIN_GRADE_MAX (task 22.6). */
  note?: AnswerNote;
  /**
   * Set only when the answer is CANT_FIND in place of an answer whose evidence was not in the
   * outline, even after one retry (task 23.8). For tools/check-real-sites.ts; the router leaves it out.
   */
  unchecked?: true;
  /**
   * For a question answer still above AI_GRADE_TOLERANCE after its rewrite (task 23.9): 'kept'
   * when it was kept within AI_GRADE_LIMIT_QUESTION, with the "kept" note, and 'too-hard' when
   * CANT_FIND took its place. For tools/check-real-sites.ts; the router leaves it out.
   */
  hardGrade?: 'kept' | 'too-hard';
}

/** Whether a raw answer passes every checkAnswer() check, for the cloud provider's hedged requests (task 23.10). */
export const passes =
  (task: HelpTask, outline: PageOutline): ((raw: unknown) => boolean) =>
  (raw) =>
    checkAnswer(task, raw, outline).ok;

/** The answer that stands in for one whose evidence was never found in the outline (task 23.8). */
const cantFind = (): QuestionAnswer => ({ answer: CANT_FIND, evidence: '' });

/**
 * The one retry of a question answer whose evidence was not in the outline (task 23.8): the same
 * request with EVIDENCE_RETRY added, only while EVIDENCE_RETRY_MIN_MS of the provider's time is left (task 23.9).
 * Its answer goes through the same checks. When it has no time, throws, aborts, or fails the
 * evidence check again, the answer is CANT_FIND with no target, so the User never sees an error.
 * Another failed check comes back as that check, so the chain moves on as usual. `checked` is
 * the outline that the answer is checked against: the outline, with any selected words (task 27.5).
 */
async function retryEvidence(
  provider: ModelProvider,
  outline: PageOutline,
  checked: PageOutline,
  question: QuestionInput | undefined,
  stopAt: number,
): Promise<AnswerCheck<QuestionAnswer> | { ok: 'unchecked' }> {
  if (stopAt - Date.now() < EVIDENCE_RETRY_MIN_MS) return { ok: 'unchecked' };
  const input: QuestionInput = { ...(question ?? { question: '', history: [] }), retry: 'evidence' };
  try {
    const raw = await untilDeadline(stopAt, (signal) => provider.run('question', outline, signal, undefined, input, passes('question', checked)));
    const check = checkAnswer('question', raw, checked);
    return !check.ok && check.problem === 'evidence' ? { ok: 'unchecked' } : check;
  } catch {
    return { ok: 'unchecked' };
  }
}

/** The targets of an answer: a question's `target`, or each step's selector, in order. */
function targetsOf(answer: AnyAnswer): string[] {
  if ('steps' in answer) return answer.steps.map((step) => step.selector);
  if ('answer' in answer) return answer.target === undefined ? [] : [answer.target];
  return [];
}

/** The sentences of an answer, whatever its task. */
function answerTexts(answer: AnyAnswer): string[] {
  if ('steps' in answer) return answer.steps.map((step) => step.instruction);
  if ('answer' in answer) return [answer.answer];
  if ('verdict' in answer) return [answer.summary, ...answer.signs.map(({ sign }) => sign)];
  return [answer.purpose, answer.wants, answer.extra ?? ''];
}

/** The labels that the answer quotes in double quote marks. */
function quotedLabels(answer: AnyAnswer): Set<string> {
  const texts = answerTexts(answer);
  return new Set(texts.flatMap((text) => Array.from(text.matchAll(/["“]([^"”]+)["”]/g), (match) => match[1] as string)));
}

/** Words of 5 or more letters that say little, which a rewrite may drop. */
const PLAIN_WORDS = new Set(['about', 'after', 'there', 'their', 'these', 'those', 'where', 'which', 'would', 'could', 'other', 'press', 'click', 'page', 'website']);

/** The lower-case words of 5 or more letters in the text, without the PLAIN_WORDS. */
function longWords(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{L}{5,}/gu) ?? []).filter((word) => !PLAIN_WORDS.has(word)));
}

/**
 * The key nouns of a question answer (task 23.7): its words of 5 or more letters that its
 * evidence also holds. A rewrite must keep them, so "shopping" does not become "buy cheap things".
 */
function keyNouns(answer: AnyAnswer): string[] {
  if (!('answer' in answer)) return [];
  const inEvidence = longWords(answer.evidence);
  return [...longWords(answer.answer)].filter((word) => inEvidence.has(word));
}

/**
 * Whether a rewrite keeps the original's targets, every label that the original quoted (task
 * 23.6), and every key noun of the original's evidence (task 23.7).
 */
export function keepsMeaning(original: AnyAnswer, rewrite: AnyAnswer): boolean {
  // A safety rewrite keeps the verdict and each sign's quote, in order (task 27.4).
  if ('verdict' in original) {
    if (!('verdict' in rewrite) || rewrite.verdict !== original.verdict) return false;
    if (rewrite.signs.map(({ evidence }) => evidence).join('\n') !== original.signs.map(({ evidence }) => evidence).join('\n')) return false;
  }
  if (targetsOf(original).join('\n') !== targetsOf(rewrite).join('\n')) return false;
  const kept = quotedLabels(rewrite);
  if (![...quotedLabels(original)].every((label) => kept.has(label))) return false;
  const words = 'answer' in rewrite ? longWords(rewrite.answer) : new Set<string>();
  return keyNouns(original).every((word) => words.has(word));
}

/** Whether the answer says what the Page is for: any summary, or a question answer that starts "This page is" or "This website is". */
function isPurposeAnswer(task: HelpTask, answer: AnyAnswer): boolean {
  return task === 'summary' || ('answer' in answer && /^\s*this (page|website|site) (is|gives|has)\b/i.test(answer.answer));
}

/** The answer to use after a too-hard first answer, and how it was used, or null to reject it. */
async function simplify<T extends HelpTask>(
  provider: ModelProvider,
  task: T,
  outline: PageOutline,
  first: { grade: number; answer: AnswerOf[T] },
  stopAt: number,
): Promise<{ answer: AnswerOf[T]; note: AnswerNote; above?: true } | null> {
  // A purpose answer within the tolerance stays as it is: a rewrite lost "shopping" and changed a purpose (task 23.7).
  if (first.grade <= AI_GRADE_TOLERANCE && isPurposeAnswer(task, first.answer)) return { answer: first.answer, note: 'kept' };
  let best = first;
  const rewrite = provider.rewrite?.bind(provider);
  // One rewrite, only while enough of this provider's time is left for it to finish.
  if (rewrite !== undefined && stopAt - Date.now() >= REWRITE_MIN_MS) {
    try {
      const raw = await untilDeadline(stopAt, (signal) => rewrite(task, first.answer, first.grade, signal));
      const check = checkAnswer(task, raw, outline);
      // A rewrite that moves the target or drops a quoted label changed the meaning (task 23.6).
      const same = (answer: AnswerOf[T]): boolean => keepsMeaning(first.answer, answer);
      if (check.ok && same(check.answer)) return { answer: check.answer, note: 'simpler' };
      if (!check.ok && check.problem === 'reading-grade' && check.grade < best.grade && same(check.answer)) best = check;
    } catch {
      // An error or an abort: the first answer may still be within the tolerance.
    }
  }
  if (best.grade <= AI_GRADE_TOLERANCE) return { answer: best.answer, note: 'kept' };
  // A question answer that passed every other check is kept up to AI_GRADE_LIMIT_QUESTION (task 23.9).
  if (task === 'question' && best.grade <= AI_GRADE_LIMIT_QUESTION) return { answer: best.answer, note: 'kept', above: true };
  return null;
}

/** Runs one model call with a signal that aborts at the deadline. Rejects on its error or abort. */
async function untilDeadline(deadline: number, call: (signal: AbortSignal) => Promise<unknown>): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
  try {
    return await call(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The first answer in the chain that passes checkAnswer(), and the provider that gave it, or
 * null when none did. Model calls stop at the deadline; the Local_Fallback answers at once and
 * runs even after it. onError gets each provider's error before the next provider runs. A
 * question task passes the question and earlier turns to each provider (task 23.1).
 */
export async function runChain<T extends HelpTask>(
  task: T,
  outline: PageOutline,
  chain: readonly ModelProvider[],
  deadline: number,
  onError?: (name: ModelProvider['name'], error: unknown) => void,
  question?: QuestionInput,
): Promise<ChainAnswer<T> | null> {
  // The answer checks also take the selected words of a question about a selection (task 27.5).
  const checked = withSelection(outline, question?.selection);
  for (const [index, provider] of chain.entries()) {
    const local = provider.name === 'local-fallback';
    const now = Date.now();
    const stopAt = providerDeadline(chain, index, deadline, now);
    if (!local && now >= stopAt) continue;
    let raw: unknown;
    try {
      // The cloud provider takes the first of its hedged answers that passes these checks (task 23.10).
      raw = await untilDeadline(stopAt, (signal) => provider.run(task, outline, signal, undefined, question, passes(task, checked)));
    } catch (error) {
      onError?.(provider.name, error);           // tells the router why, such as the cloud's CloudProblem (22.3)
      continue;                                  // an error or an abort: try the next provider
    }
    let check = checkAnswer(task, raw, checked);
    // After the checks, an AI answer's sentences start with capitals (task 23.5).
    const tidy = (answer: AnswerOf[T]): AnswerOf[T] => (local ? answer : tidyAnswer(task, answer));
    // A quote not found in the outline gets one retry, and then the plain CANT_FIND (task 23.8).
    if (task === 'question' && !local && !check.ok && check.problem === 'evidence') {
      const retried = await retryEvidence(provider, outline, checked, question, stopAt);
      if (retried.ok === 'unchecked') return { answer: cantFind() as AnswerOf[T], provider: provider.name, unchecked: true };
      check = retried as AnswerCheck<AnswerOf[T]>;
    }
    if (check.ok) return { answer: tidy(check.answer), provider: provider.name };
    // An AI answer that is only too hard gets one rewrite, or is kept within AI_GRADE_TOLERANCE
    // (task 22.6). The Local_Fallback is held to PLAIN_GRADE_MAX.
    if (!local && check.problem === 'reading-grade') {
      const used = await simplify(provider, task, checked, check, stopAt);
      if (used !== null) {
        return { answer: tidy(used.answer), provider: provider.name, note: used.note, ...(used.above === true ? { hardGrade: 'kept' as const } : {}) };
      }
      // A question answer too hard even for AI_GRADE_LIMIT_QUESTION is never shown as an error (task 23.9).
      if (task === 'question') return { answer: cantFind() as AnswerOf[T], provider: provider.name, hardGrade: 'too-hard' };
    }
    // Names the failed check, so a rejected answer is not taken for a bad key (22.4).
    onError?.(provider.name, answerRejected(check.problem));
  }
  return null;
}
