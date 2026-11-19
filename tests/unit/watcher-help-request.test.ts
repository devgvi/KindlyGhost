// @vitest-environment jsdom
// Checks the content script's help requests (design.md "Main flows", "Deadlines"; task 7.5).
// Criteria: 2.2, 4.6, 4.8, 5.12, 5.13.
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { HELP_TIMEOUT_MS } from '../../src/shared/constants.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

afterEach(() => {
  vi.useRealTimers();
});

const summary = { text: 'This page is for signing in. It wants your email.' };

/** A send() that holds each message until the test answers it. */
function heldSend() {
  const sent: { message: HelpRequestMessage; reply: (value: unknown) => void }[] = [];
  const send = vi.fn(
    (message: unknown) =>
      new Promise<unknown>((reply) => {
        sent.push({ message: message as HelpRequestMessage, reply });
      }),
  );
  return { send, sent };
}

it('sends the outline with a request id and resolves to the matching result', async () => {
  document.body.innerHTML = '<h1>Sign in</h1><input id="email" aria-label="Email">';
  const { send, sent } = heldSend();
  const pending = helpRequester({ send, pageKey: () => 'k' }).requestHelp('summary', 'accept');
  const { message, reply } = sent[0]!;
  expect(message).toMatchObject({ type: 'help-request', task: 'summary', reason: 'accept', pageKey: 'k' });
  expect(message.outline.headings[0]?.text).toBe('Sign in');
  reply({ type: 'help-result', requestId: message.requestId, ok: true, task: 'summary', summary });
  await expect(pending).resolves.toEqual({ task: 'summary', summary });
});

it('drops a result for an older request id, and an answer that arrives after HELP_TIMEOUT_MS (4.8)', async () => {
  vi.useFakeTimers();
  const { send, sent } = heldSend();
  const helper = helpRequester({ send, pageKey: () => 'k' });
  const first = helper.requestHelp('summary', 'accept');
  const second = helper.requestHelp('summary', 'try-again');
  await expect(first).resolves.toBe('failed');
  sent[1]!.reply({ type: 'help-result', requestId: sent[0]!.message.requestId, ok: true, task: 'summary', summary });
  await expect(second).resolves.toBe('failed');

  const third = helper.requestHelp('summary', 'try-again');
  await vi.advanceTimersByTimeAsync(HELP_TIMEOUT_MS);
  await expect(third).resolves.toBe('failed');
  sent[2]!.reply({ type: 'help-result', requestId: sent[2]!.message.requestId, ok: true, task: 'summary', summary });
  await expect(third).resolves.toBe('failed');
});

it('keeps only steps that match exactly one element, and fails with none (5.12, 5.13)', async () => {
  document.body.innerHTML = '<button id="go">Go</button><p class="x"></p><p class="x"></p>';
  const { send, sent } = heldSend();
  const helper = helpRequester({ send, pageKey: () => 'k' });
  const step = (selector: string) => ({ selector, instruction: 'Press "Go".', fieldKind: null });
  const pending = helper.requestHelp('steps', 'accept');
  sent[0]!.reply({ type: 'help-result', requestId: sent[0]!.message.requestId, ok: true, task: 'steps', steps: [step('.x'), step('#go')] });
  await expect(pending).resolves.toEqual({ task: 'steps', steps: [step('#go')] });
  const none = helper.requestHelp('steps', 'accept');
  sent[1]!.reply({ type: 'help-result', requestId: sent[1]!.message.requestId, ok: true, task: 'steps', steps: [step('.x')] });
  await expect(none).resolves.toBe('failed');
});
