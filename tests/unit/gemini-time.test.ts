// Checks that Gemini gets enough time, and that each reason it didn't answer says the right thing
// (tasks 22.7 and 22.8): the limits, the model order, the chain's time maths with Gemini first and
// the Local_Fallback last, the hedged requests (23.10), and the reason text for each status. fetch is
// stubbed, so no test calls the real Gemini API. Criteria: 4.6, 4.7, 7.5, 7.14.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { helpDeadline, providerChain, providerDeadline } from '../../src/helper/chain.ts';
import { cloudProvider } from '../../src/helper/cloud.ts';
import { cloudHint } from '../../src/panel/ai.ts';
import {
  CLOUD_BACKUP_MODEL_IDS,
  CLOUD_HEDGE_MS,
  CLOUD_MAX_IN_FLIGHT,
  CLOUD_MODEL_ID,
  CLOUD_TIMEOUT_MS,
  FALLBACK_RESERVE_MS,
  HELP_TIMEOUT_MS,
  ON_DEVICE_RESERVE_MS,
  SLOW_WAIT_MS,
} from '../../src/shared/constants.ts';
import type { CloudProblem } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { cloudProblemText } from '../../src/ui/answered-by.ts';
import { CLOUD_PROBLEM_TEXT } from '../../src/ui/text.ts';
import { installChromeFake } from '../support/chrome-fake.ts';
import { pageOutline } from '../support/page-outline.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the time limits', () => {
  it('starts a hedged Gemini request every 2 of its 20 seconds, inside a 35-second wait', () => {
    expect({ HELP_TIMEOUT_MS, CLOUD_TIMEOUT_MS, FALLBACK_RESERVE_MS, ON_DEVICE_RESERVE_MS, CLOUD_HEDGE_MS, CLOUD_MAX_IN_FLIGHT, SLOW_WAIT_MS }).toEqual({
      HELP_TIMEOUT_MS: 35_000,
      CLOUD_TIMEOUT_MS: 20_000,
      FALLBACK_RESERVE_MS: 2_000,
      ON_DEVICE_RESERVE_MS: 10_000,
      CLOUD_HEDGE_MS: 2_000,
      CLOUD_MAX_IN_FLIGHT: 3,
      SLOW_WAIT_MS: 8_000,
    });
  });

  it('tries the fast Flash-Lite models first, then the larger Flash models (22.8, 23.10)', () => {
    expect([CLOUD_MODEL_ID, ...CLOUD_BACKUP_MODEL_IDS]).toEqual(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash']);
  });

  it('keeps all of CLOUD_TIMEOUT_MS for Gemini first, the on-device AI its turn, and the Local_Fallback its reserve', () => {
    const actionAt = 1_000_000;
    const deadline = helpDeadline(actionAt);
    expect(deadline).toBe(actionAt + HELP_TIMEOUT_MS - FALLBACK_RESERVE_MS);
    const full = providerChain('cloud', 'ready', true, true);
    expect(providerDeadline(full, 0, deadline, actionAt)).toBe(actionAt + CLOUD_TIMEOUT_MS);
    // The on-device AI starts when the cloud stops, and has at least 13 s before the deadline.
    expect(providerDeadline(full, 1, deadline, actionAt + CLOUD_TIMEOUT_MS) - (actionAt + CLOUD_TIMEOUT_MS)).toBe(13_000);
    const short = providerChain('cloud', 'cannot run', true, true);
    expect(providerDeadline(short, 0, deadline, actionAt)).toBe(actionAt + CLOUD_TIMEOUT_MS);
    expect(actionAt + HELP_TIMEOUT_MS - deadline).toBe(FALLBACK_RESERVE_MS);
  });

  /** Runs the cloud provider on fake timers. `first` answers the first fetch; every other fetch hangs until stopped. */
  async function stopTimes(first?: () => Response): Promise<{ starts: number[]; stops: number[] }> {
    const fake = installChromeFake();
    await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, modelLocation: 'cloud', cloudApiKey: `AIza${'k'.repeat(35)}` } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.useFakeTimers();
    const startedAt = Date.now();
    const stops: number[] = [];
    const starts: number[] = [];
    let calls = 0;
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      calls += 1;
      starts.push(Date.now() - startedAt);
      if (calls === 1 && first !== undefined) return Promise.resolve(first());
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          stops.push(Date.now() - startedAt);
          reject(new DOMException('stopped', 'AbortError'));
        });
      });
    });
    const settled = expect(cloudProvider.run('summary', pageOutline(), new AbortController().signal)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(CLOUD_TIMEOUT_MS);
    await settled;
    return { starts, stops };
  }

  it('starts a model every CLOUD_HEDGE_MS, at most 3 at once, and stops them all at CLOUD_TIMEOUT_MS (23.10)', async () => {
    expect(await stopTimes()).toEqual({ starts: [0, 2_000, 4_000], stops: [CLOUD_TIMEOUT_MS, CLOUD_TIMEOUT_MS, CLOUD_TIMEOUT_MS] });
  });

  it('starts the next model at once after a busy reply, with no wait and no repeat (23.10)', async () => {
    const busy = (): Response => new Response(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE' } }), { status: 503 });
    expect(await stopTimes(busy)).toEqual({ starts: [0, 0, 2_000, 4_000], stops: [CLOUD_TIMEOUT_MS, CLOUD_TIMEOUT_MS, CLOUD_TIMEOUT_MS] });
  });
});

describe('the reason Gemini did not answer', () => {
  const said = 'UNAUTHENTICATED: API key not valid';
  it.each([400, 401, 403])('says to check the key for error %i, with Google\'s words after it', (code) => {
    expect(cloudProblemText({ kind: 'http', code })).toBe(`Gemini sent back error ${code}. Check the key.`);
    expect(cloudProblemText({ kind: 'http', code, said })).toBe(`Gemini sent back error ${code}. Check the key. Google said "${said}".`);
    expect(cloudHint({ kind: 'http', code }).join(' ')).not.toMatch(/key/i);   // said once, in the reason
  });

  it.each<[string, CloudProblem, string]>([
    ['429', { kind: 'http', code: 429, said: 'RESOURCE_EXHAUSTED: Quota exceeded' }, CLOUD_PROBLEM_TEXT.busy],
    ['503', { kind: 'http', code: 503, said: 'UNAVAILABLE: high demand' }, CLOUD_PROBLEM_TEXT.busy],
    ['a timeout', { kind: 'timeout' }, 'Gemini took too long. It may be busy. You can try again.'],
    ['a network error', { kind: 'network' }, CLOUD_PROBLEM_TEXT.network],
  ])('never says to check the key for %s', (_name, problem, text) => {
    expect(cloudProblemText(problem)).toBe(text);
    expect([cloudProblemText(problem), ...cloudHint(problem)].join(' ')).not.toMatch(/check the key/i);
  });
});
