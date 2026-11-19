// Checks the cloud provider with fetch stubbed, so no test calls the real Gemini API
// (design.md Key Decision 3, "Helper"). Criteria: 6.3, 6.4, 7.7, 7.14.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkAnswer } from '../../src/helper/answers.ts';
import { CLOUD_STUB_BUILD_MODE, CLOUD_STUB_ORIGIN, GEMINI_ORIGIN } from '../../src/helper/cloud-endpoint.ts';
import { cloudProblemOf, SAID_MAX } from '../../src/helper/cloud-problem.ts';
import { CLOUD_URL, cloudProvider } from '../../src/helper/cloud.ts';
import { ANSWER_SCHEMAS } from '../../src/helper/provider.ts';
import { CLOUD_BACKUP_MODEL_IDS, CLOUD_MODEL_ID, CLOUD_RETRY_WAIT_MS, CLOUD_TIMEOUT_MS } from '../../src/shared/constants.ts';
import { cloudProblemText } from '../../src/ui/answered-by.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake } from '../support/chrome-fake.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const KEY = `AIza${'k'.repeat(35)}`;
const PAGE_WORD = 'Zebracrossing';
const outline = pageOutline({
  title: `${PAGE_WORD} sign in`,
  forms: [{ selector: '#login', fields: [outlineField('#email', 'Email', { type: 'email', required: true })], buttons: [] }],
});
const GOOD = { purpose: 'This page lets you sign in.', wants: 'It wants your email.' };
const reply = (answer: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify({ responseId: 'abc-123', candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }), init);

let fetchMock: ReturnType<typeof vi.fn>;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  const fake = installChromeFake();
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, modelLocation: 'cloud', cloudApiKey: KEY } });
  fetchMock = vi.fn(async () => reply(GOOD));
  vi.stubGlobal('fetch', fetchMock);
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = (signal = new AbortController().signal, onModel?: (model: string) => void): Promise<unknown> =>
  cloudProvider.run('summary', outline, signal, onModel);
const MODELS = [CLOUD_MODEL_ID, ...CLOUD_BACKUP_MODEL_IDS];
const modelUrl = (model: string): string => `${GEMINI_ORIGIN}/v1beta/models/${model}:generateContent`;
const urls = (): string[] => fetchMock.mock.calls.map(([url]) => String(url));
const busyReply = (): Response =>
  new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'This model is currently experiencing high demand.' } }), { status: 503 });

