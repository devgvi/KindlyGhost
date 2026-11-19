// Checks Repeated_Error's fingerprint store in the service worker (src/background/error-prints.ts)
// through the service worker entry and the chrome fake: each tab's Form_Error fingerprints, hashed
// with their Page_Key, and the note of a sent form, both kept in the tab's TabRecord across a
// reload. Criteria: 1.3, 3.13, 6.8.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERROR_PRINTS_MAX } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { TabRecord } from '../../src/shared/types.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const FORM = 'https://www.gov.example/apply';
const RENEW = 'https://www.gov.example/renew';

let fake: ChromeFake;

/** Sends a message from the top frame of the tab, or from another frame, as its content script would. */
function send(
  message: unknown,
  tabId = 1,
  documentLifecycle: chrome.extensionTypes.DocumentLifecycle = 'active',
  frameId = 0,
): Promise<unknown> {
  return fake.runtime.sendMessage(message, { id: fake.runtime.id, tab: fake.tabs.peek(tabId), frameId, documentLifecycle });
}

function remember(fingerprints: unknown, pageKey = FORM, tabId = 1): Promise<unknown> {
  return send({ type: 'remember-errors', pageKey, fingerprints }, tabId);
}

/** The tab loads a new document, such as after a reload. */
function reload(tabId = 1): Promise<unknown> {
  return send({ type: 'page-start', pageKey: FORM, domain: 'www.gov.example' }, tabId);
}

async function storedTabs(): Promise<Record<string, TabRecord>> {
  return (await fake.storage.session.get('tabs')).tabs as Record<string, TabRecord>;
}

beforeEach(async () => {
  fake = installChromeFake();
  fake.windows.open(1);
  fake.tabs.open({ id: 1, windowId: 1, url: FORM });
  fake.tabs.open({ id: 2, windowId: 1, url: FORM, active: false });
  await fake.storage.local.set({ settings: DEFAULT_SETTINGS });
  vi.resetModules();
  await import('../../src/background/index.ts');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Form_Error fingerprints (1.3, 6.8)', () => {
  it('counts the fingerprints that the tab has seen on the Page_Key, also after a reload, and keeps only their hashes', async () => {
    expect(await remember(['Enter your name', 'Enter a real date'])).toEqual({ seen: 0 });
    await reload();
    expect(await remember(['Enter your name', 'Enter a postcode'])).toEqual({ seen: 1 });
    expect(await remember(['Enter your name'], RENEW)).toEqual({ seen: 0 });   // the same text on another Page_Key is new there
    expect(await remember(['Enter your name'], FORM, 2)).toEqual({ seen: 0 });  // and in another tab
    const tabs = await storedTabs();
    expect(tabs[1]?.errorPrints).toHaveLength(4);
    for (const print of tabs[1]?.errorPrints ?? []) expect(print).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await fake.storage.session.get(null))).not.toMatch(/Enter|name|postcode/);
  });

  it('keeps the newest ERROR_PRINTS_MAX fingerprints in the tab, dropping the oldest first', async () => {
    expect(await remember(Array.from({ length: ERROR_PRINTS_MAX }, (_, index) => `Error ${index}`))).toEqual({ seen: 0 });
    expect(await remember(['Error new'])).toEqual({ seen: 0 });
    expect((await storedTabs())[1]?.errorPrints).toHaveLength(ERROR_PRINTS_MAX);
    // The oldest fingerprint made room for the new one, so it counts as new again, unlike the next oldest.
    expect(await remember(['Error 1', 'Error new'])).toEqual({ seen: 2 });
    expect(await remember(['Error 0'])).toEqual({ seen: 0 });
  });
});

describe('the note of a sent form (1.3)', () => {
  it('keeps the note for the next document, which takes it once', async () => {
    expect(await send({ type: 'take-submit' })).toEqual({ formSent: false });
    await send({ type: 'note-submit', pageKey: FORM });
    await reload();
    expect((await storedTabs())[1]).toMatchObject({ formSent: true });
    expect(await send({ type: 'take-submit' })).toEqual({ formSent: true });
    expect(await send({ type: 'take-submit' })).toEqual({ formSent: false });
  });

  it('changes nothing for a document that the tab does not show, such as a prerendered one', async () => {
    await send({ type: 'note-submit', pageKey: FORM });
    const before = await storedTabs();
    expect(await send({ type: 'take-submit' }, 1, 'prerender')).toEqual({ formSent: false });
    expect(await send({ type: 'remember-errors', pageKey: FORM, fingerprints: ['Enter your name'] }, 1, 'prerender')).toEqual({ seen: 0 });
    await send({ type: 'note-submit', pageKey: FORM }, 2, 'prerender');
    expect(await storedTabs()).toEqual(before);
    expect(await send({ type: 'take-submit' })).toEqual({ formSent: true });
  });
});

describe('damaged records and malformed messages', () => {
  it('leaves a damaged TabRecord as it is, because it could hide typing or a shown Speech_Bubble (3.13)', async () => {
    const damaged = { pageKey: FORM, typing: 'yes' };
    await fake.storage.session.set({ tabs: { 1: damaged } });
    expect(await remember(['Enter your name'])).toEqual({ seen: 0 });
    await send({ type: 'note-submit', pageKey: FORM });
    expect(await send({ type: 'take-submit' })).toEqual({ formSent: false });
    expect(await storedTabs()).toEqual({ 1: damaged });
  });

  it('answers no malformed message, and none from a frame below the top one', async () => {
    expect(await remember('Enter your name')).toBeUndefined();
    expect(await remember([42])).toBeUndefined();
    expect(await send({ type: 'note-submit' })).toBeUndefined();
    expect(await send({ type: 'take-submit' }, 1, 'active', 3)).toBeUndefined();
    expect(await fake.storage.session.get('tabs')).toEqual({});
  });
});
