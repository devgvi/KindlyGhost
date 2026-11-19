// @vitest-environment jsdom
// Checks the "Try the helper" buttons (task 21.4): the service worker runs the built-in sample
// outline through the chosen chain or one provider alone, with stand-in cloud and on-device
// providers so no request leaves the test, and the panel shows the answer. Criteria: 7.5, 7.11, 7.14.
import { beforeEach, expect, it } from 'vitest';
import { answerTestHelper, type Providers } from '../../src/background/help.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { cloudError } from '../../src/helper/cloud-problem.ts';
import { TEST_CLOUD_HINT, TEST_ERRORS, TEST_HELPER_LABEL, TEST_RUNNING } from '../../src/panel/text.ts';
import type { TestHelperReply } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { Settings } from '../../src/shared/types.ts';
import { answeredByText } from '../../src/ui/answered-by.ts';
import { ANSWERED_BY_LABELS, ANSWERED_INSTEAD_LABELS, CLOUD_PROBLEM_TEXT } from '../../src/ui/text.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const KEY = `AIza${'k'.repeat(35)}`;
const GOOD = { purpose: 'This page lets you join the library newsletter.', wants: 'It wants your name and email.' };
const answering = (name: ModelProvider['name']): ModelProvider => ({ name, run: async () => GOOD });
const failing = (name: ModelProvider['name']): ModelProvider => ({ name, run: async () => Promise.reject(new Error('HTTP 500')) });

let fake: ChromeFake;
beforeEach(() => {
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
});

async function save(settings: Partial<Settings>, onDeviceStatus = 'cannot run'): Promise<void> {
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings } });
  await fake.storage.session.set({ onDeviceStatus });
}

it('runs the sample through Gemini when it is chosen with a key (7.5)', async () => {
  await save({ modelLocation: 'cloud', cloudApiKey: KEY });
  const providers: Providers = { cloud: answering('cloud'), 'on-device': failing('on-device'), 'local-fallback': localFallback };
  const reply = await answerTestHelper({ type: 'test-helper', mode: 'chosen' }, providers);
  expect(reply).toEqual({ ok: true, summary: `${GOOD.purpose} ${GOOD.wants}`, answeredBy: 'cloud', ms: expect.any(Number) });
  // The model that answered goes in the reply (22.5).
  const backup: ModelProvider = { name: 'cloud', run: async (_task, _outline, _signal, onModel) => (onModel?.('gemini-3.6-flash'), GOOD) };
  expect(await answerTestHelper({ type: 'test-helper', mode: 'cloud' }, { ...providers, cloud: backup })).toMatchObject({ model: 'gemini-3.6-flash' });
});

it('falls back to simple rules when Gemini fails and the AI on this computer is not ready (7.11, 7.14)', async () => {
  await save({ modelLocation: 'cloud', cloudApiKey: KEY });
  const providers: Providers = { cloud: failing('cloud'), 'on-device': answering('on-device'), 'local-fallback': localFallback };
  const reply = await answerTestHelper({ type: 'test-helper', mode: 'chosen' }, providers);
  expect(reply).toMatchObject({ ok: true, answeredBy: 'local-fallback' });
  expect(reply.ok && reply.summary).toMatch(/cookie/i);
});

it('tries one helper alone, and says why one could not answer', async () => {
  await save({ modelLocation: 'on-device', cloudApiKey: '' }, 'needs a download');
  const providers: Providers = { cloud: answering('cloud'), 'on-device': answering('on-device'), 'local-fallback': localFallback };
  expect(await answerTestHelper({ type: 'test-helper', mode: 'cloud' }, providers)).toMatchObject({ ok: false, error: 'cloud' });
  expect(await answerTestHelper({ type: 'test-helper', mode: 'on-device' }, providers)).toMatchObject({ ok: false, error: 'on-device-not-ready' });
  expect(await answerTestHelper({ type: 'test-helper', mode: 'rules' }, providers)).toMatchObject({ ok: true, answeredBy: 'local-fallback' });
  await save({ cloudApiKey: KEY });
  const broken: Providers = { ...providers, cloud: failing('cloud') };
  expect(await answerTestHelper({ type: 'test-helper', mode: 'cloud' }, broken)).toMatchObject({ ok: false, error: 'cloud' });
});

