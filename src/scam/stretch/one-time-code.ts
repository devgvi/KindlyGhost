// The one-time-code rule (task 27.8; 11.4). A page that asks the reader to read out, tell, give,
// send, or share a code, PIN, or passcode to a person might be a scam, because a real bank never
// asks for one. A sentence that says "never share" or the like is a warning, not a request, and
// a page that asks the reader to type a code into the page (a normal sign-in step) never matches.
import { NOT_FIRED, type RuleResult } from './result.ts';

const PERSON = String.raw`(?:us|me|them|him|her|an?\s+(?:\w+\s+)?(?:agent|adviser|advisor|caller|technician|representative|person|operator)|(?:our|the|my|this)\s+(?:\w+\s+)?(?:agent|adviser|advisor|caller|technician|representative|person|operator|team|staff|seller))`;
const CODE = String.raw`(?:codes?|pins?|passcodes?)`;
const GIVE = String.raw`(?:read|tell|give|send|share|say|provide|pass|text|email)`;
const OF_CODE = String.raw`(?:(?:the|your|this|that|these|those|each|every|its|their)\s+)?(?:[\w-]+\s+){0,3}?${CODE}`;
const REQUESTS = [
  // "read us the code", "tell the agent your PIN", "send us the code"
  new RegExp(String.raw`\b${GIVE}\s+(?:out\s+)?${PERSON}\s+${OF_CODE}\b`, 'i'),
  // "give the code to", "read the codes to our agent", "share your PIN with the caller"
  new RegExp(String.raw`\b${GIVE}\s+(?:out\s+)?${OF_CODE}\s+(?:out\s+)?(?:to|with)\s+${PERSON}\b`, 'i'),
];
/** A sentence that warns against sharing, or says that the bank never asks, is not a request. */
const WARNS = /\b(?:never\s+(?:share|give|read|tell|send|ask)|do\s+not\s+(?:share|give)|don['’]t\s+(?:share|give))/i;

/** The sentences of a text, split at full stops, question marks, exclamation marks, and line breaks. */
function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/);
}

/** Whether the visible text asks the reader to give a code, PIN, or passcode to a person. */
export function oneTimeCode(text: string): RuleResult {
  for (const sentence of sentencesOf(text)) {
    if (WARNS.test(sentence)) continue;
    if (REQUESTS.some((pattern) => pattern.test(sentence))) return { fired: true };
  }
  return NOT_FIRED;
}
