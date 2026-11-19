// Checks the lookalike-address popup for a Page that does not load (src/background/lookalike-tab.ts,
// its listener in src/background/index.ts, and the popup text). Criteria: 8.1, 8.9, 8.10, 5.16.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lookalikePopup } from '../../src/background/lookalike-tab.ts';
import { popupMessage } from '../../src/popup/message.ts';
import { RESTRICTED_MESSAGE } from '../../src/popup/text.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

let fake: ChromeFake;

beforeEach(async () => {
  fake = installChromeFake();
  fake.windows.open(1);
  vi.resetModules();
  await import('../../src/background/index.ts');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Opens tab 5 at the URL and plays Chrome's complete status for it. */
function load(url: string, { loads = false } = {}): void {
  if (!hasTab(5)) fake.tabs.open({ id: 5, windowId: 1, url });
  else fake.tabs.navigate(5, url);
  if (loads) fake.tabs.silent.delete(5);
  else fake.tabs.silent.add(5);
  fake.tabs.onUpdated.dispatch(5, { status: 'complete' }, fake.tabs.peek(5));
}

function hasTab(id: number): boolean {
  try {
    fake.tabs.peek(id);
    return true;
  } catch {
    return false;
  }
}

/** Lets the listener's storage reads, ping, and popup calls finish. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

it('opens the warning popup for an error page at a lookalike address, then clears it (8.1)', async () => {
  load('https://paypa1.com/');
  await vi.waitFor(() => expect(fake.action.calls).toEqual([`popup:${lookalikePopup('PayPal')}`, 'open', 'popup:']));
  expect(fake.windows.created).toEqual([]);
  expect(fake.tabs.peek(5).url).toBe('https://paypa1.com/');      // the tab is never moved (5.16)
});

it('opens a small window when Chrome cannot open the popup', async () => {
  fake.action.openFails = true;
  load('https://xn--mazon-3ve.com/');                                // "amazon" with a Cyrillic "а"
  await vi.waitFor(() => expect(fake.action.calls.at(-1)).toBe('popup:'));
  expect(fake.windows.created).toMatchObject([{ url: `chrome-extension://${fake.runtime.id}/${lookalikePopup('Amazon')}`, type: 'popup' }]);
});

it('opens nothing when the Page loaded and its content script answers the ping', async () => {
  load('https://paypa1.com/', { loads: true });
  await vi.waitFor(() => expect(fake.tabs.sent).toEqual([{ tabId: 5, message: { type: 'ping' } }]));
  await settle();
  expect(fake.action.calls).toEqual([]);
});

it('warns once per tab and host, and again after the tab closes', async () => {
  load('https://paypa1.com/');
  await vi.waitFor(() => expect(fake.action.calls).toHaveLength(3));
  load('https://paypa1.com/login');
  await settle();
  expect(fake.action.calls).toHaveLength(3);
  fake.tabs.close(5);
  await settle();
  load('https://paypa1.com/');
  await vi.waitFor(() => expect(fake.action.calls).toHaveLength(6));
});

it('does nothing on a real brand site', async () => {
  load('https://www.paypal.com/');
  await settle();
  expect(fake.tabs.sent).toEqual([]);
  expect(fake.action.calls).toEqual([]);
});

it('shows the warning only for a Brand_List name, in calm Plain_Language (8.9, 8.10)', () => {
  const text = popupMessage('?warning=lookalike&brand=Bank+of+America');
  expect(text).toBe('This address might not be the real Bank of America. Check the spelling, or type the real address yourself.');
  expect(checkPlainLanguage(text).ok).toBe(true);
  expect(text.split(/\s+/).length).toBeLessThanOrEqual(25);
  expect(popupMessage('?warning=lookalike&brand=Call+now')).toBe(RESTRICTED_MESSAGE);
  expect(popupMessage('')).toBe(RESTRICTED_MESSAGE);
});

it('stays quiet on a trusted website and its subdomains (17.4)', async () => {
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, trustedSites: ['paypa1.com'] } });
  load('https://paypa1.com/');
  await settle();
  load('https://secure.paypa1.com/login');
  await settle();
  expect(fake.action.calls).toEqual([]);
});

it('still warns about a lookalike that is not on the trusted list (17.4)', async () => {
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, trustedSites: ['mybank.com'] } });
  load('https://paypa1.com/');
  await vi.waitFor(() => expect(fake.action.calls).toContain(`popup:${lookalikePopup('PayPal')}`));
});
