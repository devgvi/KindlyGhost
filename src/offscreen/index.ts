// Offscreen document entry point. The service worker opens it for On_Device_Model calls
// (design.md "Manifest permissions", `offscreen`) and for voice questions (task 23.2). Content
// script messages reach this page too, so it answers only messages from the extension itself:
// `model-run` and `model-status` from its own pages and worker, and `record-start`,
// `record-stop`, `play-audio`, and `stop-audio` from the extension's own contexts with no tab
// (task 24.1, 24.4, 24.8). It plays with an <audio> element, from a WAV Blob object URL.
import { readAvailability } from '../helper/prompt-api.ts';
import type { Message, OffscreenReadyMessage } from '../shared/messages.ts';
import { playAudio, stopAudio } from './audio.ts';
import { answerModelRun } from './model-run.ts';
import { record, stopRecording } from './recorder.ts';

/**
 * Whether a message comes from the extension itself and not from a tab or another extension
 * (task 24.8). Chrome may leave out `url` for a message from the service worker, or give another
 * one, so the rule is: the extension's id, no tab, and an `origin` or `url`, when there is one,
 * on the extension's own address.
 */
export function fromServiceWorker(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || sender.tab !== undefined) return false;
  const own = chrome.runtime.getURL('');
  if (sender.url !== undefined && !sender.url.startsWith(own)) return false;
  // An origin has no slash at the end, and the extension's address has one.
  if (sender.origin !== undefined && !`${sender.origin}/`.startsWith(own)) return false;
  return true;
}

chrome.runtime.onMessage.addListener((message: Message, sender, sendResponse) => {
  if (message?.type === 'play-audio' || message?.type === 'stop-audio') {
    if (!fromServiceWorker(sender)) return false;
    if (message.type === 'stop-audio') {
      stopAudio(message.tabId);
      return false;
    }
    playAudio(message, {
      createContext: () => new AudioContext(),
      createAudio: () => new Audio(),
      createUrl: (blob) => URL.createObjectURL(blob),
      revokeUrl: (url) => URL.revokeObjectURL(url),
      report: (event) => void chrome.runtime.sendMessage(event).catch(() => undefined),
    }).then(sendResponse, () => sendResponse({ event: 'error' }));
    return true;
  }
  if (message?.type === 'record-start' || message?.type === 'record-stop') {
    if (!fromServiceWorker(sender)) return false;
    if (message.type === 'record-stop') {
      stopRecording();
      return false;
    }
    record(message).then(sendResponse, () => sendResponse({ ok: false, error: 'failed' }));
    return true;
  }
  if (message?.type === 'model-status') {
    // Only the extension's own pages and worker may ask (task 24.3).
    if (sender.id !== chrome.runtime.id || sender.tab !== undefined) return false;
    void readAvailability().then((availability) => sendResponse({ availability }));
    return true;
  }
  if (message?.type !== 'model-run' || sender.id !== chrome.runtime.id || sender.tab !== undefined) return false;
  answerModelRun(message).then(sendResponse, () => sendResponse({ ok: false, error: 'Error' }));
  return true;                                   // keeps the channel open for the reply
});

// The listener is registered, so the service worker may send now (task 24.8).
try {
  chrome.runtime.sendMessage({ type: 'offscreen-ready' } satisfies OffscreenReadyMessage)?.catch(() => undefined);
} catch {
  // No service worker to tell. It stops waiting by itself.
}
