// @vitest-environment jsdom
// Checks the Caregiver_Panel (src/panel/panel.ts) with the chrome fake. Criteria: 13.1, 13.5, 13.6.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startPanel } from '../../src/panel/panel.ts';
import { ADD_LABEL, FIELD_LABELS, FIELD_MESSAGES, MORE_SETTINGS_HINT, MORE_SETTINGS_SUMMARY, SECTION_TITLES } from '../../src/panel/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

let fake: ChromeFake;
const SAVED = { ...DEFAULT_SETTINGS, offerBudget: 5, caregiver: { name: 'Sam', email: '', phone: '' } };

beforeEach(async () => {
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
  await fake.storage.local.set({ settings: SAVED });
  await startPanel(document);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function control(key: keyof typeof FIELD_LABELS): HTMLInputElement {
  const label = [...document.querySelectorAll('label')].find((node) => node.textContent === FIELD_LABELS[key]);
  const input = label?.control;
  if (!(input instanceof HTMLInputElement)) throw new Error(`No control labelled ${FIELD_LABELS[key]}`);
  return input;
}

function enter(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function stored(): Promise<unknown> {
  return (await fake.storage.local.get('settings')).settings;
}

it('shows each setting with its saved value in a labelled control, and an empty key box (13.1)', () => {
  // FIELD_LABELS has one label per text box and checkbox; the two AI radio buttons, the "Talk to me" checkbox (task 23.2), and the three Ghost button radio buttons (task 27.1) come on top. cornerGhost has a label here but no input of its own, so that is one less.
  expect(document.querySelectorAll('input')).toHaveLength(Object.keys(FIELD_LABELS).length + 5);
  expect(control('offerBudget').value).toBe('5');
  expect(control('hesitationMs').value).toBe('45');
  expect(control('name').value).toBe('Sam');
  expect(control('voiceOutput').checked).toBe(false);
  expect(control('cloudApiKey').type).toBe('password');
  expect(control('cloudApiKey').value).toBe('');
});

it('keeps the saved value of a rejected entry and shows its message next to the control (13.5)', async () => {
  const input = control('offerBudget');
  enter(input, '12');
  const message = document.getElementById(input.getAttribute('aria-describedby') ?? '');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(message?.textContent).toBe(FIELD_MESSAGES.offerBudget);
  expect(input.parentElement?.contains(message ?? null)).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await stored()).toEqual(SAVED);
  // A good value then saves and clears the message.
  enter(input, ' 7 ');
  await vi.waitFor(async () => expect(await stored()).toEqual({ ...SAVED, offerBudget: 7 }));
  expect(input.hasAttribute('aria-invalid')).toBe(false);
  expect(input.hasAttribute('aria-describedby')).toBe(false);
  expect(message?.textContent).toBe('');
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Saved.');
});

it('saves a time in seconds as ms, a trimmed contact, and a checkbox, keeping the other values (13.6)', async () => {
  enter(control('abandonMs'), '60');
  enter(control('email'), ' sam@example.com ');
  const quiet = control('quietMode');
  quiet.checked = true;
  quiet.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(async () =>
    expect(await stored()).toEqual({
      ...SAVED,
      abandonMs: 60_000,
      quietMode: true,
      caregiver: { ...SAVED.caregiver, email: 'sam@example.com' },
    }),
  );
  expect(control('email').value).toBe('sam@example.com');
});

function button(text: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find((node) => node.textContent === text);
  if (!found) throw new Error(`No button labelled ${text}`);
  return found;
}

it('adds a trusted website from the text box and removes it again, saving each change (17.4)', async () => {
  const site = document.getElementById('setting-trustedSite');
  if (!(site instanceof HTMLInputElement)) throw new Error('No trusted website text box');
  site.value = 'https://MyBank.com/';
  button(ADD_LABEL).click();
  await vi.waitFor(async () => expect(await stored()).toEqual({ ...SAVED, trustedSites: ['mybank.com'] }));
  expect(document.querySelector('ul')?.textContent).toContain('mybank.com');
  expect(site.value).toBe('');

  document.querySelector<HTMLButtonElement>('button[aria-label="Stop trusting mybank.com"]')?.click();
  await vi.waitFor(async () => expect(await stored()).toEqual({ ...SAVED, trustedSites: [] }));
  expect(document.querySelectorAll('li')).toHaveLength(0);
});

it('rejects a website with a path, marks it invalid, and saves nothing (17.4)', async () => {
  const site = document.getElementById('setting-trustedSite');
  if (!(site instanceof HTMLInputElement)) throw new Error('No trusted website text box');
  site.value = 'mybank.com/login';
  button(ADD_LABEL).click();
  expect(site.getAttribute('aria-invalid')).toBe('true');
  const message = document.getElementById(site.getAttribute('aria-describedby') ?? '');
  expect(message?.textContent).toBe(FIELD_MESSAGES.trustedSite);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(await stored()).toEqual(SAVED);
});

// Task 27.2: the simple part and the closed "More settings" box.
const more = (): HTMLDetailsElement => document.getElementById('more-settings') as HTMLDetailsElement;

it('shows the simple sections in order, and keeps the advanced ones in a closed "More settings" box (27.2)', () => {
  const simple = [...document.querySelectorAll('main > section')].map((node) => node.querySelector('h2')?.textContent);
  expect(simple).toEqual([SECTION_TITLES.text, SECTION_TITLES.voice, SECTION_TITLES.contacts, SECTION_TITLES.details, SECTION_TITLES.help, SECTION_TITLES.trusted]);
  expect(document.getElementById('section-voice')?.parentElement?.contains(control('voiceOutput'))).toBe(true);
  expect(document.getElementById('section-voice')?.parentElement?.contains(document.getElementById('setting-talkToMe'))).toBe(true);
  expect(more().tagName).toBe('DETAILS');
  expect(more().open).toBe(false);
  expect(more().querySelector('summary')?.textContent).toBe(MORE_SETTINGS_SUMMARY);
  expect(more().querySelector('summary + p')?.textContent).toBe(MORE_SETTINGS_HINT);
  for (const inside of ['offerBudget', 'hesitationMs', 'abandonMs', 'cloudApiKey', 'localVoiceFallback'] as const) {
    expect(more().contains(control(inside))).toBe(true);
  }
  for (const outside of ['textSize', 'voiceOutput', 'quietMode', 'name'] as const) {
    expect(more().contains(control(outside))).toBe(false);
  }
  expect(more().contains(document.getElementById('try-voice'))).toBe(true);
  expect(more().contains(document.getElementById('setting-cornerGhost'))).toBe(false);
});

it('opens "More settings" for a # address inside it, and not for one outside it (27.2)', async () => {
  window.location.hash = '#setting-textSize';
  document.body.innerHTML = '<main></main>';
  await startPanel(document);
  expect(more().open).toBe(false);
  window.location.hash = '#setting-cloudApiKey';
  document.body.innerHTML = '<main></main>';
  await startPanel(document);
  expect(more().open).toBe(true);
  window.location.hash = '';
});

it('opens "More settings" when a value inside it is rejected, with its message linked (27.2)', async () => {
  const input = control('offerBudget');
  expect(more().open).toBe(false);
  enter(input, '12');
  await vi.waitFor(() => expect(more().open).toBe(true));
  expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(FIELD_MESSAGES.offerBudget);
});
