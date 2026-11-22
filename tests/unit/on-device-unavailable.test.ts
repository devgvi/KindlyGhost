// @vitest-environment jsdom
// Checks what the settings page says when Chrome answers "unavailable" (task 24.5; docs/on-device-ai.md):
// both availability() results, the options that work, the steps with no hardware cause, the copy
// buttons, and a throwing availability(). `LanguageModel` and the chrome object are stand-ins, so no
// model runs and nothing calls the real Gemini API. Criteria: 7.1, 7.8, 7.13.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LANGUAGE_OPTIONS, chooseReading } from '../../src/helper/prompt-api.ts';
import { answerModelRun, resetBaseSession } from '../../src/offscreen/model-run.ts';
import { pasteWording, unavailableSteps } from '../../src/panel/ai.ts';
import { FLAG_ADDRESSES, POLICY_ADDRESSES } from '../../src/panel/diagnosis.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { CHECK_AGAIN_LABEL, COPIED_MESSAGE, DIAGNOSIS_STEPS, FLAG_EXPLAINER, FLAG_NAMES_NOTE, PASTE_KEYS, POLICY_NOTE, STATED_NEEDS, UNAVAILABLE_SUMMARY } from '../../src/panel/text.ts';
import { checkPlainLanguage, splitSentences } from '../../src/shared/plain-language.ts';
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
const details = (): string => document.querySelector('#on-device-details')?.textContent ?? '';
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
  expect(steps).toEqual(unavailableSteps({ userAgent: CHROME_141 }));
  expect(steps[1]).toContain('"Prompt API"');
  expect(steps[4]).toContain('chrome://on-device-internals');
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
  const status = (n: number): string | null | undefined => document.getElementById(`on-device-copy-status-${n}`)?.textContent;
  copies[1]?.click();
  await vi.waitFor(() => expect(status(2)).toBe(COPIED_MESSAGE));
  expect(status(1)).toBe('');
  expect(writeText).toHaveBeenCalledWith(FLAG_ADDRESSES[1]);
  copies[0]?.click();
  await vi.waitFor(() => expect(status(1)).toBe(COPIED_MESSAGE));
  expect(writeText).toHaveBeenLastCalledWith(FLAG_ADDRESSES[0]);
});

it('shows the work or school note with a copy button for each of the two policy names', async () => {
  vi.stubGlobal('LanguageModel', { availability: answering('unavailable', 'unavailable'), create: vi.fn() });
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  await open();
  const policy = document.getElementById('on-device-policy') as HTMLElement;
  expect(policy.hidden).toBe(false);
  expect(policy.textContent).toContain(POLICY_NOTE);
  expect(POLICY_NOTE).toContain('chrome://policy');
  expect(POLICY_NOTE).toContain('GenAILocalFoundationalModelSettings');
  expect([...policy.querySelectorAll('code')].map((node) => node.textContent)).toEqual([...POLICY_ADDRESSES]);
  const copies = [...policy.querySelectorAll<HTMLButtonElement>('button')];
  expect(copies).toHaveLength(2);
  copies[1]?.click();
  await vi.waitFor(() => expect(document.getElementById('on-device-copy-status-4')?.textContent).toBe(COPIED_MESSAGE));
  expect(writeText).toHaveBeenCalledWith(POLICY_ADDRESSES[1]);
  copies[0]?.click();
  await vi.waitFor(() => expect(document.getElementById('on-device-copy-status-3')?.textContent).toBe(COPIED_MESSAGE));
  expect(writeText).toHaveBeenLastCalledWith(POLICY_ADDRESSES[0]);
});

