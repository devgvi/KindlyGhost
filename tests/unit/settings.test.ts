// Checks the settings schema (design.md "Caregiver_Panel"). Criteria: 3.2, 7.2, 13.2, 13.4, 13.6, 13.7.
import { describe, expect, it } from 'vitest';
import { FIELD_MESSAGES, TRUSTED_SITE_MESSAGES } from '../../src/panel/text.ts';
import { ABANDON_RANGE_MS, HESITATION_RANGE_MS } from '../../src/shared/constants.ts';
import {
  CAREGIVER_NAME_MAX,
  DEFAULT_SETTINGS,
  isTrustedHost,
  OFFER_BUDGET_RANGE,
  PHONE_DIGITS,
  readSettings,
  TEXT_SIZE_RANGE,
  TRUSTED_SITES_MAX,
  toTabSettings,
  validateSetting,
} from '../../src/shared/settings.ts';
import type { Settings } from '../../src/shared/types.ts';

const VALID: Settings = {
  offerBudget: 5,
  hesitationMs: 60_000,
  abandonMs: 300_000,
  voiceOutput: true,
  localVoiceFallback: true,
  textSize: 150,
  quietMode: true,
  modelLocation: 'cloud',
  cloudApiKey: `AIza${'a'.repeat(35)}`,
  caregiver: { name: 'Sam', email: 'sam@example.com', phone: '+44 (20) 7946-0958' },
  trustedSites: ['mybank.com'],
  talkToMe: true,
  cornerGhost: 'bottom-left',
  welcomeDone: true,
  myDetails: { fullName: 'Sam Lee', street: '1 High Street', city: 'Leeds', postcode: 'LS1 1AA', phone: '020 7946 0958', email: 'sam@example.com' },
};

it('starts with the install defaults (3.2, 7.2, 13.2)', () => {
  expect(DEFAULT_SETTINGS).toEqual({
    offerBudget: 3,
    hesitationMs: 45_000,
    abandonMs: 120_000,
    voiceOutput: false,
    localVoiceFallback: false,
    textSize: 100,
    quietMode: false,
    modelLocation: 'on-device',
    cloudApiKey: '',
    caregiver: { name: '', email: '', phone: '' },
    trustedSites: [],
    talkToMe: false,
    cornerGhost: 'bottom-right',
    welcomeDone: false,
    myDetails: { fullName: '', street: '', city: '', postcode: '', phone: '', email: '' },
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
    ['cornerGhost', 'top-left'],
    ['textSize', 99],
    ['textSize', 201],
    ['textSize', 150.5],
    ['modelLocation', 'online'],
    ['modelLocation', null],
    ['cloudApiKey', 'not-a-key'],
    ['cloudApiKey', 'a'.repeat(29)],
    ['cloudApiKey', `AIza ${'a'.repeat(34)}`],
  ])('replaces the invalid value %s = %j with its default and keeps the rest (13.6)', (key, value) => {
    const expected = { ...VALID, [key]: DEFAULT_SETTINGS[key as keyof Settings] };
    expect(readSettings({ ...VALID, [key]: value })).toEqual(expected);
  });

  it('fills a missing cornerGhost with the bottom right when an update finds settings saved before it existed (task 27.1)', () => {
    const saved: Partial<Settings> = { ...VALID };
    delete saved.cornerGhost;
    expect(readSettings(saved).cornerGhost).toBe('bottom-right');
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
      localVoiceFallback: true,
      textSize: 150,
      quietMode: true,
      modelLocation: 'cloud',
      trustedSites: ['mybank.com'],
      talkToMe: true,
      cornerGhost: 'bottom-left',
      summonShortcut: 'Alt+Shift+H',
    });
  });
});

