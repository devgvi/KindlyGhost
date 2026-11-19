// Passes a settings change on to every tab (design.md "Caregiver_Panel", saving and applying;
// 3.14, 13.4). chrome.storage.onChanged wakes a stopped service worker, so every saved change
// reaches the open tabs without a reload.
import type { SettingsChangedMessage } from '../shared/messages.ts';
import { readSettings, toTabSettings } from '../shared/settings.ts';
import type { TabSettings } from '../shared/types.ts';
import { summonShortcut } from './page-start.ts';
import { redecideVisibleTabs } from './tabs.ts';

function sameTabSettings(a: TabSettings, b: TabSettings): boolean {
  return (Object.keys(a) as (keyof TabSettings)[]).every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

/**
 * Sends settings-changed, with no API key and no contacts, to every tab from tabs.query({})
 * when the stored settings change in a way that tabs can see, and then decides again for the
 * tabs that show a Visible_Page, since a new Offer_Budget or Quiet_Mode can let an offer
 * through (1.9). Tabs without the content script are skipped.
 */
export async function pushSettings(changes: Record<string, chrome.storage.StorageChange>, area: string): Promise<void> {
  const change = changes.settings;
  if (area !== 'local' || change === undefined) return;
  const shortcut = await summonShortcut();
  const settings = toTabSettings(readSettings(change.newValue), shortcut);
  if (sameTabSettings(settings, toTabSettings(readSettings(change.oldValue), shortcut))) return;
  const message: SettingsChangedMessage = { type: 'settings-changed', settings };
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(async ({ id }) => {
      if (id === undefined) return;
      try {
        await chrome.tabs.sendMessage(id, message, { frameId: 0 });
      } catch {
        // No content script in that tab, as on a chrome:// page.
      }
    }),
  );
  await redecideVisibleTabs();
}