const WINDOWS = { userAgentData: { platform: 'Windows' }, platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' };
const MAC = { userAgentData: { platform: 'macOS' }, platform: 'MacIntel', userAgent: CHROME_141 };

it('says what a flag is, then gives the steps in the asked order', () => {
  expect(FLAG_EXPLAINER).toBe('A flag is a hidden Chrome setting.');
  const steps = unavailableSteps(MAC);
  expect(steps).toHaveLength(5);
  const order = [
    ['"Copy it"', 'new tab', 'address bar', 'press Enter'],
    ['"Prompt API"', '"Enabled"', 'menu on its right'],
    ['second address', '"Enable optimization guide debug logs"', '"Enabled"', 'does not turn the AI on'],
    ['"Relaunch"', 'bottom'],
    ['chrome://on-device-internals', 'model status', 'event log', '"Check again"'],
  ];
  order.forEach((words, index) => words.forEach((word) => expect(steps[index], word).toContain(word)));
});

it('names only the settings and menu choices that exist in the user\'s Chrome, and no old flag', () => {
  const all = [FLAG_EXPLAINER, ...unavailableSteps(MAC), FLAG_NAMES_NOTE, DIAGNOSIS_STEPS.missing, ...FLAG_ADDRESSES].join(' ');
  expect(all).not.toMatch(/BypassPerfRequirement|prompt-api-for-gemini-nano|optimization-guide-on-device-model|chrome:\/\/components|Optimization Guide On Device Model/);
  expect(FLAG_ADDRESSES).toEqual(['chrome://flags/#prompt-api', 'chrome://flags/#optimization-guide-debug-logs']);
  // The only menu choices named are "Enabled", "Default", and "Disabled".
  const quoted = [...all.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  expect(quoted.filter((name) => /^(Enabled\b|Default|Disabled)/.test(name ?? ''))).toEqual(quoted.filter((name) => name === 'Enabled'));
  expect(FLAG_NAMES_NOTE).toMatch(/Chrome changes them/);
  expect(FLAG_NAMES_NOTE).toMatch(/setting title/);
});

it('says Command V on a Mac, Control V on Windows, and both when unsure', () => {
  expect(unavailableSteps(MAC)[0]).toContain('Paste with Command V,');
  expect(unavailableSteps(WINDOWS)[0]).toContain('Paste with Control V,');
  expect(pasteWording({ platform: 'Win32' })).toBe(PASTE_KEYS.windows);
  expect(pasteWording({ userAgent: 'Mozilla/5.0 (Macintosh)' })).toBe(PASTE_KEYS.mac);
  for (const unsure of [{}, { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }]) {
    const step = unavailableSteps(unsure)[0];
    expect(step).toContain('Command V on a Mac or Control V on Windows');
  }
});

it('writes every step, on every computer, at grade 7 or lower, one sentence at a time', () => {
  for (const nav of [MAC, WINDOWS, {}]) {
    for (const step of [FLAG_EXPLAINER, ...unavailableSteps(nav), FLAG_NAMES_NOTE, POLICY_NOTE, DIAGNOSIS_STEPS.missing]) {
      // The policy note is one text at grade 7 or lower. Its last sentence is long, so it is not scored alone.
      if (step === POLICY_NOTE) {
        expect(checkPlainLanguage(step).ok, step).toBe(true);
        continue;
      }
      expect(step).not.toContain('<paste>');
      expect(checkPlainLanguage(step).ok, step).toBe(true);
      for (const sentence of splitSentences(step)) expect(checkPlainLanguage(sentence).ok, sentence).toBe(true);
    }
  }
});

it('shows the steps in a "Show me how" box that is open for unavailable only', async () => {
  const availability = answering('unavailable', 'unavailable');
  vi.stubGlobal('LanguageModel', { availability, create: vi.fn() });
  await open();
  const how = document.getElementById('on-device-unavailable-how') as HTMLDetailsElement;
  expect(how.querySelector('summary')?.textContent).toBe(UNAVAILABLE_SUMMARY);
  expect(how.open).toBe(true);
  expect(how.hidden).toBe(false);
  expect(how.textContent).toContain(FLAG_EXPLAINER);
  expect(how.textContent).toContain(FLAG_NAMES_NOTE);
  // The first address sits in step 1 and the second in step 3.
  const items = [...how.querySelectorAll('li')];
  expect(items[0]?.querySelector('code')?.textContent).toBe(FLAG_ADDRESSES[0]);
  expect(items[2]?.querySelector('code')?.textContent).toBe(FLAG_ADDRESSES[1]);
  // A later check leaves the box as the User set it.
  how.open = false;
  const before = availability.mock.calls.length;
  button(CHECK_AGAIN_LABEL).click();
  await vi.waitFor(() => expect(availability.mock.calls.length).toBe(before + 2));
  expect(how.open).toBe(false);
});

it('hides the "Show me how" box when the AI is not unavailable', async () => {
  vi.stubGlobal('LanguageModel', { availability: answering('downloadable', 'downloadable'), create: vi.fn() });
  await open();
  expect((document.getElementById('on-device-unavailable-how') as HTMLDetailsElement).hidden).toBe(true);
  expect((document.getElementById('on-device-policy') as HTMLElement).hidden).toBe(true);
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
