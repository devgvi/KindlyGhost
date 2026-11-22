// Checks runtime.onInstalled and the schema migrations (design.md "Storage keys"). Criteria: 13.2, 13.7.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleInstalled, migrate, type Migration } from '../../src/background/install.ts';
import { SCHEMA_VERSION } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

let fake: ChromeFake;
const update: chrome.runtime.InstalledDetails = { reason: 'update', previousVersion: '0.1.0' };

beforeEach(() => {
  fake = installChromeFake();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('handleInstalled', () => {
  it('writes DEFAULT_SETTINGS and the schema version on install (13.2)', async () => {
    await handleInstalled({ reason: 'install' });
    expect(await fake.storage.local.get(null)).toEqual({ settings: DEFAULT_SETTINGS, schemaVersion: SCHEMA_VERSION });
  });

  it('keeps every saved value on update and adds only the missing keys (13.7)', async () => {
    const saved = { offerBudget: 7, voiceOutput: true, caregiver: { name: 'Sam', email: 'sam@example.com' } };
    const history = [{ id: 'a1', shownAt: 1, domain: 'paypa1.com', type: 'lookalike-site', text: 'Warning text' }];
    await fake.storage.local.set({ settings: saved, schemaVersion: SCHEMA_VERSION, warningHistory: history });
    await handleInstalled(update);
    const stored = await fake.storage.local.get(null);
    expect(stored.settings).toEqual({
      ...DEFAULT_SETTINGS,
      welcomeDone: true,
      offerBudget: 7,
      voiceOutput: true,
      caregiver: { name: 'Sam', email: 'sam@example.com', phone: '' },
    });
    expect(stored.warningHistory).toEqual(history);
  });

  it('fills a missing cornerGhost with the bottom right on update, and keeps a saved one (task 27.1)', async () => {
    await fake.storage.local.set({ settings: { offerBudget: 7 }, schemaVersion: SCHEMA_VERSION });
    await handleInstalled(update);
    expect(((await fake.storage.local.get('settings')).settings as { cornerGhost: string }).cornerGhost).toBe('bottom-right');
    await fake.storage.local.set({ settings: { cornerGhost: 'off' } });
    await handleInstalled(update);
    expect(((await fake.storage.local.get('settings')).settings as { cornerGhost: string }).cornerGhost).toBe('off');
  });
  it('opens the settings page with the welcome on install only, and sets welcomeDone on update (task 27.3)', async () => {
    await handleInstalled({ reason: 'install' });
    expect(fake.tabs.created).toEqual(['chrome-extension://kindly-ghost-test/panel/index.html?welcome=1']);
    expect(((await fake.storage.local.get('settings')).settings as { welcomeDone: boolean }).welcomeDone).toBe(false);
    await handleInstalled(update);
    await handleInstalled({ reason: 'chrome_update' });
    expect(fake.tabs.created).toHaveLength(1);
    expect(((await fake.storage.local.get('settings')).settings as { welcomeDone: boolean }).welcomeDone).toBe(false);   // a saved value stays
    await fake.storage.local.set({ settings: { offerBudget: 7 }, schemaVersion: SCHEMA_VERSION });
    await handleInstalled(update);
    expect(((await fake.storage.local.get('settings')).settings as { welcomeDone: boolean }).welcomeDone).toBe(true);
    expect(fake.tabs.created).toHaveLength(1);
  });

  it('keeps a saved invalid value on update, for readSettings() to replace when it reads it', async () => {
    await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, offerBudget: 99 }, schemaVersion: SCHEMA_VERSION });
    await handleInstalled(update);
    expect((await fake.storage.local.get('settings')).settings).toEqual({ ...DEFAULT_SETTINGS, offerBudget: 99 });
  });

  it('writes DEFAULT_SETTINGS and the schema version on update when neither is saved', async () => {
    await handleInstalled(update);
    expect(await fake.storage.local.get(null)).toEqual({ settings: { ...DEFAULT_SETTINGS, welcomeDone: true }, schemaVersion: SCHEMA_VERSION });
  });

  it('leaves storage alone after a downgrade', async () => {
    const stored = { settings: { offerBudget: 7 }, schemaVersion: SCHEMA_VERSION + 1 };
    await fake.storage.local.set(stored);
    await handleInstalled(update);
    expect(await fake.storage.local.get(null)).toEqual(stored);
  });

  it('does nothing when Chrome itself updates', async () => {
    await handleInstalled({ reason: 'chrome_update' });
    expect(await fake.storage.local.get(null)).toEqual({});
  });
});

describe('migrate', () => {
  let calls: number[] = [];
  const addStep =
    (version: number): Migration =>
    (stored) => {
      calls.push(version);
      return { steps: [...((stored.steps as number[] | undefined) ?? []), version] };
    };
  const migrations = { 1: addStep(1), 2: addStep(2) };

  beforeEach(() => {
    calls = [];
  });

  it('runs each migration from the stored version up to the target, in order', () => {
    expect(migrate({ schemaVersion: 1 }, 3, migrations)).toEqual({ steps: [1, 2], schemaVersion: 3 });
    expect(calls).toEqual([1, 2]);
  });

  it('starts from the stored version', () => {
    expect(migrate({ schemaVersion: 2, steps: [1] }, 3, migrations)).toEqual({ steps: [1, 2], schemaVersion: 3 });
    expect(calls).toEqual([2]);
  });

  it.each([undefined, 'one', 0, 1.5])('treats the stored version %j as version 1', (schemaVersion) => {
    migrate({ schemaVersion }, 3, migrations);
    expect(calls).toEqual([1, 2]);
  });

  it('returns nothing to save when the stored version is current, or newer after a downgrade', () => {
    expect(migrate({ schemaVersion: 3 }, 3, migrations)).toBeNull();
    expect(migrate({ schemaVersion: 4 }, 3, migrations)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('fails when a migration is missing, instead of skipping a step', () => {
    expect(() => migrate({ schemaVersion: 1 }, 2, {})).toThrow('No migration from schema version 1');
  });
});
