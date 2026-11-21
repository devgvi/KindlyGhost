// Checks the on-device provider and the provider chain (design.md Key Decision 1, "Helper",
// task 7.4). `LanguageModel` and chrome.offscreen are stand-ins; sendMessage hands each
// `model-run` straight to the offscreen document's handler.
// Criteria: 6.4, 7.8, 7.11, 7.14, 7.15.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { helpDeadline, providerChain, runChain } from '../../src/helper/chain.ts';
import { noteOffscreenReady, OFFSCREEN_PATH, statusFromAvailability } from '../../src/helper/on-device.ts';
import { ANSWER_SCHEMAS } from '../../src/helper/provider.ts';
import { answerModelRun, resetBaseSession } from '../../src/offscreen/model-run.ts';
import { FALLBACK_RESERVE_MS, HELP_TIMEOUT_MS } from '../../src/shared/constants.ts';
import type { ModelRunMessage } from '../../src/shared/messages.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  title: 'Sign in',
  forms: [{ selector: '#login', fields: [outlineField('#email', 'Email', { type: 'email', required: true })], buttons: [] }],
});
const GOOD = { purpose: 'This page lets you sign in.', wants: 'It wants your email.' };

let prompt: ReturnType<typeof vi.fn>;
let destroy: ReturnType<typeof vi.fn>;
let create: ReturnType<typeof vi.fn>;
let createDocument: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetBaseSession();
  prompt = vi.fn(async () => JSON.stringify(GOOD));
  destroy = vi.fn();
  const clone = { prompt, destroy, clone: vi.fn() };
  create = vi.fn(async () => ({ clone: async () => clone, prompt, destroy }));
  vi.stubGlobal('LanguageModel', { create });
  let open = false;
  createDocument = vi.fn(async () => {
    open = true;
    noteOffscreenReady();
  });
  vi.stubGlobal('chrome', {
    runtime: { id: 'kindly-ghost', sendMessage: (message: ModelRunMessage) => answerModelRun(message) },
    offscreen: { hasDocument: async () => open, createDocument },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ready = providerChain('on-device', 'ready', true, false);

describe('the provider chain', () => {
  it('uses only the Local_Fallback when the On_Device_Status is not "ready" (7.3, 7.11)', async () => {
    for (const status of ['needs a download', 'downloading', 'cannot run'] as const) {
      const result = await runChain('summary', outline, providerChain('on-device', status, true, false), helpDeadline(Date.now()));
      expect(result?.provider).toBe('local-fallback');
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('uses a checked on-device answer, prompted from the offscreen document with the schema (6.4, 7.8)', async () => {
    const result = await runChain('summary', outline, ready, helpDeadline(Date.now()));
    expect(result).toEqual({ answer: GOOD, provider: 'on-device' });
    expect(createDocument).toHaveBeenCalledWith(expect.objectContaining({ url: OFFSCREEN_PATH }));
    expect(prompt).toHaveBeenCalledWith(expect.stringContaining('"domain":"example.org"'), expect.objectContaining({ responseConstraint: ANSWER_SCHEMAS.summary }));
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('moves to the Local_Fallback when the model fails (7.14, 7.15)', async () => {
    prompt.mockRejectedValueOnce(new DOMException('no', 'NotSupportedError'));
    expect((await runChain('summary', outline, ready, helpDeadline(Date.now())))?.provider).toBe('local-fallback');
    vi.stubGlobal('LanguageModel', undefined);
    expect((await runChain('summary', outline, ready, helpDeadline(Date.now())))?.provider).toBe('local-fallback');
  });

  it('moves to the Local_Fallback when the answer fails its checks', async () => {
    // Too many sentences. An answer that is only too hard gets a rewrite instead (task 22.6).
    prompt.mockResolvedValueOnce(JSON.stringify({ purpose: 'This page is for signing in. It is easy. Come in.', wants: 'It wants your email.' }));
    expect((await runChain('summary', outline, ready, helpDeadline(Date.now())))?.provider).toBe('local-fallback');
    prompt.mockResolvedValueOnce('not json');
    expect((await runChain('summary', outline, ready, helpDeadline(Date.now())))?.provider).toBe('local-fallback');
  });

  it('stops a slow model call at HELP_TIMEOUT_MS minus FALLBACK_RESERVE_MS, then answers from the Local_Fallback', async () => {
    vi.useFakeTimers();
    prompt.mockImplementation(() => new Promise(() => undefined));
    const actionAt = Date.now();
    let result: unknown = 'pending';
    void runChain('summary', outline, ready, helpDeadline(actionAt)).then((answer) => (result = answer));
    await vi.advanceTimersByTimeAsync(HELP_TIMEOUT_MS - FALLBACK_RESERVE_MS - 1);
    expect(result).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toMatchObject({ provider: 'local-fallback' });
    expect(Date.now() - actionAt).toBeLessThan(HELP_TIMEOUT_MS);
  });
});

describe('On_Device_Status', () => {
  it('maps each availability() result (Key Decision 1)', () => {
    expect(statusFromAvailability('available')).toBe('ready');
    expect(statusFromAvailability('downloadable')).toBe('needs a download');
    expect(statusFromAvailability('downloading')).toBe('downloading');
    expect(statusFromAvailability('unavailable')).toBe('cannot run');
    expect(statusFromAvailability(undefined)).toBe('cannot run');
  });
});
