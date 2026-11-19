// The lookalike-address warning for a Page that does not load (8.1, 8.9, 8.10). Someone who types
// "paypa1.com" may get Chrome's "This site can't be reached" page, which can't host a content
// script, so no warning card appears there. When a top-frame navigation completes on a host that
// lookalikeBrand() matches and no content script answers the ping, the service worker shows the
// Scam_Warning in the restricted.html popup, once per tab and host. It never navigates or closes
// the tab (5.16). It needs no new permission: tabs.onUpdated gives the tab's URL through the
// <all_urls> host permission.
import { lookalikeBrand } from '../scam/lookalike.ts';
import { isTrustedHost, readSettings } from '../shared/settings.ts';
import { readLocal, readSession, writeSession } from './storage.ts';
import { RESTRICTED_POPUP, showRestricted } from './summon.ts';
import { answersPing } from './tabs.ts';

/** The restricted.html popup with the lookalike-address warning for the brand. */
export function lookalikePopup(brand: string): string {
  return `${RESTRICTED_POPUP}?${new URLSearchParams({ warning: 'lookalike', brand }).toString()}`;
}

async function warnedHosts(): Promise<Record<string, string[]>> {
  const { lookalikeWarned: raw } = await readSession('lookalikeWarned');
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...(raw as Record<string, string[]>) } : {};
}

/**
 * Checks a tab whose navigation completed. Only the active tab is checked, because the popup
 * opens over its window's active tab.
 */
export async function checkLoadedTab(tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab): Promise<void> {
  if (changeInfo.status !== 'complete' || !tab.active || tab.url === undefined) return;
  const url = URL.parse(tab.url);
  if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:')) return;
  const host = url.hostname.toLowerCase();
  const brand = lookalikeBrand(host);
  if (brand === null) return;
  // A trusted website and its subdomains get no lookalike warning (17.4).
  const { trustedSites } = readSettings((await readLocal('settings')).settings);
  if (isTrustedHost(host, trustedSites)) return;
  const warned = await warnedHosts();
  const hosts = Array.isArray(warned[tabId]) ? warned[tabId] : [];
  if (hosts.includes(host)) return;
  // A Page that loaded has a content script, which shows its own warning card.
  if (await answersPing(tabId)) return;
  warned[tabId] = [...hosts, host];
  await writeSession({ lookalikeWarned: warned });
  await showRestricted(tab, lookalikePopup(brand.name));
}

/** Forgets the hosts warned about in a tab that closed. */
export async function forgetLookalikeTab(tabId: number): Promise<void> {
  const warned = await warnedHosts();
  if (!Object.hasOwn(warned, String(tabId))) return;
  delete warned[tabId];
  await writeSession({ lookalikeWarned: warned });
}
