// Tunable values (design.md "Tunable values"). Other modules keep the rest of their
// Built_In_Text in their own text.ts files, so the Built_In_Text checks can scan it.
// Not here: DEFAULT_SETTINGS lives in settings.ts (task 1.5), and PUBLIC_SUFFIXES,
// CONFUSABLES, and LOOKALIKE_ALLOW are snapshots that build scripts write (tasks 14.1, 14.5).
// Word lists match whole words in any letter case, through matchesWordList() in words.ts.
// Patterns have no "g" flag; code that needs one makes its own copy.
import type { BuiltWarningType, FieldKind, SignalType } from './types.ts';
import { BRAND_LOGIN_WARNING, ONE_TIME_CODE_WARNING, PRESSURE_LANGUAGE_WARNING, SCAM_PAYMENT_WARNING } from '../ui/text.ts';

// Struggle detection

export const SIGNAL_WEIGHTS: Readonly<Record<SignalType, number>> = {
  'rage-click': 2,
  'repeated-error': 2,
  hesitation: 2,
  'abandoned-form': 1,
};
/** An Unsolicited_Offer needs a Struggle_Confidence above this. */
export const CONFIDENCE_THRESHOLD = 1;
export const SIGNAL_LIFETIME_MS = 600_000;
/** The service worker keeps at most this many Struggle_Signals per Page_Key, and drops the oldest first. */
export const PAGE_SIGNALS_MAX = 50;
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
/** Each tab's TabRecord keeps at most this many Form_Error fingerprints, and drops the oldest first. */
export const ERROR_PRINTS_MAX = 200;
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
/** A dialog is a cookie banner only when it has a button with one of these words (task 21.5). */
export const CONSENT_BUTTON_WORDS: readonly string[] = [
  'accept',
  'reject',
  'allow',
  'settings',
  'agree',
  'decline',
  'preferences',
];
/** The words, matched as whole words, on the buttons or label of a fixed chat or help box (task 21.5). */
export const WIDGET_WORDS: readonly string[] = [
  'chat',
  'ask',
  'help',
  'assistant',
  'support',
  'message us',
];

// Interruption_Governor

export const ROLLING_HOUR_MS = 3_600_000;
export const DISMISS_COOLDOWN_MS = 600_000;

// Page_Outline and privacy

/** Leaves room for the instructions in the On_Device_Model's input limit. */
export const OUTLINE_MAX_CHARS = 8_000;
/**
 * The outline cap when Gemini is chosen (task 23.5). Real pages such as gov.uk, BBC News, Amazon,
 * and Booking.com filled all of OUTLINE_MAX_CHARS and lost their header controls, and Gemini takes
 * far more input. The service worker trims to OUTLINE_MAX_CHARS before the on-device AI.
 */
export const OUTLINE_MAX_CHARS_CLOUD = 24_000;

/**
 * The most characters of main text in the outline of an "Is this safe?" check (task 27.4). It is
 * a larger excerpt than other tasks need, so the text of an open email is included, and the
 * Helper keeps it when it trims the rest of the outline.
 */
export const SAFETY_TEXT_MAX_CHARS = 4_000;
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
export const REDACTED_TEXT = '[number not shown]';

// Helper

/**
 * The User's whole wait for an answer (4.6, 4.8). Task 22.7 raised it from 20 s, because a real
 * Gemini call ran out of time: the 1 to 4 seconds once assumed for a Flash call was never measured.
 * tools/check-gemini.ts (npm run check:gemini) prints the real times.
 */
export const HELP_TIMEOUT_MS = 35_000;
export const FALLBACK_RESERVE_MS = 2_000;
/** All the cloud provider's tries together, from its start (7.14). Raised from 10 s in task 22.7. */
export const CLOUD_TIMEOUT_MS = 20_000;
/**
 * The time kept for the on-device AI when the cloud provider runs before it, so the cloud stops
 * early enough (21.3). With the numbers above the cloud keeps all of CLOUD_TIMEOUT_MS, and the
 * on-device AI still gets at least 13 s before the Local_Fallback's reserve.
 */
