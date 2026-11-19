// Typed access to the storage keys in design.md "Storage keys". Neither area syncs (3.12, 13.3),
// and content scripts read neither one: they get settings through the page-start message.
import type { VoiceProblem } from '../shared/messages.ts';
import type {
  ClosedWarnings,
  GovernorRecord,
  OnDeviceStatus,
  Settings,
  StruggleSignal,
  TabRecord,
  WarningHistoryEntry,
} from '../shared/types.ts';

/** chrome.storage.local, which survives restarts and updates, holds only these keys. */
export interface LocalItems {
  schemaVersion: number;
  settings: Settings;
  governor: GovernorRecord;
  closedWarnings: ClosedWarnings;
  warningHistory: WarningHistoryEntry[];         // oldest first, at most WARNING_HISTORY_MAX
}

/** chrome.storage.session, which Chrome clears when it closes, holds these keys. */
export interface SessionItems {
  signals: Record<string, StruggleSignal[]>;     // by Page_Key, pruned at SIGNAL_LIFETIME_MS, at most PAGE_SIGNALS_MAX each
  tabs: Record<number, TabRecord>;               // by tab id
  onDeviceStatus: OnDeviceStatus;
  lastVoiceProblem: VoiceProblem;                // why the natural voice failed last, for the settings page (task 24.4)
  lookalikeWarned: Record<number, string[]>;     // by tab id: hosts whose lookalike-address popup was shown (lookalike-tab.ts)
}

/**
 * Reads keys from chrome.storage.local. Stored data can be missing or damaged, so values
 * come back as unknown, and each caller checks them, as readSettings() does.
 */
export async function readLocal<K extends keyof LocalItems>(...keys: K[]): Promise<Partial<Record<K, unknown>>> {
  return chrome.storage.local.get<Record<K, unknown>>(keys);
}

export async function writeLocal(items: Partial<LocalItems>): Promise<void> {
  await chrome.storage.local.set(items);
}

/** Reads keys from chrome.storage.session. Values come back as unknown, as in readLocal(). */
export async function readSession<K extends keyof SessionItems>(...keys: K[]): Promise<Partial<Record<K, unknown>>> {
  return chrome.storage.session.get<Record<K, unknown>>(keys);
}

export async function writeSession(items: Partial<SessionItems>): Promise<void> {
  await chrome.storage.session.set(items);
}
