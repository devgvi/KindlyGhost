// Checks that a busy Gemini costs seconds, not the whole time limit (task 23.10): hedged requests,
// the busy notice, and the service worker's answer cache. fetch is a stand-in on fake timers, so
// no test calls the real Gemini API. Criteria: 7.5, 7.14.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnswerCache } from '../../src/background/answer-cache.ts';
import { answerHelpRequest } from '../../src/background/help.ts';
import { makeCloudProvider } from '../../src/helper/cloud-run.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { passes } from '../../src/helper/run-chain.ts';
import { ANSWER_CACHE_MAX, ANSWER_CACHE_MS, CLOUD_BACKUP_MODEL_IDS, CLOUD_HEDGE_MS, CLOUD_MODEL_ID, CLOUD_TIMEOUT_MS } from '../../src/shared/constants.ts';
import type { HelpRequestMessage, HelpResult } from '../../src/shared/messages.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { QUESTION_BUSY_MESSAGE } from '../../src/ui/text.ts';
import { installChromeFake } from '../support/chrome-fake.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({ title: 'Sign in', forms: [{ selector: '#f', fields: [outlineField('#email', 'Email', { type: 'email', required: true })], buttons: [] }] });
const GOOD = { purpose: 'This page lets you sign in.', wants: 'It wants your email.' };
const BAD = { purpose: 3 };
const reply = (answer: unknown): Response => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
const busy = (): Response => new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE' } }), { status: 503 });
const model = (url: string): string => url.replace('https://gemini.test/', '');

interface Call {
  model: string;
  at: number;
  aborted: boolean;
}

/**
 * Stands in for fetch: `plan` gives each model's reply and the ms before it comes, or null for a
 * request that hangs until it is aborted. Notes each call and the most requests at once.
 */
function fakeFetch(plan: Record<string, { after: number; reply: () => Response } | null>): { calls: Call[]; most: () => number } {
  const calls: Call[] = [];
  const startedAt = Date.now();
  let running = 0;
  let most = 0;
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    const call: Call = { model: model(url), at: Date.now() - startedAt, aborted: false };
    calls.push(call);
    running += 1;
    most = Math.max(most, running);
    const step = plan[call.model] ?? null;
    return new Promise((resolve, reject) => {
      const timer = step === null ? undefined : setTimeout(() => (running -= 1, resolve(step.reply())), step.after);
      init.signal?.addEventListener('abort', () => {
        clearTimeout(timer);
        running -= 1;
        call.aborted = true;
        reject(new DOMException('stopped', 'AbortError'));
      });
    });
  });
  return { calls, most: () => most };
}

const provider = (): ReturnType<typeof makeCloudProvider> => makeCloudProvider({ readKey: () => Promise.resolve('test-key'), url: (id) => `https://gemini.test/${id}` });
const [SECOND, THIRD, FOURTH] = CLOUD_BACKUP_MODEL_IDS as [string, string, string];

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hedged Gemini requests', () => {
  it('takes a fast second model over a slow first one, and aborts the first', async () => {
    const { calls } = fakeFetch({ [CLOUD_MODEL_ID]: null, [SECOND]: { after: 300, reply: () => reply(GOOD) } });
    const models: string[] = [];
    const answer = provider().run('summary', outline, new AbortController().signal, (id) => models.push(id));
    await vi.advanceTimersByTimeAsync(CLOUD_HEDGE_MS + 300);
    expect(await answer).toEqual(GOOD);
    expect(models).toEqual([SECOND]);
    expect(calls).toEqual([
      { model: CLOUD_MODEL_ID, at: 0, aborted: true },
      { model: SECOND, at: CLOUD_HEDGE_MS, aborted: false },
    ]);
  });

  it('starts the next model at once after a 503', async () => {
    const { calls } = fakeFetch({ [CLOUD_MODEL_ID]: { after: 0, reply: busy }, [SECOND]: { after: 100, reply: () => reply(GOOD) } });
    const answer = provider().run('summary', outline, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(100);
    expect(await answer).toEqual(GOOD);
    expect(calls.map((call) => [call.model, call.at])).toEqual([[CLOUD_MODEL_ID, 0], [SECOND, 0]]);
  });

  it('never lets an answer that fails the checks win, and gives it back only when nothing passes', async () => {
    fakeFetch({ [CLOUD_MODEL_ID]: { after: 50, reply: () => reply(BAD) }, [SECOND]: { after: 500, reply: () => reply(GOOD) } });
    const answer = provider().run('summary', outline, new AbortController().signal, undefined, undefined, passes('summary', outline));
    await vi.advanceTimersByTimeAsync(600);
    expect(await answer).toEqual(GOOD);

    fakeFetch(Object.fromEntries([CLOUD_MODEL_ID, SECOND, THIRD, FOURTH].map((id) => [id, { after: 10, reply: () => reply(BAD) }])));
    const held = provider().run('summary', outline, new AbortController().signal, undefined, undefined, passes('summary', outline));
    await vi.advanceTimersByTimeAsync(100);
    expect(await held).toEqual(BAD);                                   // the chain then checks and rejects it as before
  });

  it('runs at most 3 requests at once and stops within CLOUD_TIMEOUT_MS', async () => {
    const { calls, most } = fakeFetch({ [THIRD]: { after: 4_500, reply: busy } });
    const settled = expect(provider().run('summary', outline, new AbortController().signal)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(CLOUD_TIMEOUT_MS);
    await settled;
    expect(most()).toBe(3);
    // The third model's 503 at 4.5 s frees a place, so the fourth starts at once.
    expect(calls.map((call) => [call.model, call.at])).toEqual([[CLOUD_MODEL_ID, 0], [SECOND, 2_000], [THIRD, 4_000], [FOURTH, 8_500]]);
  });

  it('says "Gemini is busy" for a question when every model is busy, and keeps the simple rules for a summary', async () => {
    vi.useRealTimers();                                                // every reply comes at once
    fakeFetch(Object.fromEntries([CLOUD_MODEL_ID, SECOND, THIRD, FOURTH].map((id) => [id, { after: 0, reply: busy }])));
    const chain = [provider(), localFallback];
    const ask: HelpRequestMessage = { type: 'help-request', requestId: 'q', pageKey: 'k', outline, task: 'question', question: 'Where do I sign in?', history: [] };
    expect(await answerHelp(ask, { status: 'cannot run', chain })).toMatchObject({ ok: false, slow: true });
    expect(checkPlainLanguage(QUESTION_BUSY_MESSAGE).ok).toBe(true);
    expect(QUESTION_BUSY_MESSAGE).toBe('Gemini is busy right now. Ask again in a minute.');
    const summary: HelpRequestMessage = { type: 'help-request', requestId: 's', pageKey: 'k', outline, task: 'summary', reason: 'summon' };
    expect(await answerHelp(summary, { status: 'cannot run', chain })).toMatchObject({ ok: true, answeredBy: 'local-fallback' });
  });
});