export const ON_DEVICE_RESERVE_MS = 10_000;
/**
 * The Gemini model tried first: the fastest stable one in a real `npm run check:gemini` run on
 * 2026-11-18 (task 22.8), with a 3,905-byte and a 10,916-byte request:
 * - gemini-3.5-flash-lite: HTTP 200 in 855 ms and 1,147 ms, with correct, plain answers.
 * - gemini-3.6-flash: HTTP 503 "high demand" in 5.3 s and 3.8 s.
 * - gemini-3.8-flash: no answer in 60 s, and HTTP 503 after 17 s.
 * All three are marked "Stable" on Google's model list
 * (https://ai.google.dev/gemini-api/docs/models, now served from aistudio.google.com/docs/models),
 * checked on 2026-11-18. Check before release that Google still offers them (task 20.3).
 */
export const CLOUD_MODEL_ID = 'gemini-3.5-flash-lite';
/**
 * The models to start, in order, when CLOUD_MODEL_ID is slow or busy (22.5, 22.8, task 23.10),
 * fastest and cheapest first: the other stable Flash-Lite model, then the larger Flash models,
 * which were busy or slow in the run above. Each id is a text model marked "Stable" on
 * https://aistudio.google.com/docs/models, checked on 2026-11-19. No TTS, Live, image, or preview
 * model is here, and gemini-2.5-flash (deprecated) and gemini-2.5-flash-lite (only for earlier users) are left out.
 */
