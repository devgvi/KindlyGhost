// Service worker entry point (manifest `background.service_worker`), loaded as an ES module.
// It only connects modules to Chrome events. Every listener is added here at the top level,
// because Chrome delivers the event that wakes a stopped worker only to those listeners.
import type { ContentToWorkerMessage } from '../shared/messages.ts';
import { handleInstalled } from './install.ts';
import { answerPageStart } from './page-start.ts';

/** Logs only the module and the error's name, never page text or settings (design.md "Error Handling"). */
function logError(error: unknown): void {
  console.error('background:', error instanceof Error ? error.name : 'Error');
}

function route(message: ContentToWorkerMessage): Promise<unknown> | undefined {
  switch (message.type) {
    case 'page-start':
      return answerPageStart();
    default:
      return undefined;
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  handleInstalled(details).catch(logError);
});

chrome.runtime.onMessage.addListener((message: ContentToWorkerMessage, _sender, sendResponse) => {
  const reply = route(message);
  if (!reply) return false;
  reply.then(sendResponse, (error: unknown) => {
    logError(error);
    sendResponse(undefined);
  });
  return true;                                   // keeps the channel open for the reply
});
