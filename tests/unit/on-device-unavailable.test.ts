// @vitest-environment jsdom
// Checks what the settings page says when Chrome answers "unavailable" (task 24.5; docs/on-device-ai.md):
// both availability() results, the options that work, the steps with no hardware cause, the copy
// buttons, and a throwing availability(). `LanguageModel` and the chrome object are stand-ins, so no
// model runs and nothing calls the real Gemini API. Criteria: 7.1, 7.8, 7.13.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LANGUAGE_OPTIONS, chooseReading } from '../../src/helper/prompt-api.ts';
import { answerModelRun, resetBaseSession } from '../../src/offscreen/model-run.ts';
import { FLAG_ADDRESSES } from '../../src/panel/diagnosis.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { CHECK_AGAIN_LABEL, COPIED_MESSAGE, DIAGNOSIS_STEPS, STATED_NEEDS, UNAVAILABLE_STEPS } from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const CHROME_141 = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const answering = (withOptions: string, without: string) =>
  vi.fn(async (options?: unknown) => (options === undefined ? without : withOptions));

let fake: ChromeFake;
beforeEach(() => {
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(CHROME_141);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = async (): Promise<void> => {
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  await startPanel(document);
  await vi.waitFor(() => expect(document.getElementById('on-device-diagnosis-step')?.textContent).not.toBe(''));
};
const details = (): string => document.querySelector('#on-device-diagnosis details')?.textContent ?? '';
const button = (name: string): HTMLButtonElement =>
  [...document.querySelectorAll<HTMLButtonElement>('#on-device-diagnosis button')].find((node) => node.textContent === name) as HTMLButtonElement;

it('shows both availability() results under Details', async () => {
  const availability = answering('unavailable', 'downloadable');
  vi.stubGlobal('LanguageModel', { availability, create: vi.fn() });
  await open();
  expect(availability).toHaveBeenCalledWith(LANGUAGE_OPTIONS);
  expect(availability).toHaveBeenCalledWith();
  expect(details()).toContain('availability() with English options: unavailable');
  expect(details()).toContain('availability() with no options: downloadable');
  expect((await fake.storage.session.get('onDeviceStatus')).onDeviceStatus).toBe('needs a download');
});

it('uses the options that work for create() and prompt() in the offscreen provider', async () => {
  expect(chooseReading({ withOptions: { value: 'unavailable' }, withoutOptions: { value: 'available' } })).toEqual({ availability: 'available', options: 'none' });
  const prompt = vi.fn<(input: string, options?: unknown) => Promise<string>>(async () => '{"purpose":"x"}');
  const session = { clone: async () => ({ prompt, destroy: vi.fn() }), destroy: vi.fn(), prompt };
  const create = vi.fn<(options: unknown) => Promise<typeof session>>(async () => session);
  vi.stubGlobal('LanguageModel', { availability: answering('unavailable', 'available'), create });
  resetBaseSession();
  const reply = await answerModelRun({ type: 'model-run', prompt: 'p', schema: {}, timeoutMs: 1_000 });
  expect(reply.ok).toBe(true);
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty('expectedInputs');
  expect(prompt.mock.calls[0]?.[1]).not.toHaveProperty('expectedInputs');
  vi.stubGlobal('LanguageModel', { availability: answering('available', 'unavailable'), create });
  resetBaseSession();
  await answerModelRun({ type: 'model-run', prompt: 'p', schema: {}, timeoutMs: 1_000 });
  expect(create.mock.calls[1]?.[0]).toMatchObject(LANGUAGE_OPTIONS);
  expect(prompt.mock.calls[1]?.[1]).toMatchObject(LANGUAGE_OPTIONS);
});

it('gives the numbered steps for unavailable, and shows the hardware list apart from the cause', async () => {
  vi.stubGlobal('LanguageModel', { availability: answering('unavailable', 'unavailable'), create: vi.fn() });
  await open();
  expect(document.getElementById('on-device-diagnosis-step')?.textContent).toBe(DIAGNOSIS_STEPS.unavailable);
  expect(DIAGNOSIS_STEPS.unavailable).toContain('That may not be true for your computer');
  const steps = [...document.querySelectorAll('#on-device-unavailable-steps li')].map((node) => node.firstChild?.textContent);
  expect(steps).toEqual([...UNAVAILABLE_STEPS]);
  expect(steps[0]).toContain('"Enabled BypassPerfRequirement"');
  expect(steps[3]).toContain('"Optimization Guide On Device Model"');
  const needs = document.getElementById('on-device-stated-needs') as HTMLElement;
  expect(needs.textContent).toContain(STATED_NEEDS);
  expect(needs.hidden).toBe(false);
  // The hardware list is never the cause: the step line and the steps say nothing about gigabytes.
  expect(DIAGNOSIS_STEPS.unavailable + steps.join(' ')).not.toMatch(/gigabyte|graphics|processor/i);
  expect(button(CHECK_AGAIN_LABEL)).toBeDefined();
});

it('copies each flag address with its button and says "Copied it."', async () => {
  vi.stubGlobal('LanguageModel', { availability: answering('unavailable', 'unavailable'), create: vi.fn() });
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await open();
  const copies = [...document.querySelectorAll<HTMLButtonElement>('#on-device-unavailable-steps button')];
  expect(copies).toHaveLength(2);
  copies[1]?.click();
  await vi.waitFor(() => expect(document.getElementById('on-device-copy-status')?.textContent).toBe(COPIED_MESSAGE));
  expect(writeText).toHaveBeenCalledWith(FLAG_ADDRESSES[1]);
  copies[0]?.click();
  await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith(FLAG_ADDRESSES[0]));
});

it('shows the error from a throwing availability() and checks again on request', async () => {
  const availability = vi.fn(async (options?: unknown) => {
    if (options === undefined) return 'unavailable';
    throw new DOMException('no', 'NotAllowedError');
  });
  vi.stubGlobal('LanguageModel', { availability, create: vi.fn() });
  await open();
  expect(details()).toContain('availability() with English options: the error was NotAllowedError');
  expect(details()).toContain('availability() with no options: unavailable');
  const before = availability.mock.calls.length;
  button(CHECK_AGAIN_LABEL).click();
  await vi.waitFor(() => expect(availability.mock.calls.length).toBe(before + 2));
});
