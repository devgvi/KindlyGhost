// @vitest-environment jsdom
// Checks the Caregiver_Panel's AI helper section (src/panel/ai.ts) with the chrome fake and a
// stand-in `LanguageModel`. Criteria: 7.1, 7.4, 7.7 to 7.10, 7.13, 7.16.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Availability } from '../../src/helper/on-device.ts';
import { startPanel } from '../../src/panel/panel.ts';
import {
  CLOUD_CANCEL_LABEL,
  CLOUD_CONFIRM_LABEL,
  DOWNLOAD_FAILED,
  DOWNLOAD_LABEL,
  KEY_STATUS,
  MODEL_LABELS,
  NEED_KEY_MESSAGE,
  ON_DEVICE_STATUS_TEXT,
  SAVE_KEY_LABEL,
} from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { Settings } from '../../src/shared/types.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const KEY = `AIza${'k'.repeat(35)}`;
let fake: ChromeFake;

// jsdom has <dialog> but not showModal() or close(), so these play what Chrome does.
beforeEach(() => {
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
});

async function open(settings: Partial<Settings> = {}, availability?: Availability): Promise<void> {
  if (availability !== undefined) {
    vi.stubGlobal('LanguageModel', { availability: vi.fn(async () => availability), create: vi.fn() });
  }
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings } });
  await startPanel(document);
}

const stored = async (): Promise<Settings> => (await fake.storage.local.get('settings')).settings as Settings;
const button = (text: string): HTMLButtonElement => {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent === text);
  if (!found) throw new Error(`No button labelled ${text}`);
  return found;
};
const radio = (location: keyof typeof MODEL_LABELS): HTMLInputElement =>
  document.getElementById(`setting-modelLocation-${location}`) as HTMLInputElement;
const keyBox = (): HTMLInputElement => document.getElementById('setting-cloudApiKey') as HTMLInputElement;
const dialog = (): HTMLDialogElement => document.querySelector('dialog') as HTMLDialogElement;
const deviceStatus = (): string => document.getElementById('on-device-status')?.textContent ?? '';

it('saves the key, then shows only that a key is saved, never the key (7.7)', async () => {
  await open();
  expect(document.body.textContent).toContain(KEY_STATUS.none);
  keyBox().value = `  ${KEY} `;
  button(SAVE_KEY_LABEL).click();
  await vi.waitFor(async () => expect((await stored()).cloudApiKey).toBe(KEY));
  expect(keyBox().value).toBe('');
  expect(document.body.textContent).toContain(KEY_STATUS.saved);
  // A new panel shows the same, with an empty box.
  document.body.innerHTML = '<main></main>';
  await startPanel(document);
  expect(keyBox().value).toBe('');
  expect(document.body.textContent).toContain(KEY_STATUS.saved);
  expect(document.documentElement.outerHTML).not.toContain(KEY);
});

it('turns Gemini on after Confirm with a saved key, and focus returns to the radio button (7.4)', async () => {
  await open({ cloudApiKey: KEY });
  radio('cloud').click();
  expect(dialog().hasAttribute('open')).toBe(true);
  expect(radio('on-device').checked).toBe(true);
  button(CLOUD_CONFIRM_LABEL).click();
  await vi.waitFor(async () => expect((await stored()).modelLocation).toBe('cloud'));
  expect(radio('cloud').checked).toBe(true);
  expect(document.activeElement).toBe(radio('cloud'));
});

it.each([
  ['Cancel', (): void => button(CLOUD_CANCEL_LABEL).click()],
  ['Esc', (): void => {
    const event = new Event('cancel', { cancelable: true });
    if (dialog().dispatchEvent(event)) dialog().close();
  }],
])('keeps the AI on this computer after %s (7.16)', async (_name, leave) => {
  await open({ cloudApiKey: KEY });
  radio('cloud').click();
  leave();
  expect(dialog().hasAttribute('open')).toBe(false);
  expect(radio('on-device').checked).toBe(true);
  expect(document.activeElement).toBe(radio('on-device'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await stored()).modelLocation).toBe('on-device');
});

