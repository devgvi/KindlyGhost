// Checks that the service worker answers a my-details message only for this extension's content
// script in a tab where the User is being helped, with one detail and never the whole object
// (task 27.6; 6.1, 13.4).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const DETAILS = { fullName: 'Sam Lee', street: '1 High Street', city: 'Leeds', postcode: 'SW1A 1AA', phone: '020 7946 0958', email: 'sam@example.com' };
const record = (bubbleShown: boolean) => ({ pageKey: 'https://example.com/form', typing: false, bubbleShown, consentPageKey: null, guiding: false, errorPrints: [], formSent: false });
let fake: ChromeFake;
const ask = (kind: unknown, sender: Partial<chrome.runtime.MessageSender>): Promise<unknown> =>
  fake.runtime.sendMessage({ type: 'my-details', kind }, { id: fake.runtime.id, frameId: 0, url: 'https://example.com/form', tab: { id: 7 } as chrome.tabs.Tab, ...sender });

beforeEach(async () => {
  fake = installChromeFake();
  vi.resetModules();
  await import('../../src/background/index.ts');
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, myDetails: DETAILS } });
  await fake.storage.session.set({ tabs: { 7: record(true), 8: record(false) } });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('gives the content script of a tab that is being helped one detail, as a string', async () => {
  expect(await ask('postcode', {})).toBe('SW1A 1AA');
  expect(await ask('email', {})).toBe('sam@example.com');
});

it('gives nothing for a tab that is not being helped, another extension, an extension page, a frame, or a bad kind', async () => {
  expect(await ask('postcode', { tab: { id: 8 } as chrome.tabs.Tab })).toBe('');
  expect(await ask('postcode', { tab: { id: 9 } as chrome.tabs.Tab })).toBe('');
  expect(await ask('postcode', { id: 'someone-else' })).toBeUndefined();
  expect(await ask('postcode', { url: fake.runtime.getURL('panel/index.html') })).toBeUndefined();
  expect(await ask('postcode', { frameId: 3 })).toBeUndefined();
  expect(await ask('postcode', { tab: undefined })).toBeUndefined();
  expect(await ask('caregiver', {})).toBeUndefined();
  expect(await ask({ any: true }, {})).toBeUndefined();
});
