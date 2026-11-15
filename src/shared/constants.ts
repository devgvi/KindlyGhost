// Tunable values (design.md "Tunable values"). Other modules keep the rest of their
// Built_In_Text in their own text.ts files, so the Built_In_Text checks can scan it.
// Not here: DEFAULT_SETTINGS lives in settings.ts (task 1.5), and PUBLIC_SUFFIXES,
// CONFUSABLES, and LOOKALIKE_ALLOW are snapshots that build scripts write (tasks 14.1, 14.5).
// Word lists match whole words in any letter case, through matchesWordList() in words.ts.
// Patterns have no "g" flag; code that needs one makes its own copy.
import type { CoreWarningType, FieldKind, SignalType } from './types.ts';

// Struggle detection

export const SIGNAL_WEIGHTS: Readonly<Record<SignalType, number>> = {
  'rage-click': 2,
  'repeated-error': 2,
  hesitation: 1,
  'abandoned-form': 1,
};
/** An Unsolicited_Offer needs a Struggle_Confidence above this. */
export const CONFIDENCE_THRESHOLD = 1;
export const SIGNAL_LIFETIME_MS = 600_000;
/** The Hesitation_Time default. */
export const HESITATION_MS = 45_000;
/** The Caregiver_Panel takes Hesitation_Time in whole seconds inside this range. */
export const HESITATION_RANGE_MS = { min: 15_000, max: 300_000 } as const;
/** The Abandon_Time default. */
export const ABANDON_MS = 120_000;
/** The Caregiver_Panel takes Abandon_Time in whole seconds inside this range. */
export const ABANDON_RANGE_MS = { min: 30_000, max: 900_000 } as const;
/** Long enough for slow typists' pauses between keys. */
export const TYPING_WINDOW_MS = 5_000;
export const RAGE_CLICKS = 3;
export const RAGE_WINDOW_MS = 2_000;
export const ERROR_SETTLE_MS = 2_000;
/** "error" or "invalid" anywhere in an element's class or id. */
export const ERROR_CLASS_PATTERN = /error|invalid/i;
export const COOKIE_WORDS: readonly string[] = [
  'cookie',
  'cookies',
  'consent',
  'tracking',
  'privacy choices',
  'privacy settings',
];

// Interruption_Governor

export const ROLLING_HOUR_MS = 3_600_000;
export const DISMISS_COOLDOWN_MS = 600_000;

// Page_Outline and privacy

/** Leaves room for the instructions in the On_Device_Model's input limit. */
export const OUTLINE_MAX_CHARS = 8_000;
export const SENSITIVE_AUTOCOMPLETE: readonly string[] = [
  'current-password',
  'new-password',
  'one-time-code',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
];
export const SENSITIVE_PATTERNS: readonly string[] = [
  'password',
  'passcode',
  'pin',
  'one time code',
  'otp',
  'verification code',
  'memorable word',
  'card number',
  'cc number',
  'expiry',
  'expiration',
  'cvv',
  'cvc',
  'csc',
  'security code',
  'ssn',
  'social security',
  'national insurance',
  'passport',
];
export const PAYMENT_PATTERNS: readonly string[] = [
  'account number',
  'account no',
  'acct',
  'sort code',
  'routing number',
  'aba',
  'iban',
];
/**
 * Card numbers: 13 to 19 digits, unbroken or in groups split by single spaces or hyphens,
 * that pass the Luhn check. `digitRun` finds the candidate runs of digit groups.
 */
export const CARD_NUMBER_PATTERN = { digitRun: /\d+(?:[ -]\d+)*/, minDigits: 13, maxDigits: 19 } as const;
/**
 * A US social security number (3, 2, and 4 digits split by hyphens or spaces, or exactly
 * 9 digits), a UK National Insurance number (2 letters, 6 digits, and A to D, spaces
 * allowed), and a passport number (1 letter and 8 digits).
 */
export const ID_NUMBER_PATTERNS: readonly RegExp[] = [
  /(?<!\d)(?:\d{3}[- ]\d{2}[- ]\d{4}|\d{9})(?!\d)/,
  /\b[A-Z]{2} ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/i,
  /\b[A-Z]\d{8}\b/i,
];
export const REDACTED_TEXT = '[number hidden]';

// Helper

export const HELP_TIMEOUT_MS = 20_000;
export const FALLBACK_RESERVE_MS = 2_000;
export const CLOUD_TIMEOUT_MS = 10_000;
/** Check before release that Google still offers this model (task 20.3). */
export const CLOUD_MODEL_ID = 'gemini-2.5-flash';
/** Keeps an on-device answer short enough for HELP_TIMEOUT_MS. */
export const MAX_STEPS = 8;
export const PLAIN_GRADE_MAX = 7;
export const ADVICE_SENTENCE: Readonly<Record<CoreWarningType, string>> = {
  'lookalike-site': 'This site might not be the real <brand>, so close it and type the address yourself.',
  'tech-support': 'This page might be a fake warning, so do not call the number and close the tab.',
};
export const SAFETY_NOTES: Readonly<Record<NonNullable<FieldKind>, string>> = {
  sensitive: 'Only type this if the address bar shows the website you meant to visit.',
  payment: 'Check that the address bar shows the real website of the company you want to pay.',
};
export const SIGN_IN_WORDS: readonly string[] = [
  'sign in',
  'signin',
  'log in',
  'login',
  'log on',
  'sign on',
  'forgot password',
  'reset password',
];
export const PAY_WORDS: readonly string[] = [
  'checkout',
  'check out',
  'payment',
  'pay',
  'basket',
  'cart',
  'billing',
  'place order',
];
export const APPLY_WORDS: readonly string[] = [
  'apply',
  'application',
  'register',
  'registration',
  'sign up',
  'create account',
  'claim',
  'renew',
];
export const DECLINE_WORDS: readonly string[] = [
  'reject all',
  'reject',
  'decline',
  'no thanks',
  'necessary only',
  'essential only',
  'not now',
  'close',
];
export const SUBMIT_WORDS: readonly string[] = [
  'submit',
  'continue',
  'next',
  'send',
  'save',
  'confirm',
  'sign in',
  'log in',
  'pay',
  'place order',
  'apply',
  'register',
];

