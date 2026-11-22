// Summons from the toolbar button and the summon-ghost shortcut (design.md "Messages between
// contexts", summon; 3.6, 4.2, 4.11, 14.8). The service worker sends a summon message to the
// tab's top frame. Quiet_Mode holds back only Unsolicited_Offers, so a Summon works in it too
// (3.6). A tab with no content script to answer first gets one injected. A tab that refuses it,
// such as a chrome:// page or the Chrome Web Store, is a Restricted_Page, and the
// restricted.html popup says the Ghost can't help there.
import type { ExplainSelectionMessage, GetSelectionMessage, SummonMessage, SummonReply } from '../shared/messages.ts';
import { saveSummon } from './governor-host.ts';

/** The popup page for a Restricted_Page, relative to the extension root. */
export const RESTRICTED_POPUP = 'popup/restricted.html';

/** The size of the window that opens when Chrome can't open the toolbar popup. */
const FALLBACK_WINDOW = { width: 380, height: 240 } as const;

function isSummonReply(reply: unknown): reply is SummonReply {
  if (typeof reply !== 'object' || reply === null) return false;
  const { summoned, pageKey } = reply as Record<string, unknown>;
  return typeof summoned === 'boolean' && typeof pageKey === 'string';
}

/** The outcome of deliverToTab(): the tab's reply, or that no content script could be reached. */
export type Delivery = { reached: true; reply: unknown } | { reached: false };

/**
 * Sends a message to the tab's top frame. A tab with no content script to answer first gets one
 * injected. A tab that refuses it is a Restricted_Page: the restricted.html popup opens, and the
 * result says that the tab was not reached.
 */
export async function deliverToTab(tab: chrome.tabs.Tab | undefined, message: SummonMessage | ExplainSelectionMessage | GetSelectionMessage): Promise<Delivery> {
  if (tab?.id === undefined) {
    await showRestricted(tab);
    return { reached: false };
  }
  const tabId = tab.id;
  const send = (): Promise<unknown> => chrome.tabs.sendMessage(tabId, message, { frameId: 0 });
  try {
    return { reached: true, reply: await send() };
  } catch {
    // A tab that was open before the extension was installed, updated, or reloaded has no
    // content script yet, so it gets one now. A Restricted_Page refuses it.
    try {
      await injectContentScript(tabId);
      return { reached: true, reply: await sendWhenReady(send) };
    } catch {
      await showRestricted(tab);
      return { reached: false };
    }
  }
}

/**
 * Summons the Ghost in the tab. When the tab answers that it opened a Speech_Bubble, the Summon
 * is saved, so the Page's earlier Struggle_Signals stop counting (1.10). A shortcut press that
 * only moved focus to a shown offer or warning saves nothing (14.8).
 */
export async function summonTab(tab: chrome.tabs.Tab | undefined, source: SummonMessage['source']): Promise<void> {
  const sent = await deliverToTab(tab, { type: 'summon', source });
  if (sent.reached) await saveIfSummoned(sent.reply);
}

/** Saves the Summon when the reply says that a Speech_Bubble opened. */
export async function saveIfSummoned(reply: unknown): Promise<void> {
  if (isSummonReply(reply) && reply.summoned) await saveSummon(reply.pageKey);
}

/** How often, and how far apart, a summon goes again while an injected content script starts. */
const READY_TRIES = 5;
const READY_WAIT_MS = 200;

/**
 * Sends the summon until the injected content script answers, at most READY_TRIES times over
 * about 1 second. The content script adds its message listener only after the page-start reply,
 * so the first send right after the injection can still find no listener. Rejects when every
 * try fails.
 */
async function sendWhenReady(send: () => Promise<unknown>): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      if (attempt >= READY_TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, READY_WAIT_MS));
    }
  }
}

/**
 * The content script's built file names, from the manifest's content_scripts, because Vite
 * names the built files. Empty when the manifest lists none.
 */
function contentScriptFiles(): string[] {
  return chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
}

/**
 * Injects the content script into the tab's top frame, as Chrome does at document_start for a
 * Page that loads after the extension starts. Rejects when Chrome refuses, as on a chrome:// page
 * or the Chrome Web Store. The content script's guard keeps a second copy in a Page from starting.
 */
export async function injectContentScript(tabId: number): Promise<void> {
  const files = contentScriptFiles();
  if (files.length === 0) throw new Error('The manifest lists no content script.');
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files });
}

/**
 * Injects the content script into every open http: and https: tab, after an install or an
 * update, when Chrome puts it only into Pages that load afterwards. A tab that refuses is left alone.
 */
export async function injectOpenTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(async ({ id, url }) => {
      if (id === undefined || url === undefined || !/^https?:/.test(url)) return;
      await injectContentScript(id).catch(() => undefined);
    }),
  );
}

/**
 * Opens the restricted.html popup from the toolbar button: the popup is set for the tab, opened,
 * and cleared again, so the next click still Summons. When Chrome can't open it, as without a
 * focused window, a small popup window shows the same page. `popup` can add a query string to
 * RESTRICTED_POPUP, such as the lookalike-address warning's (lookalike-tab.ts).
 */
export async function showRestricted(tab: chrome.tabs.Tab | undefined, popup: string = RESTRICTED_POPUP): Promise<void> {
  const tabId = tab?.id;
  try {
    await chrome.action.setPopup({ popup, ...(tabId === undefined ? {} : { tabId }) });
    await chrome.action.openPopup(tab?.windowId === undefined ? {} : { windowId: tab.windowId });
  } catch {
    await chrome.windows.create({ url: chrome.runtime.getURL(popup), type: 'popup', ...FALLBACK_WINDOW });
  } finally {
    await chrome.action.setPopup({ popup: '', ...(tabId === undefined ? {} : { tabId }) }).catch(() => undefined);
  }
}
