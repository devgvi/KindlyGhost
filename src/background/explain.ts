// "Ask the Ghost about this" in the service worker (task 27.5; 4.1, 6.2, 14.2). The User starts it
// from the context-menu item on selected text, or from the explain-selection shortcut, which is
// the keyboard way to the same action. The selected words go to the tab's content script, which
// opens the Speech_Bubble and asks the question flow. Nothing is saved here: the words are only
// passed on, so no storage, log, or cache holds them.
import { EXPLAIN_MENU_ID } from '../shared/constants.ts';
import type { GetSelectionReply } from '../shared/messages.ts';
import { deliverToTab, saveIfSummoned } from './summon.ts';
import { ASK_SELECTION_TITLE } from './text.ts';

/** Whether a get-selection reply holds text. */
function isSelectionReply(reply: unknown): reply is GetSelectionReply {
  return typeof reply === 'object' && reply !== null && typeof (reply as Record<string, unknown>).text === 'string';
}

/** Runs one Chrome menu call, which reports a problem with runtime.lastError or by throwing, and never rejects. */
function menuCall(call: (done: () => void) => void): Promise<void> {
  return new Promise((resolve) => {
    try {
      call(() => {
        void chrome.runtime.lastError;           // reading it marks the problem as handled
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

/** One menu change after another, so the removes and creates of two starts never mix. */
let menuQueue: Promise<void> = Promise.resolve();

/**
 * Makes the one context-menu item on selected text (task 27.5). It removes any item with the same
 * id first and ignores a duplicate-id problem, so it is safe to run on every install, update, and
 * service-worker start. Chrome keeps the item between starts, and an update or a reload may leave an old one.
 */
export function createExplainMenu(): Promise<void> {
  menuQueue = menuQueue.then(async () => {
    await menuCall((done) => chrome.contextMenus.remove(EXPLAIN_MENU_ID, done));
    await menuCall((done) => chrome.contextMenus.create({ id: EXPLAIN_MENU_ID, title: ASK_SELECTION_TITLE, contexts: ['selection'] }, done));
  });
  return menuQueue;
}

/**
 * Asks the tab's Ghost to explain the selected words. `text` is the context menu's selection. The
 * shortcut gives none, so the tab is asked for its own selection first (get-selection). With no
 * words, the Ghost's bubble says to select some. A Summon that opened the bubble is saved, as a toolbar click is.
 */
export async function explainTab(tab: chrome.tabs.Tab | undefined, text?: string): Promise<void> {
  let selected = text;
  if (selected === undefined) {
    const got = await deliverToTab(tab, { type: 'get-selection' });
    if (!got.reached) return;
    selected = isSelectionReply(got.reply) ? got.reply.text : '';
  }
  const sent = await deliverToTab(tab, { type: 'explain-selection', text: selected });
  if (sent.reached) await saveIfSummoned(sent.reply);
}
