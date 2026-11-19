// Checks the fixes from the real-site check (task 23.5): sentence capitals in AI answers, the
// wait or skip after Gemini's HTTP 429, and the score that npm run check:real-sites prints.
// fetch is stubbed, so no test calls the real Gemini API. Criteria: 4.3, 5.11, 7.5, 7.14.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { capitalizeSentences } from '../../src/helper/answers.ts';
import { retryDelayMs } from '../../src/helper/cloud-problem.ts';
import { makeCloudProvider, rateLimitWait } from '../../src/helper/cloud-run.ts';
import { CLOUD_BACKUP_MODEL_IDS, CLOUD_MIN_ATTEMPT_MS, CLOUD_MODEL_ID, CLOUD_RATE_LIMIT_MARGIN_MS, CLOUD_TIMEOUT_MS } from '../../src/shared/constants.ts';
import { pageOutline } from '../support/page-outline.ts';
import { onTopic, parseSites, scoreAnswer, totalScores } from '../../tools/real-sites-score.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('capitalizeSentences', () => {
  it('starts each sentence with a capital and leaves quoted labels as they are', () => {
    expect(capitalizeSentences('this website is for reading. press "sign in. now" at the top? yes.')).toBe(
      'This website is for reading. Press "sign in. now" at the top? Yes.',
    );
    expect(capitalizeSentences('"continue" is at the bottom. it is blue.')).toBe('"continue" is at the bottom. It is blue.');
    expect(capitalizeSentences('Go to example.com today.')).toBe('Go to example.com today.');
  });
});

describe('the wait after HTTP 429', () => {
  const GOOD = { answer: 'Press "Search".', evidence: 'Search' };
  const ok = (): Response => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD) }] } }] }));
  const limited = (delay?: string): Response =>
    new Response(
      JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: delay === undefined ? [] : [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] } }),
      { status: 429 },
    );
  const provider = makeCloudProvider({ readKey: () => Promise.resolve('test-key'), url: (model) => `https://gemini.test/${model}` });

  it('reads Retry-After and RetryInfo, and waits only when the delay fits the time left', () => {
    expect(retryDelayMs('3', '')).toBe(3_000);
    expect(retryDelayMs(null, JSON.stringify({ error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.5s' }] } }))).toBe(1_500);
    expect(retryDelayMs(null, '{}')).toBeUndefined();
    expect(rateLimitWait(2_000, 2_000 + CLOUD_MIN_ATTEMPT_MS + CLOUD_RATE_LIMIT_MARGIN_MS)).toBe(2_000);
    expect(rateLimitWait(2_000, 2_000 + CLOUD_MIN_ATTEMPT_MS)).toBeNull();
    expect(rateLimitWait(undefined, CLOUD_TIMEOUT_MS)).toBeNull();
  });

  it('starts the next model at once after a 429, and starts the limited model again only after its delay (23.10)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const calls: { url: string; at: number }[] = [];
    const startedAt = Date.now();
    const replies = [limited('2s'), ok()];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push({ url, at: Date.now() - startedAt });
      return replies.shift() ?? ok();
    });
    const url = (model: string | undefined): string => `https://gemini.test/${model}`;
    expect(await provider.run('question', pageOutline(), new AbortController().signal)).toEqual(GOOD);
    expect(calls).toEqual([
      { url: url(CLOUD_MODEL_ID), at: 0 },
      { url: url(CLOUD_BACKUP_MODEL_IDS[0]), at: 0 },                  // no wait and no repeat of the 429
    ]);

    // Within Google's 2 s the limited model waits, and after them it goes first again.
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await provider.run('question', pageOutline(), new AbortController().signal)).toEqual(GOOD);
    expect(calls.map((call) => call.url)).toEqual([url(CLOUD_BACKUP_MODEL_IDS[0])]);
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await provider.run('question', pageOutline(), new AbortController().signal)).toEqual(GOOD);
    expect(calls.map((call) => call.url)).toEqual([url(CLOUD_MODEL_ID)]);
  });
});

describe('the real-site score', () => {
  it('reads the sites file and scores answered, on the question asked, and the right target', () => {
    const { sites, skipped } = parseSites(
      ['# a comment', 'https://www.bbc.co.uk/news', 'https://www.bbc.co.uk/news | How do I search? | target~/search/i | answers-question', 'not an address'].join('\n'),
    );
    expect(skipped).toEqual(['not an address']);
    expect(sites).toHaveLength(1);
    const expectation = sites[0]?.expect.get('How do I search?');
    expect(expectation).toEqual({ target: /search/i, answersQuestion: true });

    expect(onTopic('How do I search?', 'This website is for reading the news.')).toBe(false);
    expect(onTopic('What is this page for?', 'This page is for applying for a passport.')).toBe(true);
    const off = scoreAnswer('How do I search?', 'This website is for reading.', 'Search', expectation);
    expect(off).toEqual({ answered: true, onTopic: false, rightTarget: true, met: 1, expected: 2 });
    const good = scoreAnswer('How do I search?', 'Press "Search" at the top.', 'Search Wikipedia', expectation);
    const none = scoreAnswer('Where do I pay?', null, null);
    expect(totalScores([off, good, none])).toEqual({
      questions: 3,
      answered: 2,
      onTopic: 1,
      targetsExpected: 2,
      rightTargets: 2,
      expectationsMet: 3,
      expectations: 4,
    });
  });
});
