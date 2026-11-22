// The settings schema (design.md "Caregiver_Panel" and "Tunable values"). The rules follow
// Requirement 13 criterion 6, so readSettings() keeps exactly the values that the
// Caregiver_Panel may save.
import { FIELD_MESSAGES, TRUSTED_SITE_MESSAGES } from '../panel/text.ts';
import { ABANDON_MS, ABANDON_RANGE_MS, CLOUD_KEY_PATTERN, HESITATION_MS, HESITATION_RANGE_MS } from './constants.ts';
import type { CornerGhost, ModelLocation, MyDetails, Settings, TabSettings } from './types.ts';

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
/** In Unicode code points, for each of the User's own details (task 27.6). */
export const MY_DETAIL_MAX = 100;
export const TRUSTED_SITES_MAX = 50;
/** A website name: two or more labels of letters, digits, and hyphens, and a last label of at least two characters with a letter. No IP addresses. */
export const TRUSTED_SITE_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Trims, lowercases, and strips a leading http:// or https:// and one trailing slash (17.4). */
export function normalizeTrustedSite(input: string): string {
  return input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** Whether a host is a trusted website or one of its subdomains (17.4). */
export function isTrustedHost(hostname: string, trustedSites: readonly string[]): boolean {
  return trustedSites.some((site) => hostname === site || hostname.endsWith(`.${site}`));
}

/** The values that a new install starts with (3.2, 7.2, 13.2). */
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  offerBudget: 3,
  hesitationMs: HESITATION_MS,
  abandonMs: ABANDON_MS,
  voiceOutput: false,                            // so the Ghost never starts talking unannounced
  localVoiceFallback: false,                     // the computer's voice sounds robotic, so it reads only when asked (task 24.6)
  textSize: 100,
  quietMode: false,
  modelLocation: 'on-device',
  cloudApiKey: '',
  caregiver: Object.freeze({ name: '', email: '', phone: '' }),
  myDetails: Object.freeze({ fullName: '', street: '', city: '', postcode: '', phone: '', email: '' }),   // for the copy card, kept on this computer (task 27.6)
  trustedSites: [],
  talkToMe: false,                               // no microphone until the Caregiver turns it on (12.9)
  cornerGhost: 'bottom-right',                   // the small Ghost button, there for a User who wants help at any time (task 27.1)
  welcomeDone: false,                            // a new install is greeted once; an update fills true, so nobody is greeted late (task 27.3)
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
export const SETTING_RULES: { readonly [K in Exclude<keyof Settings, 'caregiver' | 'myDetails'>]: Rule<Settings[K]> } = {
  offerBudget: wholeNumberIn(OFFER_BUDGET_RANGE),
  hesitationMs: wholeSecondsIn(HESITATION_RANGE_MS),
  abandonMs: wholeSecondsIn(ABANDON_RANGE_MS),
  voiceOutput: isBoolean,
  localVoiceFallback: isBoolean,
  textSize: wholeNumberIn(TEXT_SIZE_RANGE),
  quietMode: isBoolean,
  modelLocation: (value): value is ModelLocation => value === 'on-device' || value === 'cloud',
  cloudApiKey: isEmptyOr((key) => CLOUD_KEY_PATTERN.test(key)),
  trustedSites: (value): value is string[] =>
    Array.isArray(value) &&
    value.length <= TRUSTED_SITES_MAX &&
    value.every((site) => typeof site === 'string' && TRUSTED_SITE_PATTERN.test(site)) &&
    new Set(value).size === value.length,
  talkToMe: isBoolean,
  cornerGhost: (value): value is CornerGhost => value === 'bottom-right' || value === 'bottom-left' || value === 'off',
  welcomeDone: isBoolean,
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

/** Whether a value is one that the Caregiver_Panel may save, for each of the User's own details. Phone and email use the contact rules. */
const upToDetailMax: Rule<string> = (value): value is string => typeof value === 'string' && codePoints(value) <= MY_DETAIL_MAX;
export const MY_DETAIL_RULES: { readonly [K in keyof MyDetails]: Rule<string> } = {
  fullName: upToDetailMax,
  street: upToDetailMax,
  city: upToDetailMax,
  postcode: upToDetailMax,
  phone: (value): value is string => CAREGIVER_RULES.phone(value) && upToDetailMax(value),
  email: (value): value is string => CAREGIVER_RULES.email(value) && upToDetailMax(value),
};

/** The settings control key of each of the User's own details. */
export const MY_DETAIL_KEYS = {
  fullName: 'myFullName',
  street: 'myStreet',
  city: 'myCity',
  postcode: 'myPostcode',
  phone: 'myPhone',
  email: 'myEmail',
} as const;
export type MyDetailKey = (typeof MY_DETAIL_KEYS)[keyof typeof MY_DETAIL_KEYS];
/** The kind of detail that each of the panel's detail keys stands for. */
export const DETAIL_OF_KEY = Object.fromEntries(Object.entries(MY_DETAIL_KEYS).map(([kind, key]) => [key, kind])) as Record<MyDetailKey, keyof MyDetails>;
export const isMyDetailKey = (key: string): key is MyDetailKey => Object.hasOwn(DETAIL_OF_KEY, key);

/** The settings that the Caregiver_Panel shows, with the Caregiver contact details by their own names. */
export interface PanelValues {
  offerBudget: number;
  hesitationMs: number;
  abandonMs: number;
  voiceOutput: boolean;
  localVoiceFallback: boolean;
  textSize: number;
  quietMode: boolean;
  cornerGhost: CornerGhost;
  name: string;
  email: string;
  phone: string;
  myFullName: string;                            // the User's own details, each trimmed (task 27.6)
  myStreet: string;
  myCity: string;
  myPostcode: string;
  myPhone: string;
  myEmail: string;
  trustedSite: string;                           // one website name, normalized, to add to trustedSites
  cloudApiKey: string;                           // a key to save, trimmed; Remove saves '' without this check
}
export type PanelKey = keyof PanelValues;

/** A checked value, or the Plain_Language message that names the setting and its allowed values. */
export type Check<T> = { ok: true; value: T } | { ok: false; message: string };

/** A whole number typed as digits only, after trimming, or NaN. */
function wholeNumberOf(input: unknown): number {
  const text = typeof input === 'string' ? input.trim() : '';
  return /^\d{1,7}$/.test(text) ? Number(text) : Number.NaN;
}

/** The value that the Caregiver_Panel may save for a control's input, in the stored unit. */
function parsePanelValue(key: PanelKey, input: unknown): PanelValues[PanelKey] | undefined {
  switch (key) {
    case 'voiceOutput':
    case 'localVoiceFallback':
    case 'quietMode':
      return SETTING_RULES[key](input) ? input : undefined;
    case 'cornerGhost':
      return SETTING_RULES.cornerGhost(input) ? input : undefined;
    case 'offerBudget':
    case 'textSize': {
      const value = wholeNumberOf(input);
      return SETTING_RULES[key](value) ? value : undefined;
    }
    case 'hesitationMs':
    case 'abandonMs': {
      const value = wholeNumberOf(input) * 1_000;   // typed in whole seconds
      return SETTING_RULES[key](value) ? value : undefined;
    }
    case 'name':
    case 'email':
    case 'phone': {
      const value = typeof input === 'string' ? input.trim() : input;
      return CAREGIVER_RULES[key](value) ? value : undefined;
    }
    case 'myFullName':
    case 'myStreet':
    case 'myCity':
    case 'myPostcode':
    case 'myPhone':
    case 'myEmail': {
      const value = typeof input === 'string' ? input.trim() : input;
      return MY_DETAIL_RULES[DETAIL_OF_KEY[key]](value) ? (value as string) : undefined;
    }
    case 'trustedSite': {
      if (typeof input !== 'string') return undefined;
      const site = normalizeTrustedSite(input);
      return TRUSTED_SITE_PATTERN.test(site) ? site : undefined;
    }
    case 'cloudApiKey': {
      const key = typeof input === 'string' ? input.trim() : '';
      return CLOUD_KEY_PATTERN.test(key) ? key : undefined;
    }
  }
}

/**
 * Checks what the Caregiver_Panel's control for a setting holds (13.5, 13.6). Text is trimmed
 * first, numbers are whole numbers typed as digits, and the two times are typed in whole seconds
 * and come back in ms. A rejected value gets the setting's message from src/panel/text.ts.
 */
export function validateSetting<K extends PanelKey>(key: K, input: unknown, trustedSites: readonly string[] = []): Check<PanelValues[K]> {
  const value = parsePanelValue(key, input);
  if (value === undefined) return { ok: false, message: FIELD_MESSAGES[key] };
  if (key === 'trustedSite') {
    // The list checks come after the format check (17.4): a duplicate, then a full list.
    if (trustedSites.includes(value as string)) return { ok: false, message: TRUSTED_SITE_MESSAGES.duplicate };
    if (trustedSites.length >= TRUSTED_SITES_MAX) return { ok: false, message: TRUSTED_SITE_MESSAGES.full };
  }
  return { ok: true, value: value as PanelValues[K] };
}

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
  const details = ownField(raw, 'myDetails');
  return {
    offerBudget: pick(raw, 'offerBudget', SETTING_RULES.offerBudget, DEFAULT_SETTINGS.offerBudget),
    hesitationMs: pick(raw, 'hesitationMs', SETTING_RULES.hesitationMs, DEFAULT_SETTINGS.hesitationMs),
    abandonMs: pick(raw, 'abandonMs', SETTING_RULES.abandonMs, DEFAULT_SETTINGS.abandonMs),
    voiceOutput: pick(raw, 'voiceOutput', SETTING_RULES.voiceOutput, DEFAULT_SETTINGS.voiceOutput),
    localVoiceFallback: pick(raw, 'localVoiceFallback', SETTING_RULES.localVoiceFallback, DEFAULT_SETTINGS.localVoiceFallback),
    textSize: pick(raw, 'textSize', SETTING_RULES.textSize, DEFAULT_SETTINGS.textSize),
    quietMode: pick(raw, 'quietMode', SETTING_RULES.quietMode, DEFAULT_SETTINGS.quietMode),
    modelLocation: pick(raw, 'modelLocation', SETTING_RULES.modelLocation, DEFAULT_SETTINGS.modelLocation),
    cloudApiKey: pick(raw, 'cloudApiKey', SETTING_RULES.cloudApiKey, DEFAULT_SETTINGS.cloudApiKey),
    caregiver: {
      name: pick(caregiver, 'name', CAREGIVER_RULES.name, DEFAULT_SETTINGS.caregiver.name),
      email: pick(caregiver, 'email', CAREGIVER_RULES.email, DEFAULT_SETTINGS.caregiver.email),
      phone: pick(caregiver, 'phone', CAREGIVER_RULES.phone, DEFAULT_SETTINGS.caregiver.phone),
    },
    trustedSites: pick(raw, 'trustedSites', SETTING_RULES.trustedSites, []),
    talkToMe: pick(raw, 'talkToMe', SETTING_RULES.talkToMe, DEFAULT_SETTINGS.talkToMe),
    cornerGhost: pick(raw, 'cornerGhost', SETTING_RULES.cornerGhost, DEFAULT_SETTINGS.cornerGhost),
    welcomeDone: pick(raw, 'welcomeDone', SETTING_RULES.welcomeDone, DEFAULT_SETTINGS.welcomeDone),
    myDetails: {
      fullName: pick(details, 'fullName', MY_DETAIL_RULES.fullName, DEFAULT_SETTINGS.myDetails.fullName),
      street: pick(details, 'street', MY_DETAIL_RULES.street, DEFAULT_SETTINGS.myDetails.street),
      city: pick(details, 'city', MY_DETAIL_RULES.city, DEFAULT_SETTINGS.myDetails.city),
      postcode: pick(details, 'postcode', MY_DETAIL_RULES.postcode, DEFAULT_SETTINGS.myDetails.postcode),
      phone: pick(details, 'phone', MY_DETAIL_RULES.phone, DEFAULT_SETTINGS.myDetails.phone),
      email: pick(details, 'email', MY_DETAIL_RULES.email, DEFAULT_SETTINGS.myDetails.email),
    },
  };
}

/**
 * Whether the microphone button may show (task 23.2): "Talk to me" is on and Gemini is chosen.
 * The service worker also needs a saved key before it records.
 */
export function talkToMeOn(settings: Pick<Settings, 'talkToMe' | 'modelLocation'>): boolean {
  return settings.talkToMe && settings.modelLocation === 'cloud';
}
/**
 * The settings that tabs receive: no Cloud_Model API key and no Caregiver contact details
 * (13.4), no details of the User's own (task 27.6), plus the current Summon shortcut, which the service worker reads with
 * chrome.commands.getAll(). Fields are copied one by one, so a new secret field never
 * reaches a tab by accident.
 */
export function toTabSettings(settings: Settings, summonShortcut: string): TabSettings {
  return {
    offerBudget: settings.offerBudget,
    hesitationMs: settings.hesitationMs,
    abandonMs: settings.abandonMs,
    voiceOutput: settings.voiceOutput,
    localVoiceFallback: settings.localVoiceFallback,   // a flag only
    textSize: settings.textSize,
    quietMode: settings.quietMode,
    modelLocation: settings.modelLocation,
    trustedSites: [...settings.trustedSites],
    talkToMe: settings.talkToMe,                 // a flag only: the microphone grant stays with the extension's own pages
    cornerGhost: settings.cornerGhost,
    summonShortcut,
  };
}
