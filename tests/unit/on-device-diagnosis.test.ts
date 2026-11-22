// @vitest-environment jsdom
// Checks the AI on this computer diagnosis (task 24.3; docs/on-device-ai.md): each next step, the
// settings page that shows it, the status check, the fallback between the offscreen document and
// the service worker, and the "Try just the AI on this computer" button. `LanguageModel` and the
// chrome object are stand-ins, so no model runs. Criteria: 7.1, 7.8, 7.9, 7.10, 7.13.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentOnDeviceStatus, onDeviceProvider } from '../../src/helper/on-device.ts';
import { MODEL_MISSING, chromeMajor, type AvailabilityReading } from '../../src/helper/prompt-api.ts';
import { resetBaseSession } from '../../src/offscreen/model-run.ts';
import { FLAG_ADDRESSES, diagnose, readFacts } from '../../src/panel/diagnosis.ts';
import { diagnosisStep } from '../../src/panel/ai.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { DIAGNOSIS_STEPS, TEST_ERRORS, TEST_NOT_THERE, TEST_ONLY_LABELS } from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { TestHelperReply } from '../../src/shared/messages.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const CHROME_120 = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CHROME_141 = CHROME_120.replace('120', '141');
const modelThat = (availability: () => Promise<string>): object => ({ LanguageModel: { availability } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('each diagnosis shows one next step', () => {
  const cases: [string, object, string, keyof typeof DIAGNOSIS_STEPS][] = [
    ['old Chrome', modelThat(async () => 'available'), CHROME_120, 'old-chrome'],
    ['no LanguageModel', {}, CHROME_141, 'missing'],
    ['unavailable', modelThat(async () => 'unavailable'), CHROME_141, 'unavailable'],
    ['downloadable', modelThat(async () => 'downloadable'), CHROME_141, 'downloadable'],
    ['downloading', modelThat(async () => 'downloading'), CHROME_141, 'downloading'],
    ['available', modelThat(async () => 'available'), CHROME_141, 'available'],
    ['a throwing availability()', modelThat(async () => Promise.reject(new Error('boom'))), CHROME_141, 'error'],
  ];
  it.each(cases)('%s', async (_name, scope, userAgent, kind) => {
    const facts = await readFacts(scope, { userAgent });
    expect(diagnose(facts)).toBe(kind);
    expect(diagnosisStep(kind, facts)).toBe(DIAGNOSIS_STEPS[kind].replace('<version>', kind === 'old-chrome' ? '120' : ''));
  });

  it('reads the Chrome version from userAgentData first, then from the user agent', () => {
    expect(chromeMajor({ userAgent: CHROME_120, userAgentData: { brands: [{ brand: 'Not A Brand', version: '8' }, { brand: 'Google Chrome', version: '141' }] } })).toBe(141);
    expect(chromeMajor({ userAgent: CHROME_120 })).toBe(120);
    expect(chromeMajor({ userAgent: 'Mozilla/5.0 Firefox/130.0' })).toBeUndefined();
  });
});

describe('the settings page', () => {
  let fake: ChromeFake;
  beforeEach(() => {
    fake = installChromeFake();
    document.body.innerHTML = '<main></main>';
  });
  const open = async (): Promise<void> => {
    await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
    await startPanel(document);
    await vi.waitFor(() => expect(document.getElementById('on-device-diagnosis-step')?.textContent).not.toBe(''));
  };
  const step = (): string => document.getElementById('on-device-diagnosis-step')?.textContent ?? '';

  it('says to update an old Chrome, and saves "cannot run" for the helper', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_120);
    vi.stubGlobal('LanguageModel', { availability: vi.fn(async () => 'available'), create: vi.fn() });
    await open();
    expect(step()).toContain('version 120');
    expect(step()).toContain('138');
    expect((await fake.storage.session.get('onDeviceStatus')).onDeviceStatus).toBe('cannot run');
  });

  it('lists the first flag address as text to copy when LanguageModel is missing, with raw facts in Details', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_141);
    vi.stubGlobal('LanguageModel', undefined);
    await open();
    expect(step()).toBe(DIAGNOSIS_STEPS.missing);
    const shown = [...document.querySelectorAll('#on-device-diagnosis code')].filter((node) => !node.closest('#on-device-policy')).map((node) => node.textContent);
    expect(shown).toEqual([FLAG_ADDRESSES[0]]);
    const details = document.querySelector('#on-device-details') as HTMLDetailsElement;
    expect(details.textContent).toContain('Chrome version: 141');
    expect(details.textContent).toContain('LanguageModel: not found');
  });

  it('asks availability() with the English options and saves "ready" when the AI is available', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_141);
    const availability = vi.fn(async () => 'available');
    vi.stubGlobal('LanguageModel', { availability, create: vi.fn() });
    await open();
    expect(availability).toHaveBeenCalledWith({ expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] });
    expect(step()).toBe(DIAGNOSIS_STEPS.available);
    expect((await fake.storage.session.get('onDeviceStatus')).onDeviceStatus).toBe('ready');
  });

  describe('"Try just the AI on this computer"', () => {
    const tryButton = (): HTMLButtonElement =>
      [...document.querySelectorAll('button')].find((node) => node.textContent === TEST_ONLY_LABELS['on-device']) as HTMLButtonElement;
    const result = (): string[] => [...document.querySelectorAll('#test-helper-result p')].map((node) => node.textContent ?? '');
    const answerWith = (reply: TestHelperReply): void => {
      fake.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if ((message as { type?: string }).type !== 'test-helper') return false;
        sendResponse(reply);
        return true;
      });
    };

    const sessionSaying = (text: string): object => ({ prompt: vi.fn(async () => text), destroy: vi.fn() });

    it('runs a prompt on this page and shows the answer and the time when the AI answers (task 24.5)', async () => {
      vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: vi.fn(async () => sessionSaying('Hello there.')) });
      answerWith({ ok: true, summary: 'This page lets you sign up.', answeredBy: 'on-device', ms: 2_500 });
      await open();
      tryButton().click();
      await vi.waitFor(() => expect(result()).toHaveLength(2));
      expect(result()[0]).toBe('The AI said: Hello there.');
      expect(result()[1]).toMatch(/^It took \d+\.\d seconds\.$/);
    });

    it('shows a calm failure and the next step when the AI is not ready', async () => {
      vi.stubGlobal('LanguageModel', { availability: async () => 'downloadable', create: vi.fn() });
      answerWith({ ok: false, error: 'on-device-not-ready', ms: 4 });
      await open();
      tryButton().click();
      await vi.waitFor(() => expect(result()).toEqual([TEST_ERRORS['on-device-not-ready'], DIAGNOSIS_STEPS.downloadable]));
    });

    it('says the other page could not use the AI when this page says it is ready', async () => {
      vi.stubGlobal('LanguageModel', { availability: async () => 'available', create: vi.fn(async () => sessionSaying('Hello there.')) });
      answerWith({ ok: false, error: 'on-device-not-ready', ms: 4 });
      await open();
      tryButton().click();
      await vi.waitFor(() => expect(result()).toHaveLength(4));
      expect([result()[0], result()[2], result()[3]]).toEqual(['The AI said: Hello there.', TEST_ERRORS['on-device-not-ready'], TEST_NOT_THERE]);
    });
  });
});

