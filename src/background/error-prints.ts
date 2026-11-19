// Repeated_Error's fingerprint store in the service worker (design.md "Watcher", Requirement 1
// criterion 3). Each tab's TabRecord keeps the Form_Error fingerprints that the tab has seen and
// a note that the User sent a form from the tab's document, so a reload resets neither. The
// content script's FingerprintStore (src/watcher/governor-link.ts) reaches it through the
// remember-errors, note-submit, and take-submit messages. A fingerprint is a Form_Error's text
// with card and ID numbers hidden, or a field's label, never what a field holds (6.1). One list,
// `errorPrints`, holds the fingerprints of every Page_Key, so each is kept as the SHA-256 hash of
// its Page_Key and its text together: the same text on another Page_Key counts as new there, and
// no page text is stored (6.8). The list keeps the newest ERROR_PRINTS_MAX fingerprints.
import { ERROR_PRINTS_MAX } from '../shared/constants.ts';
import type {
  NoteSubmitMessage,
  RememberErrorsMessage,
  RememberErrorsReply,
  TakeSubmitReply,
} from '../shared/messages.ts';
import type { TabRecord } from '../shared/types.ts';
import { newTabRecord, parseTabRecord } from './governor-host.ts';
import { changeTabRecord, fromShownDocument, senderTab } from './tabs.ts';

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** The SHA-256 hash, in hex, of the Page_Key and the fingerprint together. */
async function printHash(pageKey: string, fingerprint: string): Promise<string> {
  const text = new TextEncoder().encode(JSON.stringify([pageKey, fingerprint]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', text));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The tab's TabRecord to change, from its stored entry. A tab without a record gets a new one.
 * A damaged record gives null and stays as it is, because it could hide typing or a shown
 * Speech_Bubble (3.13).
 */
function recordToChange(stored: unknown, pageKey: string): TabRecord | null {
  return stored === undefined ? newTabRecord(pageKey) : parseTabRecord(stored);
}

/**
 * Answers remember-errors: adds the fingerprints to those that the tab has seen on the Page_Key,
 * and replies with how many of them it had seen there before. Past ERROR_PRINTS_MAX, the oldest
 * fingerprints that the tab saved are dropped first. A document that the tab does not show
 * changes nothing and hears that it has seen none. Returns undefined for a malformed message, or
 * one that does not come from a tab's top frame.
 */
export function answerRememberErrors(
  message: RememberErrorsMessage,
  sender: chrome.runtime.MessageSender,
): Promise<RememberErrorsReply> | undefined {
  const tabId = senderTab(sender);
  const { pageKey, fingerprints } = message;
  if (tabId === undefined || typeof pageKey !== 'string' || !isTextList(fingerprints)) return undefined;
  if (!fromShownDocument(sender)) return Promise.resolve({ seen: 0 });
  // The hashing starts now and the change waits for it in its turn, so the change keeps its place in the queue.
  const hashing = Promise.all([...new Set(fingerprints)].map((fingerprint) => printHash(pageKey, fingerprint)));
  let seen = 0;
  const saved = changeTabRecord(tabId, async (stored) => {
    const hashes = await hashing;
    const record = recordToChange(stored, pageKey);
    if (record === null) return null;
    const known = new Set(record.errorPrints);
    const added = hashes.filter((hash) => !known.has(hash));
    seen = hashes.length - added.length;
    if (added.length === 0) return null;
    return { ...record, errorPrints: [...record.errorPrints, ...added].slice(-ERROR_PRINTS_MAX) };
  });
  return saved.then(() => ({ seen }));
}

/**
 * Answers note-submit: notes in the TabRecord that the User sent a form from the tab's document,
 * for the next document to take. Returns undefined as answerRememberErrors() does.
 */
export function answerNoteSubmit(message: NoteSubmitMessage, sender: chrome.runtime.MessageSender): Promise<void> | undefined {
  const tabId = senderTab(sender);
  const { pageKey } = message;
  if (tabId === undefined || typeof pageKey !== 'string') return undefined;
  if (!fromShownDocument(sender)) return Promise.resolve();
  const saved = changeTabRecord(tabId, (stored) => {
    const record = recordToChange(stored, pageKey);
    return record === null || record.formSent ? null : { ...record, formSent: true };
  });
  return saved.then(() => undefined);
}

/**
 * Answers take-submit, which each new document sends once as it starts: replies whether the User
 * sent a form from the document before, and clears the note. A prerendered document, or another
 * that the tab does not show, hears false and leaves the note for the document that the tab shows
 * next. Returns undefined for a message that does not come from a tab's top frame.
 */
export function answerTakeSubmit(sender: chrome.runtime.MessageSender): Promise<TakeSubmitReply> | undefined {
  const tabId = senderTab(sender);
  if (tabId === undefined) return undefined;
  if (!fromShownDocument(sender)) return Promise.resolve({ formSent: false });
  let formSent = false;
  const saved = changeTabRecord(tabId, (stored) => {
    const record = stored === undefined ? null : parseTabRecord(stored);
    if (record === null || !record.formSent) return null;
    formSent = true;
    return { ...record, formSent: false };
  });
  return saved.then(() => ({ formSent }));
}