describe('validateSetting', () => {
  it.each([
    ['offerBudget', ' 0 ', 0],
    ['offerBudget', '10', 10],
    ['textSize', '200', 200],
    ['hesitationMs', '15', 15_000],
    ['abandonMs', ' 900', 900_000],
    ['quietMode', true, true],
    ['cornerGhost', 'off', 'off'],
    ['cornerGhost', 'bottom-left', 'bottom-left'],
    ['name', '  Sam  ', 'Sam'],
    ['email', ' sam@example.com ', 'sam@example.com'],
    ['phone', ' +44 (20) 7946-0958 ', '+44 (20) 7946-0958'],
    ['phone', '   ', ''],
  ] as const)('accepts %s = %j as %j, after trimming (13.6)', (key, input, value) => {
    expect(validateSetting(key, input)).toEqual({ ok: true, value });
  });

  it.each([
    ['offerBudget', '11'],
    ['offerBudget', '2.5'],
    ['offerBudget', ''],
    ['textSize', '99'],
    ['hesitationMs', '14'],
    ['hesitationMs', '301'],
    ['abandonMs', '1e3'],
    ['voiceOutput', 'on'],
    ['cornerGhost', 'top-left'],
    ['name', 'x'.repeat(51)],
    ['email', 'sam@example'],
    ['phone', '123456'],
    ['cloudApiKey', 'short-key'],
    ['cloudApiKey', ''],
  ] as const)('rejects %s = %j with its message (13.5)', (key, input) => {
    expect(validateSetting(key, input)).toEqual({ ok: false, message: FIELD_MESSAGES[key] });
  });

  it('gives messages that state the allowed ranges', () => {
    expect(FIELD_MESSAGES.offerBudget).toContain(`${OFFER_BUDGET_RANGE.min} to ${OFFER_BUDGET_RANGE.max}`);
    expect(FIELD_MESSAGES.textSize).toContain(`${TEXT_SIZE_RANGE.min} to ${TEXT_SIZE_RANGE.max}`);
    expect(FIELD_MESSAGES.hesitationMs).toContain(`${HESITATION_RANGE_MS.min / 1_000} to ${HESITATION_RANGE_MS.max / 1_000}`);
    expect(FIELD_MESSAGES.abandonMs).toContain(`${ABANDON_RANGE_MS.min / 1_000} to ${ABANDON_RANGE_MS.max / 1_000}`);
    expect(FIELD_MESSAGES.name).toContain(String(CAREGIVER_NAME_MAX));
    expect(FIELD_MESSAGES.phone).toContain(`${PHONE_DIGITS.min} to ${PHONE_DIGITS.max}`);
  });
});

// Gemini keys come in more than one format (tasks.md 22.2). The panel check and the stored-settings rule must agree.
describe('Gemini key formats', () => {
  const NEW_KEY = `AQ.${'Ab-_9.'.repeat(8)}xyz`;   // 54 characters with ".", "-", and "_"
  const OLD_KEY = `AIza${'Sy-_B'.repeat(7)}`;      // 39 characters
  const stored = (key: string): string => readSettings({ ...VALID, cloudApiKey: key }).cloudApiKey;

  it.each([
    [NEW_KEY, NEW_KEY],
    [OLD_KEY, OLD_KEY],
    [`  ${OLD_KEY}  `, OLD_KEY],
    [`${NEW_KEY}\n`, NEW_KEY],
  ])('accepts %j as %j, and the saved key reads back', (input, value) => {
    expect(NEW_KEY).toHaveLength(54);
    expect(OLD_KEY).toHaveLength(39);
    expect(validateSetting('cloudApiKey', input)).toEqual({ ok: true, value });
    expect(stored(value)).toBe(value);
  });

  it.each([
    [`AQ.${'a'.repeat(20)} ${'a'.repeat(20)}`],
    [`AIza${'a'.repeat(25)}`],                           // 29 characters
  ])('rejects %j, and the stored rule drops it', (input) => {
    expect(validateSetting('cloudApiKey', input)).toEqual({ ok: false, message: FIELD_MESSAGES.cloudApiKey });
    expect(stored(input)).toBe('');
  });
});

// Criteria: 8.2, 13.1, 13.5, 13.6 (tasks.md 17.4).
describe('trusted websites', () => {
  it('accepts a website name, after trimming, lowercasing, and removing a scheme and a trailing slash', () => {
    expect(validateSetting('trustedSite', '  https://MyBank.com/  ')).toEqual({ ok: true, value: 'mybank.com' });
    expect(validateSetting('trustedSite', 'http://shop.example.co.uk')).toEqual({ ok: true, value: 'shop.example.co.uk' });
  });

  it('rejects paths, spaces, IP addresses, single words, and empty text with the example message', () => {
    for (const input of ['mybank.com/login', 'my bank.com', '192.168.1.1', 'localhost', '', 'https://']) {
      expect(validateSetting('trustedSite', input)).toEqual({ ok: false, message: FIELD_MESSAGES.trustedSite });
    }
    expect(FIELD_MESSAGES.trustedSite).toContain('mybank.com');
  });

  it('rejects a duplicate and a list that is full', () => {
    expect(validateSetting('trustedSite', 'MyBank.com', ['mybank.com'])).toEqual({ ok: false, message: TRUSTED_SITE_MESSAGES.duplicate });
    const full = Array.from({ length: TRUSTED_SITES_MAX }, (_, i) => `site${i}.com`);
    expect(validateSetting('trustedSite', 'new.com', full)).toEqual({ ok: false, message: TRUSTED_SITE_MESSAGES.full });
  });

  it('defaults to no websites, and matches a host with its subdomains but not a longer name', () => {
    expect(readSettings({}).trustedSites).toEqual([]);
    expect(readSettings({ trustedSites: ['mybank.com'] }).trustedSites).toEqual(['mybank.com']);
    expect(isTrustedHost('login.mybank.com', ['mybank.com'])).toBe(true);
    expect(isTrustedHost('evilmybank.com', ['mybank.com'])).toBe(false);
  });
});
