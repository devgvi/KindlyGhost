// Checks how help goes through the chosen AI (task 21.3): the chain order for each
// Model_Location, the fallbacks, and each provider's share of the deadline. The cloud and
// on-device providers are stand-ins, so no request leaves the test.
// Criteria: 7.2, 7.3, 7.5, 7.6, 7.11, 7.14, 7.15.
import { afterEach, expect, it, vi } from 'vitest';
import { helpDeadline, providerChain, runChain } from '../../src/helper/chain.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { CLOUD_TIMEOUT_MS, FALLBACK_RESERVE_MS, HELP_TIMEOUT_MS, ON_DEVICE_RESERVE_MS } from '../../src/shared/constants.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  title: 'Sign in',
  forms: [{ selector: '#login', fields: [outlineField('#email', 'Email', { type: 'email', required: true })], buttons: [] }],
});
const GOOD = { purpose: 'This page lets you sign in.', wants: 'It wants your email.' };

const names = (chain: readonly ModelProvider[]): string[] => chain.map((provider) => provider.name);
const failing = (name: ModelProvider['name']): ModelProvider => ({ name, run: async () => Promise.reject(new Error('down')) });
/** A provider that answers only when it is aborted, and notes when that was. */
function hanging(name: ModelProvider['name'], abortedAt: number[]): ModelProvider {
  return {
    name,
    run: (_task, _outline, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          abortedAt.push(Date.now());
          reject(new DOMException('stopped', 'AbortError'));
        });
      }),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

it('puts Gemini online first only with a saved key, then the on-device AI when ready (7.2, 7.3, 7.5)', () => {
  expect(names(providerChain('cloud', 'ready', true, true))).toEqual(['cloud', 'on-device', 'local-fallback']);
  expect(names(providerChain('cloud', 'cannot run', true, true))).toEqual(['cloud', 'local-fallback']);
  expect(names(providerChain('cloud', 'ready', true, false))).toEqual(['on-device', 'local-fallback']);
  expect(names(providerChain('cloud', 'downloading', true, false))).toEqual(['local-fallback']);
});

it('uses the on-device AI, then the Local_Fallback, for the AI on this computer, even with a key (7.3, 7.11)', () => {
  expect(names(providerChain('on-device', 'ready', true, true))).toEqual(['on-device', 'local-fallback']);
  expect(names(providerChain('on-device', 'needs a download', true, true))).toEqual(['local-fallback']);
});

it('moves from a failed cloud call to the on-device AI (7.14)', async () => {
  const onDevice: ModelProvider = { name: 'on-device', run: async () => GOOD };
  const result = await runChain('summary', outline, [failing('cloud'), onDevice, localFallback], helpDeadline(Date.now()));
  expect(result).toEqual({ answer: GOOD, provider: 'on-device' });
});

it('moves from a failed on-device call to the Local_Fallback (7.14, 7.15)', async () => {
  const result = await runChain('summary', outline, [failing('cloud'), failing('on-device'), localFallback], helpDeadline(Date.now()));
  expect(result?.provider).toBe('local-fallback');
});

it('stops each slow provider in time, so the Local_Fallback answers within HELP_TIMEOUT_MS (7.6, 7.15)', async () => {
  vi.useFakeTimers();
  const actionAt = Date.now();
  const cloudStops: number[] = [];
  const onDeviceStops: number[] = [];
  const chain = [hanging('cloud', cloudStops), hanging('on-device', onDeviceStops), localFallback];
  let result: unknown = 'pending';
  void runChain('summary', outline, chain, helpDeadline(actionAt)).then((answer) => (result = answer));
  await vi.advanceTimersByTimeAsync(HELP_TIMEOUT_MS);
  const modelEnd = HELP_TIMEOUT_MS - FALLBACK_RESERVE_MS;
  expect(cloudStops).toEqual([actionAt + Math.min(CLOUD_TIMEOUT_MS, modelEnd - ON_DEVICE_RESERVE_MS)]);
  expect(onDeviceStops).toEqual([actionAt + modelEnd]);
  expect(result).toMatchObject({ provider: 'local-fallback' });
});