describe('cloudProvider', () => {
  it('posts to generateContent with the key in the x-goog-api-key header, never in the URL', async () => {
    expect(await run()).toEqual(GOOD);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${GEMINI_ORIGIN}/v1beta/models/${CLOUD_MODEL_ID}:generateContent`);
    expect(url).not.toContain(KEY);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    expect(String(init.body)).not.toContain(KEY);
    const config = JSON.parse(String(init.body)).generationConfig;
    expect(config).toEqual({ responseMimeType: 'application/json', responseJsonSchema: ANSWER_SCHEMAS.summary, thinkingConfig: { thinkingLevel: 'low' } });
  });

  it.each([
    [400, 'INVALID_ARGUMENT', 'Invalid JSON payload received.'],
    [401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.'],
    [403, 'PERMISSION_DENIED', 'The caller does not have permission.'],
    [429, 'RESOURCE_EXHAUSTED', 'Quota exceeded.'],
  ])('carries HTTP %i with Google\'s error status and message, never the key (22.3)', async (code, status, message) => {
    const body = { error: { code, status, message: `${message} Key ${KEY} was used.\n${'x'.repeat(300)}` } };
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(body), { status: code }));   // fresh each try, as 429 is retried
    const error = await run().catch((caught: unknown) => caught);
    const problem = cloudProblemOf(error);
    expect(problem).toMatchObject({ kind: 'http', code, said: expect.stringMatching(new RegExp(`^${status}: ${message}`)) });
    const said = problem?.kind === 'http' ? (problem.said ?? '') : '';
    expect(said.length).toBeLessThanOrEqual(SAID_MAX);
    expect(said).not.toContain(KEY);
    expect(said).not.toMatch(/\n/);
  });

  it('names a timeout and a network failure apart (22.3)', async () => {
    fetchMock.mockRejectedValue(new DOMException('stopped', 'AbortError'));
    expect(cloudProblemOf(await run().catch((caught: unknown) => caught))).toEqual({ kind: 'timeout' });
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(cloudProblemOf(await run().catch((caught: unknown) => caught))).toEqual({ kind: 'network' });
    fetchMock.mockResolvedValueOnce(new Response('<html>bad</html>', { status: 400 }));
    expect(cloudProblemOf(await run().catch((caught: unknown) => caught))).toEqual({ kind: 'http', code: 400 });
  });

  it('splits CLOUD_TIMEOUT_MS between the models and stops at its end (22.5)', async () => {
    vi.useFakeTimers();
    const startedAt = Date.now();
    let stoppedAt = 0;
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')));
        }),
    );
    const result = run().finally(() => (stoppedAt = Date.now()));
    const settled = expect(result).rejects.toThrow('AbortError');
    await vi.advanceTimersByTimeAsync(CLOUD_TIMEOUT_MS);
    await settled;
    expect(stoppedAt - startedAt).toBeLessThanOrEqual(CLOUD_TIMEOUT_MS);
    expect(urls()).toEqual(MODELS.map((model) => modelUrl(model)));   // a slow model gets no retry; each backup gets its turn
  });

  it('stops at once when the chain aborts, even between tries (22.5)', async () => {
    fetchMock.mockImplementation(async () => busyReply());
    const chain = new AbortController();
    const result = run(chain.signal);
    setTimeout(() => chain.abort(), 100);                                 // during the wait before the retry
    const startedAt = Date.now();
    expect(cloudProblemOf(await result.catch((caught: unknown) => caught))).toMatchObject({ kind: 'http', code: 503 });
    expect(Date.now() - startedAt).toBeLessThan(CLOUD_RETRY_WAIT_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a busy model once, then answers (22.5)', async () => {
    fetchMock.mockResolvedValueOnce(busyReply());
    const models: string[] = [];
    expect(await run(undefined, (model) => models.push(model))).toEqual(GOOD);
    expect(urls()).toEqual([modelUrl(CLOUD_MODEL_ID), modelUrl(CLOUD_MODEL_ID)]);
    expect(models).toEqual([CLOUD_MODEL_ID]);
  });

  it('tries the backup models after the retry, and skips a backup Google no longer has (22.5)', async () => {
    fetchMock.mockResolvedValueOnce(busyReply()).mockResolvedValueOnce(busyReply());
    const models: string[] = [];
    expect(await run(undefined, (model) => models.push(model))).toEqual(GOOD);
    expect(urls()).toEqual([CLOUD_MODEL_ID, CLOUD_MODEL_ID, CLOUD_BACKUP_MODEL_IDS[0]].map((model) => modelUrl(model as string)));
    expect(models).toEqual([CLOUD_BACKUP_MODEL_IDS[0]]);
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(busyReply()).mockResolvedValueOnce(busyReply()).mockResolvedValueOnce(new Response('{}', { status: 404 }));
    expect(await run(undefined, (model) => models.push(model))).toEqual(GOOD);
    expect(models).toEqual([CLOUD_BACKUP_MODEL_IDS[0], CLOUD_BACKUP_MODEL_IDS[1]]);
  });

  it('never retries 400, 401, 403, or a 404 on the main model (22.5)', async () => {
    for (const code of [400, 401, 403, 404]) {
      fetchMock.mockClear();
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: code }));
      await expect(run()).rejects.toThrow(`HTTP ${code}`);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('says Gemini is busy when every try is busy (22.5)', async () => {
    fetchMock.mockImplementation(async () => busyReply());
    const problem = cloudProblemOf(await run().catch((caught: unknown) => caught));
    expect(fetchMock).toHaveBeenCalledTimes(MODELS.length + 1);
    expect(problem).toMatchObject({ kind: 'http', code: 503 });
    expect(problem && cloudProblemText(problem)).toBe('Gemini is busy right now.');
  });

  it('rejects on a status that is not OK, and with no saved key sends nothing', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 403 }));
    await expect(run()).rejects.toThrow('HTTP 403');
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
    fetchMock.mockClear();
    await expect(run()).rejects.toThrow('NoKey');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns an answer of the wrong shape, which then fails checkAnswer()', async () => {
    fetchMock.mockResolvedValue(reply({ purpose: 3 }));
    expect(checkAnswer('summary', await run(), outline).ok).toBe(false);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] })));
    await expect(run()).rejects.toThrow('BadJson');
  });

  it('logs only the module, the problem, and the response id, never the key or page text', async () => {
    fetchMock.mockResolvedValueOnce(new Response(`${PAGE_WORD} ${KEY}`, { status: 400 }));
    await expect(run()).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ responseId: 'abc-123', candidates: [{ content: { parts: [{ text: PAGE_WORD } ] } }] })),
    );
    await expect(run()).rejects.toThrow();
    expect(logged.mock.calls).toEqual([
      ['cloud:', 'HTTP 400'],
      ['cloud:', 'BadJson', 'abc-123'],
    ]);
  });
});

describe('cloud endpoint per build', () => {
  const entry = fileURLToPath(new URL('../../src/helper/cloud.ts', import.meta.url));
  const bundle = async (mode: string): Promise<string> => {
    const outDir = await mkdtemp(join(tmpdir(), 'kindly-ghost-cloud-'));
    try {
      await build({
        configFile: false,
        logLevel: 'silent',
        mode,
        build: { outDir, lib: { entry, formats: ['es'], fileName: () => 'cloud.js' } },
      });
      return await readFile(join(outDir, 'cloud.js'), 'utf8');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  };

  it('posts to Google in the release build and to the stub only in the cloud-stub build', async () => {
    const release = await bundle('production');
    expect(release).toContain(GEMINI_ORIGIN);
    expect(release).not.toMatch(/localhost|127\.0\.0\.1/);
    expect(await bundle(CLOUD_STUB_BUILD_MODE)).toContain(CLOUD_STUB_ORIGIN);
    expect(CLOUD_URL).not.toMatch(/localhost|127\.0\.0\.1/);
  }, 60_000);
});
