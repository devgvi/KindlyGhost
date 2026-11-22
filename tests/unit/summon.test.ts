// Checks Summons from the toolbar button and the summon-ghost shortcut in the service worker
// (src/background/summon.ts and its listeners in src/background/index.ts), and the restricted
// popup text. Criteria: 3.6, 4.2, 4.11.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RESTRICTED_POPUP } from '../../src/background/summon.ts';
import { OK_LABEL, RESTRICTED_MESSAGE } from '../../src/popup/text.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const pageKey = 'https://example.com/form';
let fake: ChromeFake;

beforeEach(async () => {
  fake = installChromeFake();
  fake.windows.open(1);
  fake.tabs.open({ id: 5, windowId: 1, url: pageKey });
  // Quiet_Mode holds back only Unsolicited_Offers, never a Summon (3.6).
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, quietMode: true } });
  vi.resetModules();
  await import('../../src/background/index.ts');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('sends a toolbar Summon to the tab and saves it, even in Quiet_Mode (3.6, 4.2)', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockResolvedValue({ summoned: true, pageKey } as never);
  fake.action.onClicked.dispatch(fake.tabs.peek(5));
  await vi.waitFor(async () => {
    expect((await fake.storage.local.get('governor')).governor).toMatchObject({ resetAt: { [pageKey]: expect.any(Number) } });
  });
  expect(send).toHaveBeenCalledWith(5, { type: 'summon', source: 'toolbar' }, { frameId: 0 });
});

it('sends the shortcut as a shortcut Summon, and saves nothing when it only moved focus (14.8)', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockResolvedValue({ summoned: false, pageKey } as never);
  fake.commands.onCommand.dispatch('summon-ghost', fake.tabs.peek(5));
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith(5, { type: 'summon', source: 'shortcut' }, { frameId: 0 }));
  await Promise.resolve();
  expect((await fake.storage.local.get('governor')).governor).toBeUndefined();
});

it('answers a press of the Ghost button in the Page corner like a toolbar Summon, with the source button, and saves it (task 27.1)', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockResolvedValue({ summoned: true, pageKey } as never);
  await fake.runtime.sendMessage({ type: 'summon', source: 'button' }, { id: fake.runtime.id, tab: fake.tabs.peek(5) });
  await vi.waitFor(async () => {
    expect((await fake.storage.local.get('governor')).governor).toMatchObject({ resetAt: { [pageKey]: expect.any(Number) } });
  });
  expect(send).toHaveBeenCalledWith(5, { type: 'summon', source: 'button' }, { frameId: 0 });
  // Only a tab's own button asks. The same message with another source, or from no tab, does nothing.
  send.mockClear();
  await fake.runtime.sendMessage({ type: 'summon', source: 'toolbar' }, { id: fake.runtime.id, tab: fake.tabs.peek(5) });
  await fake.runtime.sendMessage({ type: 'summon', source: 'button' }, { id: fake.runtime.id });
  expect(send).not.toHaveBeenCalled();
});

it('opens the restricted popup on a tab that refuses the content script, then clears it (4.11)', async () => {
  vi.spyOn(fake.tabs, 'sendMessage').mockRejectedValue(new Error('Receiving end does not exist.'));
  fake.scripting.refused.add(5);
  fake.action.onClicked.dispatch(fake.tabs.peek(5));
  await vi.waitFor(() => expect(fake.action.calls).toEqual([`popup:${RESTRICTED_POPUP}`, 'open', 'popup:']));
  expect(fake.windows.created).toEqual([]);
});

it('opens a small popup window when Chrome cannot open the toolbar popup (4.11)', async () => {
  vi.spyOn(fake.tabs, 'sendMessage').mockRejectedValue(new Error('Receiving end does not exist.'));
  fake.scripting.refused.add(5);
  fake.action.openFails = true;
  fake.commands.onCommand.dispatch('summon-ghost', fake.tabs.peek(5));
  await vi.waitFor(() => expect(fake.action.calls.at(-1)).toBe('popup:'));
  expect(fake.windows.created).toMatchObject([{ url: `chrome-extension://${fake.runtime.id}/${RESTRICTED_POPUP}`, type: 'popup' }]);
});

it('says in calm Plain_Language that the Ghost cannot help here (4.11)', () => {
  expect(checkPlainLanguage(RESTRICTED_MESSAGE).ok).toBe(true);
  expect(`${RESTRICTED_MESSAGE} ${OK_LABEL}`).not.toContain('!');
});

it('injects the content script into a tab open before a reload, then Summons the Ghost there', async () => {
  vi.useFakeTimers();
  try {
    fake.tabs.silent.add(5);
    // The injected script adds its listener only after its page-start reply, so the first resend still fails.
    fake.scripting.onInjected = (tabId) => setTimeout(() => fake.tabs.silent.delete(tabId), 250);
    const send = vi.spyOn(fake.tabs, 'sendMessage');
    fake.action.onClicked.dispatch(fake.tabs.peek(5));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.scripting.injected).toEqual([{ target: { tabId: 5, frameIds: [0] }, files: ['content.js'] }]);
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(send).toHaveBeenLastCalledWith(5, { type: 'summon', source: 'toolbar' }, { frameId: 0 });
    expect(fake.action.calls).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

it('opens the restricted popup, then clears it, when every resend after the injection fails', async () => {
  vi.useFakeTimers();
  try {
    fake.tabs.silent.add(5);
    const send = vi.spyOn(fake.tabs, 'sendMessage');
    fake.action.onClicked.dispatch(fake.tabs.peek(5));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(fake.scripting.injected).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(6);         // the first send and 5 resends
    expect(fake.action.calls).toEqual([`popup:${RESTRICTED_POPUP}`, 'open', 'popup:']);
  } finally {
    vi.useRealTimers();
  }
});

it.each(['install', 'update'] as const)('injects the content script into every open web tab on %s, and goes on past a tab that refuses', async (reason) => {
  fake.tabs.open({ id: 6, windowId: 1, url: 'http://example.org/' });
  fake.tabs.open({ id: 7, windowId: 1, url: 'chrome://settings/' });
  fake.tabs.open({ id: 8, windowId: 1 });
  fake.tabs.open({ id: 9, windowId: 1, url: 'https://chromewebstore.google.com/' });
  fake.scripting.refused.add(9);
  fake.runtime.onInstalled.dispatch({ reason } as chrome.runtime.InstalledDetails);
  await vi.waitFor(() => expect(fake.scripting.injected.map(({ target }) => target.tabId).sort()).toEqual([5, 6, 9]));
  // The install and migration logic still runs.
  await vi.waitFor(async () => expect((await fake.storage.local.get('schemaVersion')).schemaVersion).toBe(1));
});