it('keeps the AI on this computer after Confirm with no key, and points to the key box (7.16)', async () => {
  await open();
  radio('cloud').click();
  button(CLOUD_CONFIRM_LABEL).click();
  expect(radio('on-device').checked).toBe(true);
  expect(document.activeElement).toBe(keyBox());
  expect(keyBox().getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(keyBox().getAttribute('aria-describedby') ?? '')?.textContent).toBe(NEED_KEY_MESSAGE);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect((await stored()).modelLocation).toBe('on-device');
});

it('turns Gemini on when the key is saved after Confirm asked for it (7.4, 7.16, task 22.4)', async () => {
  await open();
  radio('cloud').click();
  button(CLOUD_CONFIRM_LABEL).click();
  keyBox().value = KEY;
  button(SAVE_KEY_LABEL).click();
  await vi.waitFor(async () => expect(await stored()).toMatchObject({ cloudApiKey: KEY, modelLocation: 'cloud' }));
  expect(radio('cloud').checked).toBe(true);
  expect(keyBox().hasAttribute('aria-invalid')).toBe(false);
});

it('forgets a Gemini choice that waits for a key once the AI on this computer is chosen (task 22.4)', async () => {
  await open();
  radio('cloud').click();
  button(CLOUD_CONFIRM_LABEL).click();
  radio('on-device').click();
  keyBox().value = KEY;
  button(SAVE_KEY_LABEL).click();
  await vi.waitFor(async () => expect((await stored()).cloudApiKey).toBe(KEY));
  expect((await stored()).modelLocation).toBe('on-device');
  expect(radio('on-device').checked).toBe(true);
});

it.each([
  ['available', 'ready', false],
  ['downloadable', 'needs a download', true],
  ['downloading', 'downloading', false],
  ['unavailable', 'cannot run', false],
  [undefined, 'cannot run', false],
] as const)('shows the status line for availability %s, with the download button only when needed (7.8, 7.13)', async (availability, status, button) => {
  await open({}, availability);
  await vi.waitFor(() => expect(deviceStatus()).toBe(ON_DEVICE_STATUS_TEXT[status]));
  expect(document.querySelector('[role="status"]#on-device-status')).not.toBeNull();
  const download = [...document.querySelectorAll('button')].find((node) => node.textContent === DOWNLOAD_LABEL);
  expect(download?.hidden).toBe(!button);
});

it('downloads from the button click, shows progress in percent, and then the new status (7.9, 7.10)', async () => {
  let availability: Availability = 'downloadable';
  let progress: ((event: { loaded: number }) => void) | undefined;
  let finish: (ok: boolean) => void = () => undefined;
  const create = vi.fn(
    (options: { monitor(m: { addEventListener(type: string, listener: (event: { loaded: number }) => void): void }): void }) =>
      new Promise((resolve, reject) => {
        options.monitor({ addEventListener: (_type, listener) => (progress = listener) });
        finish = (ok) => (ok ? resolve({}) : reject(new DOMException('Stopped', 'NetworkError')));
      }),
  );
  vi.stubGlobal('LanguageModel', { availability: vi.fn(async () => availability), create });
  await open();
  await vi.waitFor(() => expect(deviceStatus()).toBe(ON_DEVICE_STATUS_TEXT['needs a download']));

  button(DOWNLOAD_LABEL).click();
  expect(create).toHaveBeenCalledTimes(1);
  expect(button(DOWNLOAD_LABEL).hidden).toBe(true);
  progress?.({ loaded: 0.25 });
  expect(deviceStatus()).toBe('The download is 20 percent done.');
  progress?.({ loaded: 1 });
  expect(deviceStatus()).toBe('The download is 100 percent done.');
  // The download stops early, so the status is back to "needs a download".
  finish(false);
  await vi.waitFor(() => expect(deviceStatus()).toBe(DOWNLOAD_FAILED));
  expect(button(DOWNLOAD_LABEL).hidden).toBe(false);

  button(DOWNLOAD_LABEL).click();
  availability = 'available';
  finish(true);
  await vi.waitFor(() => expect(deviceStatus()).toBe(ON_DEVICE_STATUS_TEXT.ready));
  expect(button(DOWNLOAD_LABEL).hidden).toBe(true);
});