describe('the answer cache', () => {
  const ask = (question: string, pageKey = 'k', requestId = 'r1'): HelpRequestMessage => ({ type: 'help-request', requestId, pageKey, outline, task: 'question', question, history: [] });
  const answered = (answeredBy: 'cloud' | 'local-fallback' = 'cloud'): HelpResult => ({ type: 'help-result', requestId: 'r1', ok: true, task: 'question', answer: 'Press "Sign in".', answeredBy, answerNote: 'kept' });

  it('gives a repeated question on the same Page_Key the same answer and label, and nothing on another Page_Key or tab', () => {
    const cache = new AnswerCache();
    cache.set(1, ask('Where do I sign in?'), 'cloud', answered());
    expect(cache.get(1, ask('  where do I  sign in ', 'k', 'r2'), 'cloud')).toEqual({ ...answered(), requestId: 'r2' });
    expect(cache.get(2, ask('Where do I sign in?'), 'cloud')).toBeNull();
    expect(cache.get(1, ask('Where do I pay?'), 'cloud')).toBeNull();
    expect(cache.get(1, ask('Where do I sign in?', 'other'), 'cloud')).toBeNull();
    expect(cache.size).toBe(0);                                        // the tab's new Page_Key cleared its entries
  });

  it('keeps at most ANSWER_CACHE_MAX entries for ANSWER_CACHE_MS', () => {
    let now = 0;
    const cache = new AnswerCache(ANSWER_CACHE_MAX, ANSWER_CACHE_MS, () => now);
    for (let index = 0; index <= ANSWER_CACHE_MAX; index += 1) cache.set(1, ask(`Question ${index}?`), 'cloud', answered());
    expect(cache.size).toBe(ANSWER_CACHE_MAX);
    expect(cache.get(1, ask('Question 0?'), 'cloud')).toBeNull();      // the oldest went first
    expect(cache.get(1, ask('Question 1?'), 'cloud')).not.toBeNull();
    now = ANSWER_CACHE_MS;
    expect(cache.get(1, ask('Question 1?'), 'cloud')).toBeNull();
  });

  it('never keeps an error, the busy notice, or a Local_Fallback answer, and forgets a closed tab', () => {
    const cache = new AnswerCache();
    cache.set(1, ask('A?'), 'cloud', { type: 'help-result', requestId: 'r1', ok: false, slow: true });
    cache.set(1, ask('B?'), 'cloud', { type: 'help-result', requestId: 'r1', ok: false });
    cache.set(1, ask('C?'), 'cloud', answered('local-fallback'));
    expect(cache.size).toBe(0);
    cache.set(1, ask('D?'), 'cloud', answered());
    cache.set(2, ask('D?'), 'cloud', answered());
    cache.forgetTab(1);
    expect(cache.get(1, ask('D?'), 'cloud')).toBeNull();
    expect(cache.get(2, ask('D?'), 'cloud')).not.toBeNull();
  });

  it('answers a repeated request in the service worker without asking Gemini again', async () => {
    vi.useRealTimers();
    const fake = installChromeFake();
    await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, modelLocation: 'cloud', cloudApiKey: `AIza${'k'.repeat(35)}` } });
    const fetchMock = vi.fn(async () => reply(GOOD));
    vi.stubGlobal('fetch', fetchMock);
    const cache = new AnswerCache();
    const summary: HelpRequestMessage = { type: 'help-request', requestId: 's1', pageKey: 'k', outline, task: 'summary', reason: 'summon' };
    const first = await answerHelpRequest(summary, 7, cache);
    expect(first).toMatchObject({ ok: true, answeredBy: 'cloud' });
    expect(await answerHelpRequest({ ...summary, requestId: 's2' }, 7, cache)).toEqual({ ...first, requestId: 's2' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
