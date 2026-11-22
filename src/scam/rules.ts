// The three rule-based Scam_Warnings (task 27.8; 11.2, 11.4, 11.5, 11.9, 11.10): a request to pay
// with gift cards or a transfer to a person, a request to read out a one-time code or PIN, and
// pressure language that comes with a password, card, or payment request. The rules in
// src/scam/stretch/ are pure functions of the visible text. This module reads the text the same
// way the tech-support check does (never a field's value, never the Ghost's own host), runs the
// rules in a fixed order, and re-checks on DOM changes and on fullscreenchange, at most once per
// SCAM_RECHECK_MS. Each warning shows at most once per Page load, and at most MAX_RULE_CARDS of
// these cards are open at once. No AI_Model, no network, and no Quiet_Mode check: a warning shows
// in Quiet_Mode too, and it is no Unsolicited_Offer (8.16).
import { SCAM_RECHECK_MS } from '../shared/constants.ts';
import type { RuleWarningType } from '../shared/types.ts';
import { SAFETY_KNOWN_SIGN_TEXT } from '../ui/text.ts';
import { classifyField } from '../watcher/classify.ts';
import { oneTimeCode } from './stretch/one-time-code.ts';
import { pressureLanguage } from './stretch/pressure-language.ts';
import { scamPayment } from './stretch/scam-payment.ts';
import { shown, visibleText } from './tech-support.ts';

/** The most rule-based cards open at once. */
export const MAX_RULE_CARDS = 2;
/** The order in which the rules show their cards. */
export const RULE_ORDER: readonly RuleWarningType[] = ['scam-payment', 'one-time-code', 'pressure-language'];

export interface RuleFinding {
  readonly type: RuleWarningType;
  /** The way to pay that the page names, for a scam-payment finding. */
  readonly detail?: string;
}

/** Whether a visible password field or card or bank field is on the Page. It reads no value. */
export function hasCredentialField(doc: Document): boolean {
  for (const field of doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    if (field.type === 'hidden' || !shown(field)) continue;
    if (classifyField(field) !== null) return true;
  }
  return false;
}

/** The rules that fire on the Page now, in RULE_ORDER. */
export function readRuleFindings(doc: Document): RuleFinding[] {
  if (doc.body === null) return [];
  const text = visibleText(doc.body);
  const findings: RuleFinding[] = [];
  const payment = scamPayment(text);
  if (payment.fired) findings.push({ type: 'scam-payment', ...(payment.detail === undefined ? {} : { detail: payment.detail }) });
  if (oneTimeCode(text).fired) findings.push({ type: 'one-time-code' });
  if (pressureLanguage(text, { credentialField: hasCredentialField(doc), paymentFired: payment.fired }).fired) findings.push({ type: 'pressure-language' });
  return findings;
}

/** The fixed sentence for a finding, for the facts of "Is this safe?". */
export function knownSignOf(finding: RuleFinding): string {
  return SAFETY_KNOWN_SIGN_TEXT[finding.type].replace('<method>', finding.detail ?? 'an unusual way');
}

export interface RuleWarningsOptions {
  /** Shows the card for a finding. */
  readonly show: (finding: RuleFinding) => void;
  /** How many of these cards are open now. */
  readonly openCount: () => number;
  /** Types that the User closed on this Page_Key within WARNING_HOLDBACK_MS (8.15). They stay closed. */
  readonly closed?: readonly unknown[];
}

export interface RuleWarnings {
  /** Asks for a check soon, as after a card closes and leaves room for one that waited. */
  recheck(): void;
  stop(): void;
}

/**
 * Checks now and on each DOM change and fullscreenchange, at most once per SCAM_RECHECK_MS. A
 * finding shows once per Page load. When MAX_RULE_CARDS cards are open, a finding waits and shows
 * at a later check, after a card closes.
 */
export function startRuleWarnings(doc: Document, { show, openCount, closed = [] }: RuleWarningsOptions): RuleWarnings {
  const view = doc.defaultView ?? globalThis;
  const done = new Set<RuleWarningType>(RULE_ORDER.filter((type) => closed.includes(type)));
  let lastCheck = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const observer = new MutationObserver(schedule);
  function stop(): void {
    stopped = true;
    observer.disconnect();
    doc.removeEventListener('fullscreenchange', schedule);
    if (timer !== undefined) view.clearTimeout(timer);
    timer = undefined;
  }
  function check(): void {
    timer = undefined;
    lastCheck = Date.now();
    if (RULE_ORDER.every((type) => done.has(type))) return stop();
    for (const finding of readRuleFindings(doc)) {
      if (done.has(finding.type)) continue;
      if (openCount() >= MAX_RULE_CARDS) break;
      done.add(finding.type);
      show(finding);
    }
  }
  function schedule(): void {
    if (stopped || timer !== undefined) return;
    timer = view.setTimeout(check, Math.max(0, lastCheck + SCAM_RECHECK_MS - Date.now()));
  }

  observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  doc.addEventListener('fullscreenchange', schedule);
  check();
  return { recheck: schedule, stop };
}
