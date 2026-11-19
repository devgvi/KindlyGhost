// Checks the listeners that the service worker entry adds (src/background/index.ts).
// Criteria: 3.4, 3.8, 3.9, 3.13, 13.2, 13.4.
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

it('answers contacts with the saved Caregiver contact details only (9.2, 9.7)', async () => {
  const caregiver = { name: 'Sam', email: 'sam@example.com', phone: '0800 123 4567' };
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, caregiver } });
  expect(await fake.runtime.sendMessage({ type: 'contacts' })).toEqual(caregiver);
});

it('replaces a damaged governor record with an empty one when the browser starts (3.13)', async () => {
  await fake.storage.local.set({ governor: { offerTimes: 'damaged' } });
  fake.runtime.onStartup.dispatch();
  await vi.waitFor(async () => {
    expect((await fake.storage.local.get('governor')).governor).toEqual({ offerTimes: [], dismissedAt: {}, resetAt: {} });
  });
});

it("clears a tab's flags at the loading status when the tab moves to a page with no content script (3.4, 3.9)", async () => {
  const pageKey = 'https://example.com/form';
  const record = { pageKey, typing: false, bubbleShown: false, consentPageKey: null, guiding: false, errorPrints: [], formSent: false };
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  await fake.storage.session.set({ tabs: { 7: { ...record, typing: true, bubbleShown: true } } });
  fake.windows.open(1);
  fake.tabs.open({ id: 7, windowId: 1, url: pageKey });
  fake.tabs.navigate(7, undefined);              // a chrome:// page, where no content script runs
  fake.tabs.silent.add(7);
  fake.tabs.onUpdated.dispatch(7, { title: 'Settings' }, fake.tabs.peek(7));
  fake.tabs.onUpdated.dispatch(7, { status: 'loading' }, fake.tabs.peek(7));
  await vi.waitFor(async () => expect((await fake.storage.session.get('tabs')).tabs).toEqual({ 7: record }));
  // Only the loading status asked the tab.
  expect(fake.tabs.sent).toEqual([{ tabId: 7, message: { type: 'ping' } }]);
});

it("keeps a tab's flags from watch-event, clears them on page-start, and forgets the tab when it closes (3.4, 3.8)", async () => {
  const pageKey = 'https://example.com/form';
  const record = { pageKey, typing: false, bubbleShown: false, consentPageKey: null, guiding: false, errorPrints: [], formSent: false };
  const savedTabs = async (): Promise<unknown> => (await fake.storage.session.get('tabs')).tabs;
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  fake.windows.open(1);
  fake.tabs.open({ id: 7, windowId: 1, url: pageKey });
  const sender = { id: fake.runtime.id, tab: fake.tabs.peek(7), frameId: 0 };
  const typing = { type: 'watch-event', pageKey, kind: 'typing', typing: true };
  expect(await fake.runtime.sendMessage(typing, sender)).toEqual({ decision: { allow: false, reason: 'typing' }, visible: true });
  expect(await savedTabs()).toEqual({ 7: { ...record, typing: true } });
  await fake.runtime.sendMessage({ ...pageStart, pageKey }, sender);
  await vi.waitFor(async () => expect(await savedTabs()).toEqual({ 7: record }));
  fake.tabs.close(7);
  await vi.waitFor(async () => expect(await savedTabs()).toEqual({}));
});

it('sends settings-changed with no contacts to every tab when the settings change, skipping tabs without the content script (13.4)', async () => {
  fake.windows.open(1);
  fake.tabs.open({ id: 1, windowId: 1, url: 'https://example.com/' });
  fake.tabs.open({ id: 2, windowId: 1, url: 'https://shop.example/', active: false });
  fake.tabs.open({ id: 3, windowId: 1, url: 'chrome://settings', active: false });
  fake.tabs.silent.add(3);
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  await vi.waitFor(() => expect(fake.tabs.sent).toHaveLength(0));
  const saved = { ...DEFAULT_SETTINGS, quietMode: true, caregiver: { name: 'Sam', email: 'sam@example.com', phone: '' } };
  await fake.storage.local.set({ settings: saved });
  const message = { type: 'settings-changed', settings: toTabSettings(saved, 'Alt+Shift+H') };
  await vi.waitFor(() => {
    expect(fake.tabs.sent.filter(({ message: sent }) => (sent as { type: string }).type === 'settings-changed')).toEqual(
      [1, 2, 3].map((tabId) => ({ tabId, message })),
    );
  });
  // A change that tabs cannot see, such as a contact detail, sends nothing more.
  const before = fake.tabs.sent.length;
  await fake.storage.local.set({ settings: { ...saved, caregiver: { ...saved.caregiver, name: 'Alex' } } });
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(fake.tabs.sent).toHaveLength(before);
});

it('runs the sample test only for an extension page, never for a tab (21.4)', async () => {
  const message = { type: 'test-helper', mode: 'rules' };
  const tab = { id: fake.runtime.id, url: 'https://example.com/', tab: { id: 3 } as chrome.tabs.Tab };
  expect(await fake.runtime.sendMessage(message, tab)).toBeUndefined();
  const panel = { id: fake.runtime.id, url: fake.runtime.getURL('panel/index.html') };
  expect(await fake.runtime.sendMessage(message, panel)).toMatchObject({ ok: true, answeredBy: 'local-fallback' });
});
