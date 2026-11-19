// Offscreen document entry point. The service worker opens it for On_Device_Model calls
// (design.md "Manifest permissions", `offscreen`) and for voice questions (task 23.2). Content
// script messages reach this page too, so it answers only messages from the extension itself:
// `model-run` from its own pages and worker, and `record-start` and `record-stop` from the
// service worker alone.
import type { Message } from '../shared/messages.ts';
import { answerModelRun } from './model-run.ts';
import { record, stopRecording } from './recorder.ts';

/** Whether a message comes from the extension's service worker, and not from a tab or another page. */
export function fromServiceWorker(sender: chrome.runtime.MessageSender): boolean {
  const worker = chrome.runtime.getManifest().background;
  const script = worker !== undefined && 'service_worker' in worker ? worker.service_worker : undefined;
  return sender.id === chrome.runtime.id && sender.tab === undefined && script !== undefined && sender.url === chrome.runtime.getURL(script);
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  if (message?.type === 'record-start' || message?.type === 'record-stop') {
    if (!fromServiceWorker(sender)) return false;
    if (message.type === 'record-stop') {
      stopRecording();
      return false;
    }
    record(message).then(sendResponse, () => sendResponse({ ok: false, error: 'failed' }));
    return true;
  }
  if (message?.type !== 'model-run' || sender.id !== chrome.runtime.id || sender.tab !== undefined) return false;
  answerModelRun(message).then(sendResponse, () => sendResponse({ ok: false, error: 'Error' }));
  return true;                                   // keeps the channel open for the reply
});
