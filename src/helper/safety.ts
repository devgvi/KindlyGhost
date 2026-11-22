// The wording checks and the no-AI result of "Is this safe?" (task 27.4; 8.9, 8.10). The checks
// are for AI answers only. The no-AI result is built from the content script's facts alone, with
// the fixed sentences in src/ui/text.ts, and holds no page text.
import { SCAM_CLEAR_SCORE } from '../shared/constants.ts';
import { redactNumbers } from '../shared/redact.ts';
import type { SafetyFacts, SafetyReport, SafetySign } from '../shared/types.ts';
import { SAFETY_NO_SIGNS_SUMMARY, SAFETY_SIGN_TEXT, SAFETY_WITH_SIGNS_SUMMARY } from '../ui/text.ts';
import { SAFETY_SIGNS_MAX } from './provider.ts';

/** The most facts text that goes into a request, so a long `knownSigns` list stays small. */
const KNOWN_SIGN_CHARS_MAX = 200;
const KNOWN_SIGNS_MAX = 5;

/**
 * A claim that a page is a scam, fake, a fraud, or phishing, stated for sure: "is a scam", "is
 * fake", "is definitely a fraud", "is phishing", "is not real", "isn't real", "it's a scam". In any
 * letter case. "might be a scam" and "looks like a scam" pass (8.9).
 */
const DEFINITE_CLAIM = new RegExp(
  [
    String.raw`\b(?:is|are|was|were)\s+(?:(?:definitely|certainly|clearly|surely|really|totally|just|also|actually)\s+)?(?:(?:a|an|the)\s+)?(?:scams?|fakes?|frauds?|fraudulent|phishing|hoax(?:es)?|not\s+(?:the\s+)?(?:real|genuine))\b`,
    String.raw`\b(?:is|are)n['’]t\s+(?:the\s+)?(?:real|genuine)\b`,
    String.raw`\b(?:it|this|that|there)['’]s\s+(?:(?:a|an)\s+)?(?:scam|fake|fraud|phishing|not\s+real)\b`,
  ].join('|'),
  'i',
);

/** Whether the text states for sure that a page is a scam, fake, a fraud, or phishing. */
export function definiteClaim(text: string): boolean {
  return DEFINITE_CLAIM.test(text);
}

const LIKELIHOOD = /\b(?:might|may|could|looks?\s+like|seems?|possibly|perhaps)\b/i;

/** Whether the text has a likelihood word such as "might", "may", or "looks like". */
export function hasLikelihoodWord(text: string): boolean {
  return LIKELIHOOD.test(text);
}

/** Words that name a scam, so the text that holds one needs a likelihood word too. */
const SCAM_WORD = /\b(?:scams?|fakes?|frauds?|fraudulent|phishing|hoax|trick(?:s|ed)?|not\s+(?:the\s+)?real)\b/i;

/** Whether the text names a scam or a fake with no likelihood word. */
export function claimsWithoutLikelihood(text: string): boolean {
  return SCAM_WORD.test(text) && !hasLikelihoodWord(text);
}

/** Words that start advice, which a summary needs somewhere (it says what to do next). */
const ADVICE = /\b(?:do not|don['’]t|never|close|leave|stop|ask|call|wait|check|type the|go to|only|delete|ignore|avoid|use the|contact|visit|sign in|log in|tell|talk|go on|press|click|keep)\b/i;

/** Whether the summary says what to do next. */
export function saysWhatToDo(text: string): boolean {
  return ADVICE.test(text);
}

/** Whether a tech-support score is high enough to count as a sign, as the card's own check counts it. */
export const techSupportFired = (score: number): boolean => score >= SCAM_CLEAR_SCORE;

/**
 * The no-AI result (task 27.4), built from the facts only. When a detector fired, the verdict is
 * 'be-careful' with one fixed sentence for each sign and what to do. Otherwise it is 'not-sure'
 * and says that no known sign is not the same as safe. The signs hold no quote ('').
 */
export function noAiSafety(facts: SafetyFacts): SafetyReport {
  const signs: SafetySign[] = [];
  if (facts.lookalikeBrand !== null && facts.lookalikeBrand !== '') signs.push({ sign: SAFETY_SIGN_TEXT.lookalike.replace('<brand>', facts.lookalikeBrand), quote: '' });
  if (techSupportFired(facts.techSupportScore)) signs.push({ sign: SAFETY_SIGN_TEXT.techSupport, quote: '' });
  if (facts.brandLoginMismatch) signs.push({ sign: SAFETY_SIGN_TEXT.brandLogin, quote: '' });
  for (const known of facts.knownSigns) if (known.trim() !== '') signs.push({ sign: known.trim(), quote: '' });
  if (signs.length === 0) return { verdict: 'not-sure', summary: SAFETY_NO_SIGNS_SUMMARY, signs: [] };
  return { verdict: 'be-careful', summary: SAFETY_WITH_SIGNS_SUMMARY, signs: signs.slice(0, SAFETY_SIGNS_MAX) };
}

/** The facts as the request carries them: only the named fields, with a clean type for each. Any other property is dropped. */
export function cleanFacts(value: unknown): SafetyFacts {
  const facts = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const known = Array.isArray(facts.knownSigns) ? facts.knownSigns.filter((sign): sign is string => typeof sign === 'string') : [];
  return {
    host: typeof facts.host === 'string' ? redactNumbers(facts.host.slice(0, 253)) : '',
    lookalikeBrand: typeof facts.lookalikeBrand === 'string' && facts.lookalikeBrand !== '' ? facts.lookalikeBrand.slice(0, 80) : null,
    techSupportScore: typeof facts.techSupportScore === 'number' && Number.isFinite(facts.techSupportScore) ? Math.max(0, facts.techSupportScore) : 0,
    brandLoginMismatch: facts.brandLoginMismatch === true,
    knownSigns: known.slice(0, KNOWN_SIGNS_MAX).map((sign) => redactNumbers(sign.slice(0, KNOWN_SIGN_CHARS_MAX))),
  };
}