// Lookalike-site check

export const LOOKALIKE_MAX_EDITS = 1;
/** So labels such as "chase" and "apple" do not match everyday words one edit away. */
export const LOOKALIKE_MIN_LABEL = 6;
/** Joined before or after a brand label, as in "paypalsecure". */
export const LOOKALIKE_EXTRA_WORDS: readonly string[] = [
  'account',
  'alert',
  'billing',
  'confirm',
  'delivery',
  'help',
  'login',
  'online',
  'parcel',
  'pay',
  'payment',
  'refund',
  'secure',
  'security',
  'service',
  'signin',
  'support',
  'track',
  'tracking',
  'update',
  'verify',
  'wallet',
];

// Tech-support scam check and Ambiguous_Cases

export const SCAM_RECHECK_MS = 500;
export const TECH_SUPPORT_PHRASES: readonly string[] = [
  'your computer is locked',
  'your computer has been locked',
  'your computer has been blocked',
  'your computer is infected',
  'virus detected',
  'viruses detected',
  'your files will be deleted',
  'do not restart your computer',
  'do not close this page',
];
/**
 * An optional "+" and then 10 to 15 digits in groups split by spaces, dots, hyphens, or
 * brackets, such as 1-800-555-0199 or +44 20 7946 0958.
 */
export const PHONE_PATTERN = /(?<![\d+][ .()-]{0,2})\+?\(?\d(?:[ .()-]{0,2}\d){9,14}(?![ .()-]{0,2}\d)/;
/** So a countdown that ticks each second is seen in about 2 seconds. */
export const COUNTDOWN_TICKS = 2;
export const TECH_SUPPORT_WEIGHTS: Readonly<
  Record<'techPhrase' | 'phone' | 'fullscreen' | 'countdown' | 'unloadTrap', number>
> = {
  techPhrase: 4,
  phone: 2,
  fullscreen: 2,
  countdown: 1,
  unloadTrap: 1,
};
export const SCAM_AMBIGUOUS_SCORE = 3;
export const SCAM_CLEAR_SCORE = 6;
export const AMBIGUOUS_FALLBACK_SCORE = 5;
export const AMBIGUOUS_TIMEOUT_MS = 20_000;
export const WARNING_HOLDBACK_MS = 600_000;
/** Each Stretch_Warning module adds its own entry. */
export const WARNING_TEXT: Readonly<Record<CoreWarningType, string>> = {
  'lookalike-site': 'This site might not be the real <brand>. Close it and type the address yourself.',
  'tech-support': "Real companies don't do this. Don't call the number. Close the tab.",
};
/** For the checkout-check Stretch_Warning: in dollars, pounds, or euros. Other currencies are not checked. */
export const LARGE_PAYMENT_LIMIT = 500;

// Ghost_UI

export const MAX_COVER_FRACTION = 0.5;
/** The Ghost_UI default text size, scaled by Text_Size. */
export const BASE_FONT_PX = 20;
/** Verdana ships with Windows and macOS, and DejaVu Sans with most Linux systems. */
export const BUBBLE_FONT = 'Verdana, "DejaVu Sans", Arial, sans-serif';
export const SUMMON_COMMAND = 'summon-ghost';
/** Option+Shift+H on a Mac, "H for help". The User can change it at chrome://extensions/shortcuts. */
export const SUMMON_SUGGESTED_KEY = 'Alt+Shift+H';

// Ask someone I trust and the Warning_History

export const EMAIL_SUBJECT = 'Can you check a website for me?';
export const CONCERN_SENTENCE: Readonly<Record<CoreWarningType, string>> = {
  'lookalike-site': 'It might not be the real <brand>.',
  'tech-support': 'It looks like a fake computer warning.',
};
/** Each Stretch_Warning module adds its own entry. */
export const WARNING_TYPE_LABELS: Readonly<Record<CoreWarningType, string>> = {
  'lookalike-site': 'Possible fake copy of a real site',
  'tech-support': 'Possible fake computer warning',
};
export const WARNING_HISTORY_MAX = 1_000;

// Settings and storage

/** The 39-character Google API key format. */
export const CLOUD_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{35}$/;
export const CLOUD_CONSENT_TEXT =
  'Online help sends a short outline of a page to Google Gemini, only for pages where you ask for help. Passwords, card numbers, and anything typed into boxes are never sent.';
export const SCHEMA_VERSION = 1;
