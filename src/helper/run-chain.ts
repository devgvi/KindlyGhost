// The Helper's chain rules (design.md "Helper", "Chain" and "Deadlines"; 7.3, 7.11, 7.14,
// 7.15), split from chain.ts for task 23.4. The router tries each provider in order. An error,
// an abort, or an answer that fails checkAnswer() moves it to the next one. Every model call
// aborts at the request's deadline, FALLBACK_RESERVE_MS before the User's HELP_TIMEOUT_MS ends,
// so the Local_Fallback still answers in time. Before the on-device AI, the cloud provider stops
// ON_DEVICE_RESERVE_MS earlier still, so the on-device AI gets its turn. An AI answer that fails
// only on reading grade gets one rewrite within the same provider's time. This file imports no
// provider, so tools/check-real-sites.ts can run it in Node with its own cloud provider.
import {
  AI_GRADE_TOLERANCE,
  CLOUD_TIMEOUT_MS,
  FALLBACK_RESERVE_MS,
  HELP_TIMEOUT_MS,
  ON_DEVICE_RESERVE_MS,
  REWRITE_MIN_MS,
} from '../shared/constants.ts';
import type { AnswerNote } from '../shared/messages.ts';
import type { HelpTask, PageOutline } from '../shared/types.ts';
import { checkAnswer, tidyAnswer } from './answers.ts';
import { answerRejected } from './cloud-problem.ts';
import type { AnswerOf, AnyAnswer, ModelProvider, QuestionInput } from './provider.ts';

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
}

/** The targets of an answer: a question's `target`, or each step's selector, in order. */
function targetsOf(answer: AnyAnswer): string[] {
  if ('steps' in answer) return answer.steps.map((step) => step.selector);
  if ('answer' in answer) return answer.target === undefined ? [] : [answer.target];
  return [];
}

/** The labels that the answer quotes in double quote marks. */
function quotedLabels(answer: AnyAnswer): Set<string> {
  const texts = 'steps' in answer ? answer.steps.map((step) => step.instruction) : 'answer' in answer ? [answer.answer] : [answer.purpose, answer.wants, answer.extra ?? ''];
  return new Set(texts.flatMap((text) => Array.from(text.matchAll(/["“]([^"”]+)["”]/g), (match) => match[1] as string)));
}

/** Whether a rewrite keeps the original's targets and every label that the original quoted (task 23.6). */
export function keepsMeaning(original: AnyAnswer, rewrite: AnyAnswer): boolean {
  if (targetsOf(original).join('\n') !== targetsOf(rewrite).join('\n')) return false;
  const kept = quotedLabels(rewrite);
  return [...quotedLabels(original)].every((label) => kept.has(label));
}

/** The answer to use after a too-hard first answer, and how it was used, or null to reject it. */
async function simplify<T extends HelpTask>(
  provider: ModelProvider,
  task: T,
  outline: PageOutline,
  first: { grade: number; answer: AnswerOf[T] },
  stopAt: number,
): Promise<{ answer: AnswerOf[T]; note: AnswerNote } | null> {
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
  return best.grade <= AI_GRADE_TOLERANCE ? { answer: best.answer, note: 'kept' } : null;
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
  for (const [index, provider] of chain.entries()) {
    const local = provider.name === 'local-fallback';
    const now = Date.now();
    const stopAt = providerDeadline(chain, index, deadline, now);
    if (!local && now >= stopAt) continue;
    let raw: unknown;
    try {
      raw = await untilDeadline(stopAt, (signal) => provider.run(task, outline, signal, undefined, question));
    } catch (error) {
      onError?.(provider.name, error);           // tells the router why, such as the cloud's CloudProblem (22.3)
      continue;                                  // an error or an abort: try the next provider
    }
    const check = checkAnswer(task, raw, outline);
    // After the checks, an AI answer's sentences start with capitals (task 23.5).
    const tidy = (answer: AnswerOf[T]): AnswerOf[T] => (local ? answer : tidyAnswer(task, answer));
    if (check.ok) return { answer: tidy(check.answer), provider: provider.name };
    // An AI answer that is only too hard gets one rewrite, or is kept within AI_GRADE_TOLERANCE
    // (task 22.6). The Local_Fallback is held to PLAIN_GRADE_MAX.
    if (!local && check.problem === 'reading-grade') {
      const used = await simplify(provider, task, outline, check, stopAt);
      if (used !== null) return { answer: tidy(used.answer), provider: provider.name, note: used.note };
    }
    // Names the failed check, so a rejected answer is not taken for a bad key (22.4).
    onError?.(provider.name, answerRejected(check.problem));
  }
  return null;
}
