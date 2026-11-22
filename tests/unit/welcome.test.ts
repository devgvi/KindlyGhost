// @vitest-environment jsdom
// Checks the first-run welcome (src/panel/welcome.ts, task 27.3) with the chrome fake. No request
// goes to Gemini: the key is only saved. Criteria: 13.1, 13.5, 14.2, 7.1.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPanel } from '../../src/panel/panel.ts';
import {
  CLOUD_CONFIRM_LABEL,
  FIELD_MESSAGES,
  KEY_LINK_TEXT,
  SAVE_KEY_LABEL,
  WELCOME_AGAIN_LABEL,
  WELCOME_BACK_LABEL,
  WELCOME_DONE_LABEL,
  WELCOME_FINAL_TEXT,
  WELCOME_HEAR_LABEL,
  WELCOME_HELPER_LABELS,
  WELCOME_NEXT_LABEL,
  WELCOME_NO_VOICE,
  WELCOME_ON_DEVICE_HINT,
  WELCOME_SAMPLE_SPEECH,
  WELCOME_SKIP_LABEL,
  WELCOME_STEP_TITLES,
} from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { Settings } from '../../src/shared/types.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const KEY = `AIza${'k'.repeat(35)}`;
let fake: ChromeFake;

beforeEach(() => {
  // jsdom has <dialog> but not showModal() or close(), so these play what Chrome does.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

async function open(settings: Partial<Settings> = {}, address = '/?welcome=1'): Promise<void> {
  window.history.replaceState({}, '', address);
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings } });
  await startPanel(document);
}
const stored = async (): Promise<Settings> => (await fake.storage.local.get('settings')).settings as Settings;
const welcome = (): HTMLElement | null => document.getElementById('welcome');
const inWelcome = (): HTMLElement => {
  const found = welcome();
  if (found === null) throw new Error('No welcome');
  return found;
};
const button = (text: string): HTMLButtonElement => {
  const found = [...inWelcome().querySelectorAll('button')].find((node) => node.textContent === text);
  if (!found) throw new Error(`No button labelled ${text}`);
  return found;
};
const box = (key: string): HTMLInputElement => document.getElementById(`welcome-setting-${key}`) as HTMLInputElement;
const heading = (): HTMLElement => inWelcome().querySelector('h3') as HTMLElement;
const next = (): void => button(WELCOME_NEXT_LABEL).click();
function enter(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
function goTo(step: number): void {
  for (let at = 1; at < step; at += 1) next();
}

it('shows the welcome only for ?welcome=1 while it is not done, and the link brings it back', async () => {
  await open({}, '/');
  expect(welcome()).toBeNull();
  const link = [...document.querySelectorAll('a')].find((node) => node.textContent === WELCOME_AGAIN_LABEL);
  expect(link).toBeDefined();
  link?.click();
  expect(welcome()).not.toBeNull();
  expect(document.activeElement).toBe(heading());

  document.body.innerHTML = '<main></main>';
  await open({ welcomeDone: true });
  expect(welcome()).toBeNull();
});

it('goes one step at a time with Next and Back, names each step, moves focus, and always shows Skip', async () => {
  await open();
  expect(inWelcome().textContent).toContain('Step 1 of 5');
  expect(heading().textContent).toBe(WELCOME_STEP_TITLES[0]);
  expect(inWelcome().textContent).toMatch(/Hello, I am your Ghost\./);
  expect(button(WELCOME_BACK_LABEL).hidden).toBe(true);
  for (let step = 2; step <= 5; step += 1) {
    next();
    expect(inWelcome().textContent).toContain(`Step ${step} of 5`);
    expect(heading().textContent).toBe(WELCOME_STEP_TITLES[step - 1]);
    expect(document.activeElement).toBe(heading());
    expect(inWelcome().querySelector('[role="status"]')?.textContent).toBe(`Step ${step} of 5. ${WELCOME_STEP_TITLES[step - 1]}`);
    expect(button(WELCOME_SKIP_LABEL).hidden).toBe(false);
  }
  button(WELCOME_BACK_LABEL).click();
  expect(inWelcome().textContent).toContain('Step 4 of 5');
  goTo(5);
  next();
  expect(inWelcome().textContent).toContain(WELCOME_FINAL_TEXT);
  expect(button(WELCOME_NEXT_LABEL).hidden).toBe(true);
  expect(button(WELCOME_SKIP_LABEL).hidden).toBe(false);
});

it('saves the text size with a live sample, and shows a rejection beside the box (step 2)', async () => {
  await open();
  goTo(2);
  const input = box('textSize');
  const sample = [...inWelcome().querySelectorAll('p')].find((node) => node.style.fontSize !== '');
  enter(input, '150');
  await vi.waitFor(async () => expect((await stored()).textSize).toBe(150));
  expect(sample?.style.fontSize).toBe('30px');
  enter(input, '500');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(FIELD_MESSAGES.textSize);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await stored()).textSize).toBe(150);
  next();
  button(WELCOME_BACK_LABEL).click();
  expect(box('textSize').value).toBe('150');   // Back shows the saved choice again
});

