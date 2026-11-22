// Checks "Ask the Ghost about this" in the service worker (task 27.5): the context-menu item and
// its duplicate handling, and the menu and shortcut paths to the tab, with a fake Chrome.
// Criteria: 4.1, 14.2.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ASK_SELECTION_TITLE } from '../../src/background/text.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const pageKey = 'https://example.com/article';
let fake: ChromeFake;

beforeEach(async () => {
  fake = installChromeFake();
  fake.windows.open(1);
  fake.tabs.open({ id: 5, windowId: 1, url: pageKey });
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  vi.resetModules();
  await import('../../src/background/index.ts');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const governorSaved = async (): Promise<unknown> => (await fake.storage.local.get('governor')).governor;

it('makes one menu item on selected text when the worker starts, and again on install and update, with no duplicate-id error', async () => {
  await vi.waitFor(() => expect(fake.contextMenus.items.get('ask-ghost-selection')).toEqual({ id: 'ask-ghost-selection', title: ASK_SELECTION_TITLE, contexts: ['selection'] }));
  expect(ASK_SELECTION_TITLE).toBe('Ask the Ghost about this');
  fake.runtime.onInstalled.dispatch({ reason: 'update' } as chrome.runtime.InstalledDetails);
  fake.runtime.onInstalled.dispatch({ reason: 'install' } as chrome.runtime.InstalledDetails);
  // The same module instance as the worker's, so the changes queue behind each other.
  const { createExplainMenu } = await import('../../src/background/explain.ts');
  await createExplainMenu();
  // Each start removed the old item first, so create() never met a duplicate, and one item is left.
  expect([...fake.contextMenus.items.keys()]).toEqual(['ask-ghost-selection']);
  expect(fake.contextMenus.created.length).toBeGreaterThanOrEqual(3);
});

it('still ends with one item when Chrome throws for a duplicate id', async () => {
  const { createExplainMenu } = await import('../../src/background/explain.ts');
  const create = vi.spyOn(fake.contextMenus, 'create').mockImplementation(() => {
    throw new Error('Cannot create item with duplicate id ask-ghost-selection');
  });
  await expect(createExplainMenu()).resolves.toBeUndefined();
  expect(create).toHaveBeenCalled();
  expect(fake.contextMenus.items.size).toBeLessThanOrEqual(1);
});

it('sends the menu selection to the tab, and saves the Summon like a toolbar click', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockResolvedValue({ summoned: true, pageKey } as never);
  fake.contextMenus.onClicked.dispatch({ menuItemId: 'ask-ghost-selection', selectionText: 'a heating allowance' } as chrome.contextMenus.OnClickData, fake.tabs.peek(5));
  await vi.waitFor(async () => expect(await governorSaved()).toMatchObject({ resetAt: { [pageKey]: expect.any(Number) } }));
  expect(send).toHaveBeenCalledWith(5, { type: 'explain-selection', text: 'a heating allowance' }, { frameId: 0 });
  // Any other menu item does nothing.
  send.mockClear();
  fake.contextMenus.onClicked.dispatch({ menuItemId: 'other', selectionText: 'x' } as chrome.contextMenus.OnClickData, fake.tabs.peek(5));
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
});

it('asks the tab for its selection on the shortcut, then sends it on', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockImplementation(async (_id, message) =>
    (message as { type: string }).type === 'get-selection' ? ({ text: 'a heating allowance' } as never) : ({ summoned: true, pageKey } as never),
  );
  fake.commands.onCommand.dispatch('explain-selection', fake.tabs.peek(5));
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  expect(send.mock.calls.map(([, message]) => message)).toEqual([
    { type: 'get-selection' },
    { type: 'explain-selection', text: 'a heating allowance' },
  ]);
  await vi.waitFor(async () => expect(await governorSaved()).toBeDefined());
});

it('sends empty text on the shortcut when nothing is selected, so the Ghost says to select some words', async () => {
  const send = vi.spyOn(fake.tabs, 'sendMessage').mockImplementation(async (_id, message) =>
    (message as { type: string }).type === 'get-selection' ? ({ text: '' } as never) : ({ summoned: true, pageKey } as never),
  );
  fake.commands.onCommand.dispatch('explain-selection', fake.tabs.peek(5));
  await vi.waitFor(() => expect(send).toHaveBeenLastCalledWith(5, { type: 'explain-selection', text: '' }, { frameId: 0 }));
});
