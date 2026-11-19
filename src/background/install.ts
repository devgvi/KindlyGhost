// runtime.onInstalled (design.md "Storage keys"): DEFAULT_SETTINGS on install, and on an
// update the schema migrations followed by any missing setting keys (13.2, 13.7).
import { SCHEMA_VERSION } from '../shared/constants.ts';
import { DEFAULT_SETTINGS } from '../shared/settings.ts';
import { writeLocal } from './storage.ts';

/** Upgrades the stored items from one schema version to the next and returns the items to save. */
export type Migration = (stored: Readonly<Record<string, unknown>>) => Record<string, unknown>;

/** MIGRATIONS[v] upgrades schema version v to v + 1. There are none yet, as SCHEMA_VERSION is 1. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

/**
 * Runs each migration from the stored schema version up to the target, in order. Returns
 * the items to save, including the new schemaVersion, or null when there is nothing to
 * do. A stored version above the target, after a downgrade, is left alone. A missing or
 * damaged version counts as 1, the first schema. Items are only ever set, never removed,
 * so no migration can delete settings or the Warning_History.
 */
export function migrate(
  stored: Readonly<Record<string, unknown>>,
  target: number,
  migrations: Readonly<Record<number, Migration>>,
): Record<string, unknown> | null {
  const raw = stored.schemaVersion;
  const from = typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : 1;
  if (from > target || (from === target && raw === target)) return null;
  let current: Record<string, unknown> = { ...stored };
  const changes: Record<string, unknown> = {};
  for (let version = from; version < target; version++) {
    const migration = migrations[version];
    if (!migration) throw new Error(`No migration from schema version ${version}`);
    const result = migration(current);
    current = { ...current, ...result };
    Object.assign(changes, result);
  }
  return { ...changes, schemaVersion: target };
}

/**
 * Adds every DEFAULT_SETTINGS key that the stored settings lack, keeping each stored value
 * as it is, even an invalid one, which readSettings() replaces when it reads it. Returns
 * null when no key is missing.
 */
export function fillMissingSettings(stored: unknown): Record<string, unknown> | null {
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return { ...DEFAULT_SETTINGS };
  const settings: Record<string, unknown> = { ...stored };
  let changed = false;
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (!Object.hasOwn(settings, key)) {
      settings[key] = key === 'caregiver' ? { ...DEFAULT_SETTINGS.caregiver } : Array.isArray(value) ? [...value] : value;
      changed = true;
    }
  }
  const caregiver = settings.caregiver;
  if (typeof caregiver === 'object' && caregiver !== null && !Array.isArray(caregiver)) {
    const filled: Record<string, unknown> = { ...caregiver };
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS.caregiver)) {
      if (!Object.hasOwn(filled, key)) {
        filled[key] = value;
        changed = true;
      }
    }
    settings.caregiver = filled;
  }
  return changed ? settings : null;
}

export async function handleInstalled(details: chrome.runtime.InstalledDetails): Promise<void> {
  if (details.reason === 'install') {
    await writeLocal({ settings: { ...DEFAULT_SETTINGS }, schemaVersion: SCHEMA_VERSION });
    return;
  }
  if (details.reason !== 'update') return;
  const stored = await chrome.storage.local.get(null);
  if (typeof stored.schemaVersion === 'number' && stored.schemaVersion > SCHEMA_VERSION) return;
  const changes = migrate(stored, SCHEMA_VERSION, MIGRATIONS) ?? {};
  const settings = fillMissingSettings('settings' in changes ? changes.settings : stored.settings);
  if (settings) changes.settings = settings;
  if (Object.keys(changes).length > 0) await chrome.storage.local.set(changes);
}