describe('the context that runs the model', () => {
  const outline = { url: 'https://example.org/', domain: 'example.org', title: 'Sign in', forms: [], buttons: [], dialogs: [] } as never;
  let sendMessage: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetBaseSession();
    sendMessage = vi.fn();
    vi.stubGlobal('chrome', { runtime: { id: 'kindly-ghost', sendMessage }, offscreen: { hasDocument: async () => true } });
  });

  it('uses the service worker when the offscreen document has no LanguageModel', async () => {
    const answer = { purpose: 'This page lets you sign in.', wants: 'It wants your email.' };
    const prompt = vi.fn(async () => JSON.stringify(answer));
    const session = { clone: async () => ({ prompt, destroy: vi.fn() }), destroy: vi.fn() };
    vi.stubGlobal('LanguageModel', { create: vi.fn(async () => session) });
    sendMessage.mockResolvedValue({ ok: false, error: MODEL_MISSING });
    const signal = new AbortController().signal;
    expect(await onDeviceProvider.run('summary', outline, signal)).toEqual(answer);
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('reads the status from the offscreen document first, then from the worker, and gives up when nobody answers', async () => {
    const says = (availability: AvailabilityReading): void => {
      sendMessage.mockResolvedValue({ availability });
    };
    says('available');
    expect(await currentOnDeviceStatus()).toBe('ready');
    says('missing');
    vi.stubGlobal('LanguageModel', { availability: async () => 'downloadable' });
    expect(await currentOnDeviceStatus()).toBe('needs a download');
    vi.stubGlobal('LanguageModel', undefined);
    expect(await currentOnDeviceStatus()).toBe('cannot run');
    sendMessage.mockRejectedValue(new Error('no document'));
    await expect(currentOnDeviceStatus()).rejects.toThrow();
  });
});