it('carries why Gemini failed to the reply, and the panel says it with Google\'s words quoted (22.3)', async () => {
  await save({ modelLocation: 'cloud', cloudApiKey: KEY });
  const problem = { kind: 'http', code: 400, said: 'INVALID_ARGUMENT: Unknown name "responseFormat".' } as const;
  const cloud: ModelProvider = { name: 'cloud', run: async () => Promise.reject(cloudError('HTTP 400', problem)) };
  const providers: Providers = { cloud, 'on-device': failing('on-device'), 'local-fallback': localFallback };
  expect(await answerTestHelper({ type: 'test-helper', mode: 'chosen' }, providers)).toMatchObject({ ok: true, answeredBy: 'local-fallback', cloudProblem: problem });
  expect(await answerTestHelper({ type: 'test-helper', mode: 'cloud' }, providers)).toMatchObject({ ok: false, error: 'cloud', cloudProblem: problem });

  let answer: (reply: TestHelperReply) => void = () => undefined;
  fake.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if ((message as { type?: string }).type !== 'test-helper') return false;
    answer = sendResponse;
    return true;
  });
  await startPanel(document);
  const result = document.getElementById('test-helper-result') as HTMLElement;
  const main = [...document.querySelectorAll('button')].find((node) => node.textContent === TEST_HELPER_LABEL) as HTMLButtonElement;
  const lines = (): (string | null)[] => [...result.querySelectorAll('p')].map((node) => node.textContent);
  main.click();
  answer({ ok: true, summary: 'This page lets you sign up.', answeredBy: 'local-fallback', ms: 900, cloudProblem: problem });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(lines()[1]).toBe(`Gemini sent back error 400. Check the key. Google said "INVALID_ARGUMENT: Unknown name "responseFormat"". ${ANSWERED_INSTEAD_LABELS['local-fallback']}`);
  main.click();
  answer({ ok: false, error: 'cloud', ms: 20_000, cloudProblem: { kind: 'timeout' } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(lines()).toEqual([CLOUD_PROBLEM_TEXT.timeout]);   // a timeout never says to check the key (22.7)
  main.click();
  answer({ ok: false, error: 'cloud', ms: 900, cloudProblem: { kind: 'network' } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(lines()).toEqual([CLOUD_PROBLEM_TEXT.network, TEST_CLOUD_HINT]);
});

it('says the Gemini reason in the Speech_Bubble label only when another helper answered (22.3)', () => {
  expect(answeredByText('local-fallback')).toBe(ANSWERED_BY_LABELS['local-fallback']);
  expect(answeredByText('cloud', { kind: 'network' })).toBe(ANSWERED_BY_LABELS.cloud);
  expect(answeredByText('on-device', { kind: 'network' })).toBe(`${CLOUD_PROBLEM_TEXT.network} ${ANSWERED_INSTEAD_LABELS['on-device']}`);
  expect(answeredByText('local-fallback', { kind: 'http', code: 403 })).toBe('Gemini sent back error 403. Check the key. I used simple rules.');
  // After every retry and backup model, a busy reply reads as busy (22.5).
  const busy = { kind: 'http', code: 503, said: 'UNAVAILABLE: This model is currently experiencing high demand.' } as const;
  expect(answeredByText('local-fallback', busy)).toBe('Gemini is busy right now. I used simple rules.');
});

it('shows the summary, the label, and the time, with the buttons disabled while it runs', async () => {
  await save({});
  let answer: (reply: TestHelperReply) => void = () => undefined;
  fake.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if ((message as { type?: string }).type !== 'test-helper') return false;
    answer = sendResponse;
    return true;
  });
  await startPanel(document);
  const result = document.getElementById('test-helper-result') as HTMLElement;
  expect(result.getAttribute('role')).toBe('status');
  const main = [...document.querySelectorAll('button')].find((node) => node.textContent === TEST_HELPER_LABEL) as HTMLButtonElement;
  main.focus();
  main.click();
  expect(result.textContent).toBe(TEST_RUNNING);
  expect(main.getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(main);
  answer({ ok: true, summary: 'This page lets you sign up.', answeredBy: 'cloud', ms: 1_234, model: 'gemini-3.6-flash' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect([...result.querySelectorAll('p')].map((node) => node.textContent)).toEqual([
    'This page lets you sign up.',
    ANSWERED_BY_LABELS.cloud,
    'It came from gemini-3.6-flash.',
    'It took 1.2 seconds.',
  ]);
  expect(main.hasAttribute('aria-disabled')).toBe(false);
  main.click();
  answer({ ok: false, error: 'on-device-not-ready', ms: 3 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(result.textContent).toBe(TEST_ERRORS['on-device-not-ready']);
});
