// The payment-request rule (task 27.8; 11.2). A page that asks the reader to pay with gift
// cards, cryptocurrency, or a transfer to a person, under a threat or a deadline, might be a
// scam. It scores the visible text only: a payment method scores 2, a pay, send, buy, purchase,
// or transfer word within 80 characters of it scores 1, and a threat or deadline phrase anywhere
// in the text scores 2. It fires at 4 or more, so a plain shop that sells gift cards (a method
// and a "buy" word, with no threat) scores 3 and stays quiet.
import { NOT_FIRED, type RuleResult } from './result.ts';

export const PAYMENT_FIRE_SCORE = 4;
const METHOD_SCORE = 2;
const VERB_SCORE = 1;
const THREAT_SCORE = 2;
const VERB_DISTANCE = 80;

/** Each way to pay, how the warning names it, and the words that show it. */
const METHODS: readonly { readonly detail: string; readonly pattern: RegExp }[] = [
  { detail: 'gift cards', pattern: /\b(?:gift[- ]?cards?|(?:itunes|google play|amazon|apple|steam|ebay)\s+(?:gift\s+)?cards?)\b/i },
  { detail: 'prepaid cards', pattern: /\bprepaid\s+(?:debit\s+|credit\s+)?cards?\b/i },
  { detail: 'cryptocurrency', pattern: /\b(?:bitcoins?|crypto(?:currency|currencies)?|btc)\b/i },
  { detail: 'a wire transfer', pattern: /\bwire\s+transfers?\b/i },
  { detail: 'Western Union', pattern: /\bwestern\s+union\b/i },
  { detail: 'MoneyGram', pattern: /\bmoney\s?gram\b/i },
  { detail: 'a bank transfer', pattern: /\bbank\s+transfer\s+to\b/i },
];
/** How the warning names each way to pay, so a check can fill the warning text with every one. */
export const PAYMENT_METHOD_NAMES: readonly string[] = METHODS.map((method) => method.detail);
const VERB = /\b(?:pay|paid|send|sent|buy|bought|purchase|purchased|transfer)\b/i;
const THREAT = new RegExp(
  [
    String.raw`or your account will`,
    String.raw`legal action`,
    String.raw`\barrest(?:ed)?\b`,
    String.raw`\bsuspended\b`,
    String.raw`\bfrozen\b`,
    String.raw`returned to sender`,
    String.raw`within 24 hours`,
    String.raw`\bimmediately\b`,
  ].join('|'),
  'i',
);

/** Whether a pay, send, buy, purchase, or transfer word is within VERB_DISTANCE characters of the match. */
function verbNear(text: string, start: number, end: number): boolean {
  const near = text.slice(Math.max(0, start - VERB_DISTANCE), end + VERB_DISTANCE);
  return VERB.test(near);
}

/** The score of the text, and the first way to pay that it names. */
export function paymentScore(text: string): { score: number; detail: string | undefined } {
  let method: { detail: string; start: number; end: number } | undefined;
  for (const entry of METHODS) {
    const match = entry.pattern.exec(text);
    if (match !== null && (method === undefined || match.index < method.start)) {
      method = { detail: entry.detail, start: match.index, end: match.index + match[0].length };
    }
  }
  if (method === undefined) return { score: 0, detail: undefined };
  let score = METHOD_SCORE;
  if (verbNear(text, method.start, method.end)) score += VERB_SCORE;
  if (THREAT.test(text)) score += THREAT_SCORE;
  return { score, detail: method.detail };
}

/** Whether the page's visible text asks for payment in a way that real shops rarely use, under a threat or a deadline. */
export function scamPayment(text: string): RuleResult {
  const { score, detail } = paymentScore(text);
  return score >= PAYMENT_FIRE_SCORE && detail !== undefined ? { fired: true, detail } : NOT_FIRED;
}