it('saves the voice setting, and says the sample with the local voice (step 3)', async () => {
  const speak = vi.fn();
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ localService: true, lang: 'en-US', name: 'Local' }],
    speak,
    cancel: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class { lang = ''; voice = null; constructor(readonly text: string) {} addEventListener(): void {} });
  await open();
  goTo(3);
  const voice = box('voiceOutput');
  voice.checked = true;
  voice.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(async () => expect((await stored()).voiceOutput).toBe(true));
  button(WELCOME_HEAR_LABEL).click();
  expect(speak).toHaveBeenCalledTimes(1);
  expect(speak.mock.calls[0]?.[0].text).toBe(WELCOME_SAMPLE_SPEECH);
});

it('says plainly that there is no voice when the computer has none (step 3)', async () => {
  vi.stubGlobal('speechSynthesis', { getVoices: () => [{ localService: false, lang: 'en-US' }], speak: vi.fn(), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
  await open();
  goTo(3);
  button(WELCOME_HEAR_LABEL).click();
  expect(inWelcome().textContent).toContain(WELCOME_NO_VOICE);
});

it('saves each contact detail and shows a rejection beside its box (step 4)', async () => {
  await open();
  goTo(4);
  enter(box('name'), ' Sam ');
  enter(box('email'), 'sam@example.com');
  enter(box('phone'), '+44 20 7946 0958');
  await vi.waitFor(async () => expect((await stored()).caregiver).toEqual({ name: 'Sam', email: 'sam@example.com', phone: '+44 20 7946 0958' }));
  enter(box('email'), 'not an email');
  expect(box('email').getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(box('email').getAttribute('aria-describedby') ?? '')?.textContent).toBe(FIELD_MESSAGES.email);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await stored()).caregiver.email).toBe('sam@example.com');
});

it('saves the helper choice, asks before Gemini, and rejects a bad key (step 5)', async () => {
  await open({ modelLocation: 'cloud', cloudApiKey: KEY });
  goTo(5);
  expect(inWelcome().textContent).toContain(WELCOME_HELPER_LABELS.cloud);
  expect(inWelcome().textContent).toContain(WELCOME_HELPER_LABELS['on-device']);
  expect(WELCOME_HELPER_LABELS['on-device']).toBe('AI on this computer');
  expect(inWelcome().textContent).toContain(WELCOME_ON_DEVICE_HINT);
  expect([...inWelcome().querySelectorAll('a')].some((node) => node.textContent === KEY_LINK_TEXT)).toBe(true);
  const rules = document.getElementById('welcome-setting-modelLocation-on-device') as HTMLInputElement;
  rules.checked = true;
  rules.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(async () => expect((await stored()).modelLocation).toBe('on-device'));

  // Gemini waits for the dialog, and a short key is rejected with the page's own message.
  const gemini = document.getElementById('welcome-setting-modelLocation-cloud') as HTMLInputElement;
  gemini.checked = true;
  gemini.dispatchEvent(new Event('change', { bubbles: true }));
  expect(inWelcome().querySelector('dialog')?.hasAttribute('open')).toBe(true);
  expect((await stored()).modelLocation).toBe('on-device');
  const keyBox = document.getElementById('welcome-setting-cloudApiKey') as HTMLInputElement;
  keyBox.value = 'short';
  button(CLOUD_CONFIRM_LABEL).click();
  expect(keyBox.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(keyBox.getAttribute('aria-describedby') ?? '')?.textContent).toBe(FIELD_MESSAGES.cloudApiKey);
  keyBox.value = KEY;
  button(SAVE_KEY_LABEL).click();
  await vi.waitFor(async () => expect(await stored()).toMatchObject({ modelLocation: 'cloud', cloudApiKey: KEY }));
});

it('sets welcomeDone and removes the panel on Skip, and on Done after the last panel', async () => {
  await open();
  button(WELCOME_SKIP_LABEL).click();
  await vi.waitFor(() => expect(welcome()).toBeNull());
  expect((await stored()).welcomeDone).toBe(true);
  expect(document.activeElement?.tagName).toBe('H1');

  document.body.innerHTML = '<main></main>';
  await open({ welcomeDone: false });
  goTo(5);
  next();
  button(WELCOME_DONE_LABEL).click();
  await vi.waitFor(() => expect(welcome()).toBeNull());
  expect((await stored()).welcomeDone).toBe(true);

  // Opened again with the same address, it stays away. Only the link brings it back.
  document.body.innerHTML = '<main></main>';
  await startPanel(document);
  expect(welcome()).toBeNull();
});
