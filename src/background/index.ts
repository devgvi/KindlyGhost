// Service worker entry point (manifest `background.service_worker`), loaded as an ES module.
// It only connects modules to Chrome events. Every listener is added here at the top level,
// because Chrome delivers the event that wakes a stopped worker only to those listeners.
import { noteOffscreenReady } from '../helper/on-device.ts';
import { EXPLAIN_COMMAND, EXPLAIN_MENU_ID, SUMMON_COMMAND } from '../shared/constants.ts';
import type { ContentToWorkerMessage, OffscreenToWorkerMessage, PanelToWorkerMessage } from '../shared/messages.ts';
import { answerCache } from './answer-cache.ts';
import { answerContacts } from './contacts.ts';
import { createExplainMenu, explainTab } from './explain.ts';
import { answerNoteSubmit, answerRememberErrors, answerTakeSubmit } from './error-prints.ts';
import { replaceDamagedRecord } from './governor-host.ts';
import { answerHelpRequest, answerTestHelper } from './help.ts';
import { handleInstalled } from './install.ts';
import { answerMyDetails } from './my-details.ts';
import { logError } from './log.ts';
import { checkLoadedTab, forgetLookalikeTab } from './lookalike-tab.ts';
import { answerPageStart } from './page-start.ts';
import { pushSettings } from './settings-push.ts';
import { injectOpenTabs, summonTab } from './summon.ts';
import { answerWatchEvent, checkLoadingTab, forgetTab, startDocument } from './tabs.ts';
import { answerAudioEvent, answerSpeak, answerTestVoice, answerVoiceProblem, answerVoiceStart, answerWarmVoice, stopSpeechForTab, stopVoiceForTab } from './voice.ts';

/** Whether a message comes from one of this extension's own pages, such as the Caregiver_Panel, and not from a tab. */
const fromExtensionPage = (sender: chrome.runtime.MessageSender): boolean =>
  sender.id === chrome.runtime.id && sender.url?.startsWith(chrome.runtime.getURL('')) === true;

function route(message: ContentToWorkerMessage | OffscreenToWorkerMessage | PanelToWorkerMessage, sender: chrome.runtime.MessageSender): Promise<unknown> | undefined {
  switch (message.type) {
    case 'test-helper':
      // Only the Caregiver_Panel may spend a Gemini request on the sample (21.4).
      return fromExtensionPage(sender) ? answerTestHelper(message) : undefined;
    case 'page-start':
      // A new document: the tab's typing and Speech_Bubble flags ended with the old one.
      startDocument(sender, message.pageKey).catch(logError);
      // A new Page_Key in the tab ends its kept answers for the old one (task 23.10).
      if (sender.tab?.id !== undefined && typeof message.pageKey === 'string') answerCache.pageSeen(sender.tab.id, message.pageKey);
      return answerPageStart();
    // The small Ghost button in the Page's corner asks for a Summon, as a toolbar click does (task 27.1).
    case 'summon':
      return sender.tab !== undefined && message.source === 'button' ? summonTab(sender.tab, 'button').then(() => undefined) : undefined;
    case 'watch-event':
      return answerWatchEvent(message, sender);
    case 'remember-errors':
      return answerRememberErrors(message, sender);
    case 'note-submit':
      return answerNoteSubmit(message, sender);
    case 'take-submit':
      return answerTakeSubmit(sender);
    case 'help-request':
      return answerHelpRequest(message, sender.tab?.id);
    case 'contacts':
      return answerContacts();
    // One of the User's own details, only for this extension's content script in a tab being helped (task 27.6).
    case 'my-details':
      return answerMyDetails(message, sender);
    // Voice questions come only from a tab, after the User's press (task 23.2).
    case 'voice-start':
      return sender.tab === undefined ? undefined : answerVoiceStart(sender);
    case 'voice-stop':
      return stopVoiceForTab(sender.tab?.id, message.cancel === true);
    // The natural voice reads a tab's shown answer only (task 23.3).
    case 'speak':
      return sender.tab === undefined ? undefined : answerSpeak(message, sender);
    // The tab asks for the offer's speech while the offer is shown, and nothing plays (task 24.6).
    case 'warm-voice':
      return sender.tab === undefined ? undefined : answerWarmVoice(message);
    case 'stop-speech':
      return sender.tab === undefined ? undefined : stopSpeechForTab(sender.tab.id);
    // The tab says that the natural voice did not start in time. It waits for the reply before it reads with its own voice (task 24.4).
    case 'voice-problem':
      return sender.tab === undefined ? undefined : answerVoiceProblem(message);
    // Only the Caregiver_Panel may spend a Gemini speech request on the test sentence (task 24.4).
    case 'test-voice':
      return fromExtensionPage(sender) ? answerTestVoice() : undefined;
    // The offscreen document tells when a sound ends. A tab cannot send it (task 24.1).
    case 'audio-event':
      return sender.tab === undefined ? answerAudioEvent(message, sender) : undefined;
    // The offscreen document's listener is ready, so the worker stops waiting to send (task 24.8).
    case 'offscreen-ready':
      if (sender.tab === undefined && fromExtensionPage(sender)) noteOffscreenReady();
      return undefined;
    default:
      return undefined;
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  handleInstalled(details).catch(logError);
  // The context-menu item is made again on every install and update (task 27.5).
  createExplainMenu().catch(logError);
  // Chrome puts the content script only into Pages that load after an install or an update, so
  // the tabs already open get it now.
  if (details.reason === 'install' || details.reason === 'update') injectOpenTabs().catch(logError);
});

