// The settings schema (design.md "Caregiver_Panel" and "Tunable values"). The rules follow
// Requirement 13 criterion 6, so readSettings() keeps exactly the values that the
// Caregiver_Panel may save.
import { ABANDON_MS, ABANDON_RANGE_MS, CLOUD_KEY_PATTERN, HESITATION_MS, HESITATION_RANGE_MS } from './constants.ts';
import type { ModelLocation, Settings, TabSettings } from './types.ts';

export const OFFER_BUDGET_RANGE = { min: 0, max: 10 } as const;
export const TEXT_SIZE_RANGE = { min: 100, max: 200 } as const;
/** In Unicode code points. */
export const CAREGIVER_NAME_MAX = 50;
/** In Unicode code points. */
export const EMAIL_MAX = 254;
/** No spaces, exactly one @, at least one character before it, and at least one dot after it. */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]*\.[^\s@]*$/;
/** An optional leading "+", then digits, spaces, hyphens, dots, and brackets. */
export const PHONE_CHARACTERS = /^\+?[\d .()-]*$/;
export const PHONE_DIGITS = { min: 7, max: 15 } as const;

/** The values that a new install starts with (3.2, 7.2, 13.2). */
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  offerBudget: 3,
  hesitationMs: HESITATION_MS,
  abandonMs: ABANDON_MS,
  voiceOutput: false,                            // so the Ghost never starts talking unannounced
  textSize: 100,
  quietMode: false,
  modelLocation: 'on-device',
  cloudApiKey: '',
  caregiver: Object.freeze({ name: '', email: '', phone: '' }),
});

type Rule<T> = (value: unknown) => value is T;

const wholeNumberIn =
  (range: { min: number; max: number }): Rule<number> =>
  (value): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= range.min && value <= range.max;

const wholeSecondsIn =
  (range: { min: number; max: number }): Rule<number> =>
  (value): value is number =>
    wholeNumberIn(range)(value) && value % 1_000 === 0;

const isBoolean: Rule<boolean> = (value): value is boolean => typeof value === 'boolean';

const codePoints = (text: string): number => [...text].length;

const isEmptyOr =
  (test: (text: string) => boolean): Rule<string> =>
  (value): value is string =>
    typeof value === 'string' && (value === '' || test(value));

/** Whether a value is one that the Caregiver_Panel may save, for each setting but the contacts. */
export const SETTING_RULES: { readonly [K in Exclude<keyof Settings, 'caregiver'>]: Rule<Settings[K]> } = {
  offerBudget: wholeNumberIn(OFFER_BUDGET_RANGE),
  hesitationMs: wholeSecondsIn(HESITATION_RANGE_MS),
  abandonMs: wholeSecondsIn(ABANDON_RANGE_MS),
  voiceOutput: isBoolean,
  textSize: wholeNumberIn(TEXT_SIZE_RANGE),
  quietMode: isBoolean,
  modelLocation: (value): value is ModelLocation => value === 'on-device' || value === 'cloud',
  cloudApiKey: isEmptyOr((key) => CLOUD_KEY_PATTERN.test(key)),
};

/** Whether a value is one that the Caregiver_Panel may save, for each Caregiver contact detail. */
export const CAREGIVER_RULES: { readonly [K in keyof Settings['caregiver']]: Rule<string> } = {
  name: (value): value is string => typeof value === 'string' && codePoints(value) <= CAREGIVER_NAME_MAX,
  email: isEmptyOr((email) => codePoints(email) <= EMAIL_MAX && EMAIL_PATTERN.test(email)),
  phone: isEmptyOr((phone) => {
    const digits = phone.replace(/\D/g, '').length;
    return PHONE_CHARACTERS.test(phone) && digits >= PHONE_DIGITS.min && digits <= PHONE_DIGITS.max;
  }),
};

function ownField(record: unknown, key: string): unknown {
  return typeof record === 'object' && record !== null && Object.hasOwn(record, key)
    ? (record as Record<string, unknown>)[key]
    : undefined;
}

function pick<T>(record: unknown, key: string, rule: Rule<T>, fallback: T): T {
  const value = ownField(record, key);
  return rule(value) ? value : fallback;
}

/**
 * Reads stored settings. Each missing or invalid value becomes its DEFAULT_SETTINGS value,
 * so Model_Location is On_Device_Model unless the stored value is 'cloud' (7.2).
 */
export function readSettings(raw: unknown): Settings {
  const caregiver = ownField(raw, 'caregiver');
  return {
    offerBudget: pick(raw, 'offerBudget', SETTING_RULES.offerBudget, DEFAULT_SETTINGS.offerBudget),
    hesitationMs: pick(raw, 'hesitationMs', SETTING_RULES.hesitationMs, DEFAULT_SETTINGS.hesitationMs),
    abandonMs: pick(raw, 'abandonMs', SETTING_RULES.abandonMs, DEFAULT_SETTINGS.abandonMs),
    voiceOutput: pick(raw, 'voiceOutput', SETTING_RULES.voiceOutput, DEFAULT_SETTINGS.voiceOutput),
    textSize: pick(raw, 'textSize', SETTING_RULES.textSize, DEFAULT_SETTINGS.textSize),
    quietMode: pick(raw, 'quietMode', SETTING_RULES.quietMode, DEFAULT_SETTINGS.quietMode),
    modelLocation: pick(raw, 'modelLocation', SETTING_RULES.modelLocation, DEFAULT_SETTINGS.modelLocation),
    cloudApiKey: pick(raw, 'cloudApiKey', SETTING_RULES.cloudApiKey, DEFAULT_SETTINGS.cloudApiKey),
    caregiver: {
      name: pick(caregiver, 'name', CAREGIVER_RULES.name, DEFAULT_SETTINGS.caregiver.name),
      email: pick(caregiver, 'email', CAREGIVER_RULES.email, DEFAULT_SETTINGS.caregiver.email),
      phone: pick(caregiver, 'phone', CAREGIVER_RULES.phone, DEFAULT_SETTINGS.caregiver.phone),
    },
  };
}

/**
 * The settings that tabs receive: no Cloud_Model API key and no Caregiver contact details
 * (13.4), plus the current Summon shortcut, which the service worker reads with
 * chrome.commands.getAll(). Fields are copied one by one, so a new secret field never
 * reaches a tab by accident.
 */
export function toTabSettings(settings: Settings, summonShortcut: string): TabSettings {
  return {
    offerBudget: settings.offerBudget,
    hesitationMs: settings.hesitationMs,
    abandonMs: settings.abandonMs,
    voiceOutput: settings.voiceOutput,
    textSize: settings.textSize,
    quietMode: settings.quietMode,
    modelLocation: settings.modelLocation,
    summonShortcut,
  };
}
