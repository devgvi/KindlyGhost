// The pressure-language rule (task 27.8; 11.5). Words like "act now" or "final notice" are
// common on honest pages too, so they count only together with a visible password or card
// field, or with the payment rule firing. Alone they never fire.
import { NOT_FIRED, type RuleResult } from './result.ts';

const PRESSURE = new RegExp(
  [
    String.raw`\bact\s+now\b`,
    String.raw`\baccount\s+(?:has\s+been\s+)?suspended\b`,
    String.raw`\byou['’]?ve\s+won\b`,
    String.raw`\bclaim\s+your\s+prize\b`,
    String.raw`\bfinal\s+notice\b`,
    String.raw`\bimmediate\s+action\s+required\b`,
    String.raw`\burgent\s+action\b`,
  ].join('|'),
  'i',
);

export interface PressureContext {
  /** A visible password or card field is on the Page. */
  readonly credentialField: boolean;
  /** The payment rule fired on the same text. */
  readonly paymentFired: boolean;
}

/** Whether the text pushes the reader to hurry while it also asks for a password, card details, or payment. */
export function pressureLanguage(text: string, { credentialField, paymentFired }: PressureContext): RuleResult {
  if (!credentialField && !paymentFired) return NOT_FIRED;
  return PRESSURE.test(text) ? { fired: true } : NOT_FIRED;
}
