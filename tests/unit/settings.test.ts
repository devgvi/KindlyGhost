// Checks the settings schema (design.md "Caregiver_Panel"). Criteria: 3.2, 7.2, 13.2, 13.4, 13.6, 13.7.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, readSettings, toTabSettings } from '../../src/shared/settings.ts';
import type { Settings } from '../../src/shared/types.ts';

const VALID: Settings = {
  offerBudget: 5,
  hesitationMs: 60_000,
  abandonMs: 300_000,
  voiceOutput: true,
  textSize: 150,
  quietMode: true,
  modelLocation: 'cloud',
  cloudApiKey: `AIza${'a'.repeat(35)}`,
  caregiver: { name: 'Sam', email: 'sam@example.com', phone: '+44 (20) 7946-0958' },
};

it('starts with the install defaults (3.2, 7.2, 13.2)', () => {
  expect(DEFAULT_SETTINGS).toEqual({
    offerBudget: 3,
    hesitationMs: 45_000,
    abandonMs: 120_000,
    voiceOutput: false,
    textSize: 100,
    quietMode: false,
    modelLocation: 'on-device',
    cloudApiKey: '',
    caregiver: { name: '', email: '', phone: '' },
  });
});

describe('readSettings', () => {
  it.each([undefined, null, 'settings', 42, [], [VALID]])('gives DEFAULT_SETTINGS for %j', (raw) => {
    expect(readSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps every valid value (13.7)', () => {
    expect(readSettings(VALID)).toEqual(VALID);
  });

  it.each([
    ['offerBudget', 0],
    ['offerBudget', 10],
    ['hesitationMs', 15_000],
    ['hesitationMs', 300_000],
    ['abandonMs', 30_000],
    ['abandonMs', 900_000],
    ['textSize', 100],
    ['textSize', 200],
    ['modelLocation', 'on-device'],
    ['cloudApiKey', ''],
  ])('keeps the boundary value %s = %j (13.6)', (key, value) => {
    expect(readSettings({ ...VALID, [key]: value })).toEqual({ ...VALID, [key]: value });
  });

  it.each([
    ['offerBudget', -1],
    ['offerBudget', 11],
    ['offerBudget', 2.5],
    ['offerBudget', '3'],
    ['hesitationMs', 14_000],
    ['hesitationMs', 301_000],
    ['hesitationMs', 15_500],
    ['abandonMs', 29_000],
    ['abandonMs', 901_000],
    ['voiceOutput', 'yes'],
    ['quietMode', 1],
    ['textSize', 99],
    ['textSize', 201],
    ['textSize', 150.5],
    ['modelLocation', 'online'],
    ['modelLocation', null],
    ['cloudApiKey', 'not-a-key'],
    ['cloudApiKey', `AIza${'a'.repeat(34)}`],
  ])('replaces the invalid value %s = %j with its default and keeps the rest (13.6)', (key, value) => {
    const expected = { ...VALID, [key]: DEFAULT_SETTINGS[key as keyof Settings] };
    expect(readSettings({ ...VALID, [key]: value })).toEqual(expected);
  });

  it('uses On_Device_Model when no Model_Location is saved (7.2)', () => {
    const saved: Partial<Settings> = { ...VALID };
    delete saved.modelLocation;
    expect(readSettings(saved).modelLocation).toBe('on-device');
  });

  it.each([
    ['name', 'x'.repeat(50)],
    ['name', '😀'.repeat(50)],
    ['email', `${'a'.repeat(242)}@example.com`],
    ['email', ''],
    ['phone', '1234567'],
    ['phone', '123456789012345'],
    ['phone', '+1 (800) 555.0199'],
    ['phone', ''],
  ])('keeps the valid contact detail %s = %j (13.6)', (key, value) => {
    const caregiver = { ...VALID.caregiver, [key]: value };
    expect(readSettings({ ...VALID, caregiver }).caregiver).toEqual(caregiver);
  });

  it.each([
    ['name', 'x'.repeat(51)],
    ['name', 42],
    ['email', `${'a'.repeat(243)}@example.com`],
    ['email', 'sam@example'],
    ['email', 'sam smith@example.com'],
    ['email', 'sam@@example.com'],
    ['email', '@example.com'],
    ['phone', '123456'],
    ['phone', '1234567890123456'],
    ['phone', '12+34567'],
    ['phone', '555-0199 ext 2'],
  ])('replaces the invalid contact detail %s = %j with an empty value (13.6)', (key, value) => {
    const caregiver = { ...VALID.caregiver, [key]: value };
    expect(readSettings({ ...VALID, caregiver }).caregiver).toEqual({ ...VALID.caregiver, [key]: '' });
  });

  it('fills each missing contact detail on its own', () => {
    expect(readSettings({ ...VALID, caregiver: { name: 'Sam' } }).caregiver).toEqual({ name: 'Sam', email: '', phone: '' });
  });

  it('ignores values that come from a prototype instead of the stored object', () => {
    expect(readSettings(Object.create({ offerBudget: 7 }) as unknown).offerBudget).toBe(3);
  });

  it('returns a copy that callers can change without changing DEFAULT_SETTINGS', () => {
    const settings = readSettings(undefined);
    settings.caregiver.name = 'Changed';
    expect(DEFAULT_SETTINGS.caregiver.name).toBe('');
  });
});

describe('toTabSettings', () => {
  it('leaves out the API key and the contacts, and adds the Summon shortcut (13.4)', () => {
    const tab = toTabSettings(VALID, 'Alt+Shift+H');
    expect(tab).toEqual({
      offerBudget: 5,
      hesitationMs: 60_000,
      abandonMs: 300_000,
      voiceOutput: true,
      textSize: 150,
      quietMode: true,
      modelLocation: 'cloud',
      summonShortcut: 'Alt+Shift+H',
    });
  });
});
