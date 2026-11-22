// The Helper router (design.md "Helper"; 4.1, 5.11, 6.5, 6.6, 6.10). It answers a help-request
// with the first checked answer in the provider chain, keeps only steps whose selector is in the
// outline, and adds the fixed SAFETY_NOTES, which no AI_Model writes.
import { SAFETY_NOTES } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem, HelpRequestMessage, HelpResult } from '../shared/messages.ts';
import type { GuidanceStep, ModelLocation, OnDeviceStatus, OutlineField, PageOutline, PageSummary, QuestionTarget, QuestionTurn } from '../shared/types.ts';
import { cleanSelection } from '../shared/redact.ts';
import { matchesWordList } from '../shared/words.ts';
import { summaryText } from './answers.ts';
import { helpDeadline, providerChain, runChain } from './chain.ts';
import { cloudProblemOf, isSlowProblem } from './cloud-problem.ts';
import { groundSteps, groundTarget, targetFromQuote } from './grounding.ts';
import type { ModelProvider, StepsAnswer, SummaryAnswer } from './provider.ts';
import { cleanFacts } from './safety.ts';
import { AUTOFILL_HINT } from './text.ts';

/** The Page_Summary, with the Safety_Note for the first Sensitive_Field or Payment_Field in page order (6.5). */
export function summaryFor(answer: SummaryAnswer, outline: PageOutline): PageSummary {
  const first = outline.forms.flatMap((form) => form.fields).find((field) => field.kind !== null);
  const text = summaryText(answer);
  return first?.kind ? { text, safetyNote: SAFETY_NOTES[first.kind] } : { text };
}

/** The autocomplete values of a name, address, phone, or email field (the last token, after any section word). */
const AUTOFILL_AUTOCOMPLETE: readonly string[] = [
  'name',
  'given-name',
  'family-name',
  'street-address',
  'address-line1',
  'address-line2',
  'address-level2',
  'postal-code',
  'country',
  'country-name',
  'tel',
  'email',
];
const AUTOFILL_TYPES: readonly string[] = ['email', 'tel'];
const AUTOFILL_LABEL_WORDS: readonly string[] = ['name', 'address', 'postcode', 'postal code', 'zip', 'city', 'phone', 'email'];

/**
 * Whether a field is a name, address, phone, or email field, from its autocomplete value, its
 * type, or its label as whole words. Sensitive_Fields and Payment_Fields never count, and
 * neither does a password field.
 */
export function isAutofillField(field: OutlineField): boolean {
  if (field.kind !== null || field.type === 'password') return false;
  const token = (field.autocomplete ?? '').split(/\s+/).pop() ?? '';
  return AUTOFILL_AUTOCOMPLETE.includes(token) || AUTOFILL_TYPES.includes(field.type) || matchesWordList(field.label, AUTOFILL_LABEL_WORDS);
}

/**
 * The grounded Guidance_Steps, each with the Safety_Note for its `fieldKind` (5.11, 6.6), and the
 * autofill hint for a name, address, phone, or email field (5.4).
 */
export function stepsFor(answer: StepsAnswer, outline: PageOutline): GuidanceStep[] {
  const fields = new Map(outline.forms.flatMap((form) => form.fields).map((field) => [field.selector, field]));
  return groundSteps(answer, outline).map((step) => {
    const field = fields.get(step.selector);
    return {
      ...step,
      ...(step.fieldKind === null ? {} : { safetyNote: SAFETY_NOTES[step.fieldKind] }),
      ...(field !== undefined && isAutofillField(field) ? { hint: AUTOFILL_HINT } : {}),
    };
  });
}

/** Whether a history entry from the content script is a question and its answer, both text. */
function isTurn(value: unknown): value is QuestionTurn {
  if (typeof value !== 'object' || value === null) return false;
  const turn = value as Record<string, unknown>;
  return typeof turn.question === 'string' && typeof turn.answer === 'string';
}

/**
 * The grounded element that answers a question, with the Safety_Note for a Sensitive_Field or
 * Payment_Field (6.6), or null when the answer named none or a selector that the outline lacks (task 23.1).
 * A label that the answer's text quotes and that exactly one control has wins over `selector` (task 23.7).
 */
export function targetFor(selector: string | undefined, outline: PageOutline, answer = ''): QuestionTarget | null {
  const grounded = groundTarget(targetFromQuote(answer, selector, outline), outline);
  if (grounded === null) return null;
  const { fieldKind, ...target } = grounded;
  return fieldKind === null ? target : { ...target, safetyNote: SAFETY_NOTES[fieldKind] };
}