// A browser start: a governor record that cannot be read has held back every offer, so it is
// replaced with an empty one now (3.13).
chrome.runtime.onStartup.addListener(() => {
  replaceDamagedRecord().catch(logError);
});

chrome.runtime.onMessage.addListener((message: ContentToWorkerMessage | OffscreenToWorkerMessage | PanelToWorkerMessage, sender, sendResponse) => {
  const reply = route(message, sender);
  if (!reply) return false;
  reply.then(sendResponse, (error: unknown) => {
    logError(error);
    sendResponse(undefined);
  });
  return true;                                   // keeps the channel open for the reply
});

// Chrome reports the loading status when a tab starts a new document, also one with no content
// script, such as a chrome:// page or an error page, which sends no page-start.
// The complete status lets a Page that did not load, such as one at a lookalike address, get the
// Scam_Warning in a popup (lookalike-tab.ts).
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') checkLoadingTab(tabId).catch(logError);
  checkLoadedTab(tabId, changeInfo, tab).catch(logError);
});

// The toolbar button has no popup, so a click Summons the Ghost (4.2).
chrome.action.onClicked.addListener((tab) => {
  summonTab(tab, 'toolbar').catch(logError);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== SUMMON_COMMAND && command !== EXPLAIN_COMMAND) return;
  const target = tab
    ? Promise.resolve(tab)
    : chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([active]) => active);
  // The explain-selection shortcut is the keyboard way to "Ask the Ghost about this" (task 27.5).
  target.then((found) => (command === EXPLAIN_COMMAND ? explainTab(found) : summonTab(found, 'shortcut'))).catch(logError);
});

// The context-menu item on selected text asks the Ghost about the selection (task 27.5).
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === EXPLAIN_MENU_ID) explainTab(tab, info.selectionText ?? '').catch(logError);
});

// Chrome keeps menu items between starts, but an update or a reload of the extension may not, so the item is made again at each start (task 27.5).
createExplainMenu().catch(logError);

// A saved settings change, such as one from the Caregiver_Panel, reaches every tab (13.4).
chrome.storage.onChanged.addListener((changes, area) => {
  pushSettings(changes, area).catch(logError);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  forgetTab(tabId).catch(logError);
  forgetLookalikeTab(tabId).catch(logError);
  stopVoiceForTab(tabId, true).catch(logError);
  stopSpeechForTab(tabId).catch(logError);
  answerCache.forgetTab(tabId);
});

// Chrome replaces a tab with another one when it swaps in a Page that it loaded out of sight.
chrome.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
  forgetTab(removedTabId).catch(logError);
  answerCache.forgetTab(removedTabId);
});
