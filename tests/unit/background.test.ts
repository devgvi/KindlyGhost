// Checks the listeners that the service worker entry adds (src/background/index.ts).
// Criteria: 13.2, 13.4.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, toTabSettings } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

let fake: ChromeFake;
const pageStart = { type: 'page-start', pageKey: 'https://example.com/form', domain: 'example.com' };

beforeEach(async () => {
  fake = installChromeFake();
  vi.resetModules();
  await import('../../src/background/index.ts');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('writes DEFAULT_SETTINGS when Chrome reports an install (13.2)', async () => {
  fake.runtime.onInstalled.dispatch({ reason: 'install' });
  await vi.waitFor(async () => {
    expect((await fake.storage.local.get('settings')).settings).toEqual(DEFAULT_SETTINGS);
  });
});

it('answers page-start with the tab settings and the Summon shortcut, but no API key or contacts (13.4)', async () => {
  const apiKey = `AIza${'k'.repeat(35)}`;
  const saved = {
    ...DEFAULT_SETTINGS,
    offerBudget: 5,
    cloudApiKey: apiKey,
    caregiver: { name: 'Sam', email: 'sam@example.com', phone: '0800 123 4567' },
  };
  await fake.storage.local.set({ settings: saved });
  fake.commands.commands = [{ name: 'summon-ghost', shortcut: '⌥⇧H' }];
  const reply = await fake.runtime.sendMessage(pageStart);
  expect(reply).toEqual({ settings: toTabSettings(saved, '⌥⇧H'), closedWarnings: [] });
  expect(JSON.stringify(reply)).not.toMatch(new RegExp(`${apiKey}|sam@example\\.com|0800`));
});

it('answers page-start with DEFAULT_SETTINGS when the saved settings cannot be read', async () => {
  await fake.storage.local.set({ settings: 'damaged' });
  expect(await fake.runtime.sendMessage(pageStart)).toEqual({
    settings: toTabSettings(DEFAULT_SETTINGS, 'Alt+Shift+H'),
    closedWarnings: [],
  });
});

it('gives an empty shortcut when the User has removed it', async () => {
  fake.commands.commands = [{ name: 'summon-ghost', shortcut: '' }];
  expect(await fake.runtime.sendMessage(pageStart)).toMatchObject({ settings: { summonShortcut: '' } });
});

it('leaves the messages that later tasks handle unanswered', async () => {
  expect(await fake.runtime.sendMessage({ type: 'contacts' })).toBeUndefined();
});