export const CLOUD_BACKUP_MODEL_IDS: readonly string[] = ['gemini-3.1-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];
/** HTTP statuses that mean Gemini is busy or briefly down, so trying again may work (22.5). */
export const CLOUD_RETRY_CODES: readonly number[] = [429, 500, 502, 503, 504];
/** HTTP statuses that may mean a wrong or blocked key, the only ones whose reason says to check the key (22.7). */
export const CLOUD_KEY_CODES: readonly number[] = [400, 401, 403];
/**
 * How long a Gemini request may go unanswered before the next model starts beside it (task
 * 23.10). A busy reply, or an answer that fails the checks, starts the next model at once.
 */
export const CLOUD_HEDGE_MS = 2_000;
/** The most Gemini requests running at once for one answer (task 23.10). */
export const CLOUD_MAX_IN_FLIGHT = 3;
/** How many answers the service worker keeps for a repeated question, and for how long (task 23.10). */
export const ANSWER_CACHE_MAX = 20;
export const ANSWER_CACHE_MS = 600_000;
/**
 * The time to spare after Google's 429 delay and one more try of CLOUD_MIN_ATTEMPT_MS, or the
 * provider skips the wait and tries the next model (task 23.5).
 */
export const CLOUD_RATE_LIMIT_MARGIN_MS = 500;
/** No request starts with less time than this left, since it could not finish. */
export const CLOUD_MIN_ATTEMPT_MS = 1_500;
/** How long the waiting message shows alone before SLOW_WAIT_MESSAGE joins it (22.7). */
export const SLOW_WAIT_MS = 8_000;
/** Keeps an on-device answer short enough for HELP_TIMEOUT_MS. */
export const MAX_STEPS = 8;
/** The longest question the User can send, in characters, after trimming and redaction (task 23.1). */
export const QUESTION_MAX_CHARS = 300;
/** How many earlier questions and answers from the same Speech_Bubble go with a question (task 23.1). */
export const QUESTION_HISTORY_MAX = 3;
/** The longest voice question, from the press of the microphone button (task 23.2). */
export const VOICE_MAX_MS = 15_000;
/** Recording stops after this long with no sound above VOICE_SILENCE_LEVEL (task 23.2). */
export const VOICE_SILENCE_MS = 2_000;
/** The loudness, as the root mean square of the samples from 0 to 1, below which a moment counts as silence. */
export const VOICE_SILENCE_LEVEL = 0.01;
/** How often the recorder checks the loudness, in ms. */
export const VOICE_LEVEL_EVERY_MS = 100;
/**
 * Gemini's fast text-to-speech model for the natural voice (task 23.3). From Google's TTS guide,
 * https://aistudio.google.com/docs/speech-generation ("Supported models", "When to use which
 * model"), and https://aistudio.google.com/docs/models/gemini-3.8-flash-lite-tts, checked on
 * 2026-11-19: Flash-Lite TTS is the fast model for read-aloud features, text in, audio out.
 */
export const SPEECH_MODEL_ID = 'gemini-3.8-flash-lite-tts';
/** The prebuilt voice, listed as "Warm" in the same guide's "Voice options" (2026-11-19). */
export const SPEECH_VOICE_NAME = 'Sulafat';
/**
 * How long a tab waits for the Gemini voice to start, from the shown answer to the first sound,
 * before the local voice reads the text (task 24.4; 12.1). It was 4 s in task 23.3. The speech
 * model is slower than the text models (Flash-Lite answered a text request in about 1 s in task
 * 22.8, and a spoken answer of a few sentences needs 2 to 4 s to make), and the document that
 * plays the sound has to start too, so 4 s left no room. 6 s leaves about 2 s over the usual
 * 4 s. The "Try the voice" button in the settings page shows the real time of the request, so
 * change this number if that time is usually longer or shorter.
 */
export const NATURAL_VOICE_WAIT_MS = 6_000;
/** The speech request stops after this long. It is a little shorter than the wait, so a reply that comes too late is not used (task 24.4). */
export const SPEECH_TIMEOUT_MS = NATURAL_VOICE_WAIT_MS - 500;
/** The offscreen document gives up on a sound that has not started this long after the play message (task 24.4). */
export const PLAYBACK_START_MS = 3_000;
/** The fixed sentence that the "Try the voice" button asks Gemini to say (task 24.4). */
export const VOICE_TEST_SENTENCE = 'Hello. I am your Ghost.';
/** The "Try the voice" test waits this long for the test sentence to end after it starts (task 24.4). */
export const VOICE_TEST_END_MS = 15_000;
/** The most characters of one shown answer that go to the speech model (task 23.3). */
export const SPEECH_MAX_CHARS = 600;
/** The sample rate of Gemini's speech audio when the reply doesn't name one: 24 kHz, 16-bit, mono. */
export const SPEECH_SAMPLE_RATE = 24_000;
/** The pause after "I heard" before the heard question is sent, unless the User stops it (task 23.2). */
export const HEARD_SEND_MS = 1_500;
export const PLAIN_GRADE_MAX = 7;
/**
 * The highest reading grade at which the Helper still shows an AI_Model answer that passes every
 * other check (task 22.6). Flesch-Kincaid jumps on 1 to 3 short sentences, so one long word can
 * lift a plain answer above PLAIN_GRADE_MAX. Built_In_Text and the Local_Fallback stay at PLAIN_GRADE_MAX.
 */
export const AI_GRADE_TOLERANCE = 10;
/**
 * The highest reading grade at which a question answer that passes every other check is still
 * shown, with the "kept" note, after its one rewrite (task 23.9). Above it, the Ghost says it
 * can't find the thing, so a grade alone never shows as an error.
 */
export const AI_GRADE_LIMIT_QUESTION = 13;
/** The least time left in a provider's share for its one rewrite of a too-hard answer (task 22.6). */
export const REWRITE_MIN_MS = 3_000;
/** The least time left in a provider's share for the one evidence retry of a question answer (task 23.9). */
export const EVIDENCE_RETRY_MIN_MS = 6_000;
export const ADVICE_SENTENCE: Readonly<Record<BuiltWarningType, string>> = {
  'lookalike-site': 'This site might not be the real <brand>, so close it and type the address yourself.',
  'tech-support': 'This page might be a fake warning, so do not call the number and close the tab.',
  'brand-login': 'This sign-in page might not be the real <brand>, so close it and type the address yourself.',
  'scam-payment': 'This page might ask you to pay by <method>, so stop and ask someone you trust.',
  'one-time-code': 'This page might ask you to share a code, so stop and ask someone you trust.',
  'pressure-language': 'This page might be trying to rush you, so take your time and ask someone you trust.',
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

/** Edits allowed for a brand label of LOOKALIKE_MIN_LABEL to LOOKALIKE_LONG_LABEL - 1 letters. */
export const LOOKALIKE_MAX_EDITS = 1;
/**
 * Brand labels shorter than this get only one adjacent swap, one dropped letter, or one doubled
 * letter as a close spelling (17.2). So labels such as "chase" and "apple" do not match everyday
 * words one edit away.
 */
export const LOOKALIKE_MIN_LABEL = 6;
/**
 * Brand labels this short or shorter get no dropped-letter close spelling (17.2). Dropping a letter
 * from "ups", "irs", or "fb" gives "up", "is", or "b", which are ordinary sites.
 */
export const LOOKALIKE_NO_DROP_LABEL = 3;
/**
 * Brand names this short or shorter match only as a whole label or a whole hyphen-separated part
 * (18.2). No typo and no joined word counts, so "ups" and "irs" never warn about a close spelling.
 */
export const LOOKALIKE_NO_TYPO_LABEL = 3;
/** Brand labels of this length or longer get LOOKALIKE_LONG_MAX_EDITS edits (17.2). */
export const LOOKALIKE_LONG_LABEL = 8;
export const LOOKALIKE_LONG_MAX_EDITS = 2;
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
export const WARNING_TEXT: Readonly<Record<BuiltWarningType, string>> = {
  'lookalike-site': 'This site might not be the real <brand>. Close it and type the address yourself.',
  'tech-support': "This page might be a fake computer alert. Real companies don't do this. Close the tab and don't call the number.",
  'brand-login': BRAND_LOGIN_WARNING,
  'scam-payment': SCAM_PAYMENT_WARNING,
  'one-time-code': ONE_TIME_CODE_WARNING,
  'pressure-language': PRESSURE_LANGUAGE_WARNING,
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
/** The command that asks the Ghost about the selected words (task 27.5). Option+Shift+E on a Mac, "E for explain". It uses a modifier key. */
export const EXPLAIN_COMMAND = 'explain-selection';
export const EXPLAIN_SUGGESTED_KEY = 'Alt+Shift+E';
/** The id of the one context-menu item on selected text (task 27.5). */
export const EXPLAIN_MENU_ID = 'ask-ghost-selection';
/** The most characters of selected text that go to the AI, after redactNumbers() (task 27.5). */
export const SELECTION_MAX_CHARS = 1500;

// Ask someone I trust and the Warning_History

export const EMAIL_SUBJECT = 'Can you check a website for me?';
export const CONCERN_SENTENCE: Readonly<Record<BuiltWarningType, string>> = {
  'lookalike-site': 'It might not be the real <brand>.',
  'tech-support': 'It looks like a fake computer warning.',
  'brand-login': 'It might not be the real <brand> sign-in page.',
  'scam-payment': 'It might be asking me to pay in an unsafe way.',
  'one-time-code': 'It might be asking me to share a code.',
  'pressure-language': 'It might be trying to rush me.',
};
/** Each Stretch_Warning module adds its own entry. */
export const WARNING_TYPE_LABELS: Readonly<Record<BuiltWarningType, string>> = {
  'lookalike-site': 'Possible fake copy of a real site',
  'tech-support': 'Looks like a fake computer warning',
  'brand-login': 'Possible fake sign-in page',
  'scam-payment': 'Asks for an unsafe kind of payment',
  'one-time-code': 'Asks you to share a code',
  'pressure-language': 'Tries to rush you',
};
export const WARNING_HISTORY_MAX = 1_000;

// Settings and storage

/** A light check of a Gemini API key, after trimming: at least 30 characters and no spaces. Google may change its key format, so the check stays loose. */
export const CLOUD_KEY_PATTERN = /^\S{30,}$/;
export const SCHEMA_VERSION = 1;