/** The answerNote field, only when the chain set one (task 22.6). */
const noteOf = (result: { note?: AnswerNote }): { answerNote?: AnswerNote } => (result.note === undefined ? {} : { answerNote: result.note });

export interface HelpContext {
  status: OnDeviceStatus;
  location?: ModelLocation;
  hasKey?: boolean;                              // whether a Gemini key is saved; read in the service worker only
  receivedAt?: number;                           // stands in for the User's action time
  chain?: readonly ModelProvider[];              // for tests; otherwise providerChain()
}

/**
 * Answers one help-request, and names the provider that answered. Every help-request comes from
 * the User's own accept, Summon, or Next step, which gives Share_Consent for Gemini online.
 */
export async function answerHelp(message: HelpRequestMessage, context: HelpContext): Promise<HelpResult> {
  const { requestId, outline } = message;
  const chain = context.chain ?? providerChain(context.location ?? 'on-device', context.status, true, context.hasKey ?? false);
  const deadline = helpDeadline(context.receivedAt ?? Date.now());
  // Why Gemini didn't answer, when it was tried and failed (22.3).
  let cloudProblem: CloudProblem | undefined;
  const onError = (name: ModelProvider['name'], error: unknown): void => {
    if (name === 'cloud') cloudProblem = cloudProblemOf(error);
  };
  const head = (): { type: 'help-result'; requestId: string; cloudProblem?: CloudProblem } =>
    ({ type: 'help-result', requestId, ...(cloudProblem === undefined ? {} : { cloudProblem }) });
  if (message.task === 'question') {
    // The content script cleaned the question, and helperPrompt() cleans it again (task 23.1).
    // A selection (task 27.5) is cleaned again here, and goes only to an AI in the chain: the Local_Fallback ignores it.
    const selection = cleanSelection(message.selection);
    const question = {
      question: typeof message.question === 'string' ? message.question : '',
      history: Array.isArray(message.history) ? message.history.filter(isTurn) : [],
      ...(selection === '' ? {} : { selection }),
    };
    const result = await runChain('question', outline, chain, deadline, onError, question);
    // The Local_Fallback's sentence about turning an AI on is only for a chain with no AI in it.
    // When an AI was tried and none answered, the bubble says so plainly instead (task 23.9).
    const aiTried = chain.some((provider) => provider.name !== 'local-fallback');
    if (!result || (aiTried && result.provider === 'local-fallback')) {
      return { ...head(), ok: false, ...(isSlowProblem(cloudProblem) ? { slow: true as const } : {}) };
    }
    const target = targetFor(result.answer.target, outline, result.answer.answer);
    return { ...head(), ok: true, task: 'question', answer: result.answer.answer, ...(target === null ? {} : { target }), answeredBy: result.provider, ...noteOf(result) };
  }
  if (message.task === 'safety') {
    // Only AI answers count here. The no-AI result is built by the content script from the facts (task 27.4).
    const ai = chain.filter((provider) => provider.name !== 'local-fallback');
    const result = ai.length === 0 ? null : await runChain('safety', outline, ai, deadline, onError, { question: '', history: [], facts: cleanFacts(message.facts) });
    if (!result) return { ...head(), ok: false };
    const { verdict, summary, signs } = result.answer;
    return {
      ...head(),
      ok: true,
      task: 'safety',
      verdict,
      summary,
      signs: signs.map(({ sign, evidence }) => ({ sign, quote: evidence })),
      answeredBy: result.provider,
      ...noteOf(result),
    };
  }
  if (message.task === 'summary') {
    const result = await runChain('summary', outline, chain, deadline, onError);
    if (!result) return { ...head(), ok: false };
    return { ...head(), ok: true, task: 'summary', summary: summaryFor(result.answer, outline), answeredBy: result.provider, ...noteOf(result) };
  }
  // An answer with no step left after grounding counts as an error, so the next provider tries.
  let rest = chain;
  while (rest.length > 0) {
    const result = await runChain('steps', outline, rest, deadline, onError);
    if (!result) break;
    const steps = stepsFor(result.answer, outline);
    if (steps.length > 0) return { ...head(), ok: true, task: 'steps', steps, answeredBy: result.provider, ...noteOf(result) };
    rest = rest.slice(rest.findIndex((provider) => provider.name === result.provider) + 1);
  }
  return { ...head(), ok: false };
}
