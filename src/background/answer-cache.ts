// The service worker's short-lived answer cache (design.md "Helper"; 7.5, 7.14; task 23.10). A
// repeated question on the same Page_Key in the same tab gets the earlier AI answer at once, with
// the same "Answered by" label. It lives in memory only, so a restart of the service worker
// empties it. It holds no field value (the outline has none), never an error, the busy notice,
// or a Local_Fallback answer, and never serves an answer across Page_Keys or tabs.
import { ANSWER_CACHE_MAX, ANSWER_CACHE_MS } from '../shared/constants.ts';
import type { HelpRequestMessage, HelpResult } from '../shared/messages.ts';
import { cleanSelection } from '../shared/redact.ts';

interface Entry {
  tabId: number;
  pageKey: string;
  result: HelpResult;
  savedAt: number;
}

/** The question in a form where case, spaces, and end marks don't count: "Where do I pay ?" and "where do i pay" match. */
export function normalizeQuestion(question: string): string {
  return question.toLowerCase().replace(/\s+/g, ' ').replace(/[\s?.!]+$/u, '').trim();
}

/** A short number for the text, so a safety answer is kept only for the text that it was about (a webmail can show another email at the same Page_Key). */
function hashOf(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index++) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}
/** The cache key: the tab, the Page_Key, the Model_Location, the task, and for a question the normalized question, or a hash of the selected words (task 27.5), or for a safety check a hash of the page's title, text, and facts. */
function keyOf(tabId: number, message: HelpRequestMessage, location: string): string {
  let question = message.task === 'question' && typeof message.question === 'string' ? normalizeQuestion(message.question) : '';
  // A question about selected words (task 27.5) is kept by a hash of the selection, never by its text.
  if (message.task === 'question' && typeof message.selection === 'string' && message.selection !== '') question += `#${hashOf(cleanSelection(message.selection))}`;
  if (message.task === 'safety') question = hashOf(JSON.stringify([message.outline.title, message.outline.text, message.facts]));
  return JSON.stringify([tabId, message.pageKey, location, message.task, question]);
}

/** Whether a result may be kept: an AI answer, never an error, the busy notice, or a Local_Fallback answer. */
const cacheable = (result: HelpResult): boolean => result.ok && result.answeredBy !== 'local-fallback';

export class AnswerCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly max = ANSWER_CACHE_MAX,
    private readonly ms = ANSWER_CACHE_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** The kept result for this request, with the request's own id, or null. */
  get(tabId: number, message: HelpRequestMessage, location: string): HelpResult | null {
    this.pageSeen(tabId, message.pageKey);
    const key = keyOf(tabId, message, location);
    const entry = this.entries.get(key);
    if (entry === undefined) return null;
    if (this.now() - entry.savedAt >= this.ms) {
      this.entries.delete(key);
      return null;
    }
    return { ...entry.result, requestId: message.requestId };
  }

  /** Keeps an AI answer for this request, dropping the oldest entry beyond `max`. */
  set(tabId: number, message: HelpRequestMessage, location: string, result: HelpResult): void {
    if (!cacheable(result)) return;
    this.pageSeen(tabId, message.pageKey);
    const key = keyOf(tabId, message, location);
    this.entries.delete(key);
    this.entries.set(key, { tabId, pageKey: message.pageKey, result, savedAt: this.now() });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.max) break;
      this.entries.delete(oldest);
    }
  }

  /** Forgets a tab's entries for any other Page_Key, as the tab now shows `pageKey`. */
  pageSeen(tabId: number, pageKey: string): void {
    for (const [key, entry] of this.entries) if (entry.tabId === tabId && entry.pageKey !== pageKey) this.entries.delete(key);
  }

  /** Forgets every entry of a closed or replaced tab. */
  forgetTab(tabId: number): void {
    for (const [key, entry] of this.entries) if (entry.tabId === tabId) this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }
}

/** The service worker's one cache. */
export const answerCache = new AnswerCache();
