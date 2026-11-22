// The tech-support Scam_Warning check (design.md "Scam_Detector", Tech_Support_Scam_Pattern
// rules; 8.3, 8.16). It scores fixed facts from the visible page text and state, with no
// AI_Model and no network, and calls onMatch once per Page load when the score reaches
// SCAM_CLEAR_SCORE. It re-checks on DOM changes and on fullscreenchange, at most once per
// SCAM_RECHECK_MS. It never reads Quiet_Mode, the Offer_Budget, or the Governor_State, so the
// warning shows in Quiet_Mode too (8.16).
import {
  COUNTDOWN_TICKS,
  PHONE_PATTERN,
  SCAM_CLEAR_SCORE,
  SCAM_RECHECK_MS,
  TECH_SUPPORT_PHRASES,
  TECH_SUPPORT_WEIGHTS,
} from '../shared/constants.ts';
import { isGhostHost } from '../shared/ghost-host.ts';
import { matchesWordList } from '../shared/words.ts';

export interface TechSupportFacts {
  readonly techPhrase: boolean;
  /** A phone number in the same dialog as the phrase, or anywhere in the visible text when the phrase is in no dialog. */
  readonly phone: boolean;
  readonly fullscreen: boolean;
  readonly countdown: boolean;
}

/** The sum of TECH_SUPPORT_WEIGHTS over the facts present. */
export function techSupportScore(facts: TechSupportFacts): number {
  let score = 0;
  if (facts.techPhrase) score += TECH_SUPPORT_WEIGHTS.techPhrase;
  if (facts.phone) score += TECH_SUPPORT_WEIGHTS.phone;
  if (facts.fullscreen) score += TECH_SUPPORT_WEIGHTS.fullscreen;
  if (facts.countdown) score += TECH_SUPPORT_WEIGHTS.countdown;
  return score;
}

const SKIPPED = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"]';
const TIME = /^(\d{1,2}):([0-5]\d)$/;

/** Whether the element is rendered: not in a script or style, and not hidden by CSS (checkVisibility). */
export function shown(element: Element): boolean {
  if (SKIPPED.has(element.tagName)) return false;
  return typeof element.checkVisibility !== 'function' || element.checkVisibility({ visibilityProperty: true });
}

/**
 * The visible text under the root, one string per text node's parent element. It never includes
 * the Ghost's own host, and it never reads a field's value: only text nodes count.
 */
export function visibleText(root: Element): string {
  const parts: string[] = [];
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (isGhostHost(node) ? NodeFilter.FILTER_REJECT : node.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent !== null && shown(parent) && node.textContent !== null) parts.push(node.textContent);
  }
  return parts.join(' ');
}

/** The dialog that holds the first visible text node in a dialog that matches a phrase, if any. */
function phraseDialog(doc: Document): Element | null {
  for (const dialog of doc.querySelectorAll(DIALOG)) {
    if (shown(dialog) && matchesWordList(visibleText(dialog), TECH_SUPPORT_PHRASES)) return dialog;
  }
  return null;
}

/** Remembers each time element's last value and how many times in a row it went down. */
export type CountdownMemory = WeakMap<Element, { seconds: number; ticks: number }>;

function sawCountdown(doc: Document, memory: CountdownMemory): boolean {
  let found = false;
  for (const element of doc.body.querySelectorAll('*')) {
    if (element.childElementCount > 0) continue;
    const match = TIME.exec((element.textContent ?? '').trim());
    if (match === null || !shown(element)) continue;
    const seconds = Number(match[1]) * 60 + Number(match[2]);
    const last = memory.get(element);
    const ticks = last !== undefined && seconds < last.seconds ? last.ticks + 1 : 0;
    memory.set(element, { seconds, ticks });
    if (ticks >= COUNTDOWN_TICKS) found = true;
  }
  return found;
}

/** Reads the facts from the Page now. The memory carries countdown ticks between checks. */
export function readTechSupportFacts(doc: Document, memory: CountdownMemory): TechSupportFacts {
  if (doc.body === null) return { techPhrase: false, phone: false, fullscreen: false, countdown: false };
  const text = visibleText(doc.body);
  const techPhrase = matchesWordList(text, TECH_SUPPORT_PHRASES);
  const dialog = techPhrase ? phraseDialog(doc) : null;
  const phone = PHONE_PATTERN.test(dialog === null ? text : visibleText(dialog));
  const full = doc.fullscreenElement ?? null;
  return { techPhrase, phone, fullscreen: full !== null && full.tagName !== 'VIDEO', countdown: sawCountdown(doc, memory) };
}

export interface TechSupportCheck {
  stop(): void;
}

/** Checks now and on each change, and calls onMatch once when the score reaches SCAM_CLEAR_SCORE. */
export function startTechSupportCheck(doc: Document, onMatch: () => void): TechSupportCheck {
  const memory: CountdownMemory = new WeakMap();
  const view = doc.defaultView ?? globalThis;
  let lastCheck = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;

  const observer = new MutationObserver(schedule);
  function stop(): void {
    done = true;
    observer.disconnect();
    doc.removeEventListener('fullscreenchange', schedule);
    if (timer !== undefined) view.clearTimeout(timer);
    timer = undefined;
  }
  function check(): void {
    timer = undefined;
    lastCheck = Date.now();
    if (techSupportScore(readTechSupportFacts(doc, memory)) < SCAM_CLEAR_SCORE) return;
    stop();
    onMatch();
  }
  function schedule(): void {
    if (done || timer !== undefined) return;
    timer = view.setTimeout(check, Math.max(0, lastCheck + SCAM_RECHECK_MS - Date.now()));
  }

  observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true });
  doc.addEventListener('fullscreenchange', schedule);
  check();
  return { stop };
}
