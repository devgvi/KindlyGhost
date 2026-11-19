// @vitest-environment jsdom
// Checks the reason shown when the Helper turns down a Gemini answer (task 22.4): runChain names
// the answer check that failed, the reply carries it, and the panel and the "Answered by" line
// say it in plain words, with a hint that the key works. Criteria: 7.5, 7.14, 4.3, 4.4.
import { beforeEach, expect, it } from 'vitest';
import { answerTestHelper, type Providers } from '../../src/background/help.ts';
import { cloudProblemOf } from '../../src/helper/cloud-problem.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { TEST_ONLY_LABELS, TEST_REJECTED_HINT } from '../../src/panel/text.ts';
import type { AnswerProblem } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { answeredByText } from '../../src/ui/answered-by.ts';
import { ANSWERED_INSTEAD_LABELS, CLOUD_REJECTED_TEXT } from '../../src/ui/text.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const KEY = `AIza${'k'.repeat(35)}`;
const PURPOSE = 'This page lets you join the library newsletter.';

/** For each answer check, a Gemini answer about the sample page that fails only that check. */
const REJECTED: [AnswerProblem, unknown, string][] = [
  ['schema', { purpose: PURPOSE }, CLOUD_REJECTED_TEXT.schema],
  ['reading-grade', { purpose: PURPOSE, wants: 'It wants you to authenticate your identity using the verification functionality.' }, CLOUD_REJECTED_TEXT.grade],
  ['sentence-count', { purpose: 'This page is for a newsletter. You can join here. It is free.', wants: 'It wants your name.' }, CLOUD_REJECTED_TEXT.sentences],
  ['quote-marks', { purpose: PURPOSE, wants: 'Type your height, such as 5\' 10", in the box.' }, CLOUD_REJECTED_TEXT.quotes],
  ['microsoft-mark', { purpose: PURPOSE, wants: 'It wants you to sign in to your Microsoft account.' }, CLOUD_REJECTED_TEXT.mark],
];

let fake: ChromeFake;
beforeEach(async () => {
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, modelLocation: 'cloud', cloudApiKey: KEY } });
  await fake.storage.session.set({ onDeviceStatus: 'cannot run' });
});

const providersFor = (raw: unknown): Providers => {
  const cloud: ModelProvider = { name: 'cloud', run: async () => raw };
  return { cloud, 'on-device': cloud, 'local-fallback': localFallback };
};

it.each(REJECTED)('names the %s check when it turns down a Gemini answer', async (check, raw, text) => {
  const providers = providersFor(raw);
  const chosen = await answerTestHelper({ type: 'test-helper', mode: 'chosen' }, providers);
  expect(chosen).toMatchObject({ ok: true, answeredBy: 'local-fallback', cloudProblem: { kind: 'rejected', check } });
  expect(answeredByText('local-fallback', { kind: 'rejected', check })).toBe(`${text} ${ANSWERED_INSTEAD_LABELS['local-fallback']}`);

  // "Try just Gemini online" says Gemini answered and that the key works, not to check the key.
  fake.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if ((message as { type?: string }).type !== 'test-helper') return false;
    void answerTestHelper({ type: 'test-helper', mode: 'cloud' }, providers).then(sendResponse);
    return true;
  });
  await startPanel(document);
  const only = [...document.querySelectorAll('button')].find((node) => node.textContent === TEST_ONLY_LABELS.cloud) as HTMLButtonElement;
  only.click();
  const result = document.getElementById('test-helper-result') as HTMLElement;
  await expect.poll(() => [...result.querySelectorAll('p')].map((node) => node.textContent)).toEqual([text, TEST_REJECTED_HINT]);
});

it('keeps only a known check name in a rejected reason', () => {
  expect(cloudProblemOf({ kind: 'rejected', check: 'reading-grade', said: 'page text' })).toEqual({ kind: 'rejected', check: 'reading-grade' });
  expect(cloudProblemOf({ kind: 'rejected', check: 'the answer text' })).toBeUndefined();
  expect(cloudProblemOf({ kind: 'rejected' })).toBeUndefined();
});
