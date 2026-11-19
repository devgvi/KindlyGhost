// The Caregiver_Panel's Built_In_Text (13.1, 13.5; .kiro/steering/plain-language.md). The ranges
// in the messages match OFFER_BUDGET_RANGE, HESITATION_RANGE_MS, ABANDON_RANGE_MS,
// TEXT_SIZE_RANGE, and the contact rules in src/shared/settings.ts, which
// tests/unit/settings.test.ts checks.

export const PANEL_TITLE = 'Kindly Ghost settings';

export const SECTION_TITLES = {
  help: 'Help settings',
  voice: 'Voice',
  text: 'Text size',
  contacts: 'Who to ask for help',
  trusted: 'Websites you trust',
  ai: 'AI helper',
} as const;

/** The visible label of each control. */
export const FIELD_LABELS = {
  offerBudget: 'Offers each hour, from 0 to 10',
  quietMode: 'Quiet mode: I only help when you ask',
  hesitationMs: 'Wait on a form before I offer help, in seconds',
  abandonMs: 'Wait after you stop typing in a form, in seconds',
  voiceOutput: 'Read my words out loud',
  textSize: 'Text size, in percent, from 100 to 200',
  name: 'Their name',
  email: 'Their email address',
  phone: 'Their phone number',
  trustedSite: 'Add a website you trust, such as mybank.com',
  cloudApiKey: 'Your Gemini key',
} as const;

/** The Trusted websites section's heading and its plain explanation (17.4). */
export const TRUSTED_SITES_HINT = "I won't give address or brand-name warnings on these websites or on their pages.";
export const ADD_LABEL = 'Add';
/** Each website's button. Its accessible name also includes the website, such as "Stop trusting mybank.com". */
export const STOP_TRUSTING_LABEL = 'Stop trusting';

/** The message shown next to a control when its value cannot be saved (13.5). */
export const FIELD_MESSAGES = {
  offerBudget: 'Offers each hour must be a whole number from 0 to 10.',
  quietMode: 'Quiet mode can only be on or off.',
  hesitationMs: 'The wait on a form must be a whole number of seconds from 15 to 300.',
  abandonMs: 'The wait after typing must be a whole number of seconds from 30 to 900.',
  voiceOutput: 'Reading out loud can only be on or off.',
  textSize: 'Text size must be a whole number from 100 to 200.',
  name: 'The name can have at most 50 letters.',
  email: "The email address needs one @ and a dot after it. It can't have spaces.",
  phone: 'The phone number needs 7 to 15 digits. It may start with a plus sign and have spaces, dashes, dots, or brackets.',
  trustedSite: 'Type a website name, such as mybank.com. Leave out "https://", any slash, and spaces.',
  cloudApiKey: 'Paste the whole key. It has at least 30 characters and no spaces.',
} as const;

/** The messages for a trusted website that is already on the list, or when the list is full (17.4). */
export const TRUSTED_SITE_MESSAGES = {
  duplicate: 'That website is already on your list.',
  full: 'Your list has 50 websites. Remove one to add another.',
} as const;

/** Shown at the chosen Text_Size, so the Caregiver can see how big the Ghost's words look. */
export const TEXT_SAMPLE = 'This is how big my words look.';

/** Said in the status line after a value is saved. */
export const SAVED_MESSAGE = 'Saved.';

// The AI helper section (7.1, 7.4, 7.7 to 7.10, 7.13, 7.16).

/** The legend of the two Model_Location radio buttons. */
export const MODEL_LEGEND = 'Which AI writes my help';

/** The label of each Model_Location radio button (7.1). */
export const MODEL_LABELS = {
  'on-device': 'AI on this computer',
  cloud: 'Gemini, the online AI from Google',
} as const;

/** The heading of the dialog that opens when the Caregiver chooses Gemini online (7.4, 7.16). */
export const CLOUD_DIALOG_TITLE = 'Turn on Gemini?';

/** What goes to Google and what never does (7.4, 7.16). */
export const CLOUD_CONSENT_TEXT =
  "Gemini is an online AI from Google. When you ask for help, I send Google a short outline of the page. " +
  'I never send what you type into the page. ' +
  'Google may use what I send to make its products better, unless you pay for your key. ' +
  "It's OK to keep the AI on this computer.";

export const CLOUD_CONFIRM_LABEL = 'Yes, use Gemini';
/** The dialog's cancel button. Esc does the same. */
export const CLOUD_CANCEL_LABEL = 'No, not now';

/** Shown next to the key box when Gemini is chosen with no key (7.16). */
export const NEED_KEY_MESSAGE = 'Gemini needs a key first. Paste your key in the box, then click "Save key".';

/** The key box only ever says whether a key is saved, never the key (7.7). */
export const KEY_STATUS = {
  saved: 'A key is saved.',
  none: 'No key saved.',
} as const;

export const SAVE_KEY_LABEL = 'Save key';
export const REMOVE_KEY_LABEL = 'Remove key';

/** The link to get a key. It opens in a new tab, so its text says so. */
export const KEY_LINK_TEXT = 'Get a key from Google AI Studio (opens a new tab)';

/** The On_Device_Status line (7.8, 7.13). */
export const ON_DEVICE_STATUS_TEXT = {
  ready: 'The AI on this computer is ready.',
  'needs a download': 'The AI on this computer needs a download first.',
  downloading: 'The AI on this computer is downloading.',
  'cannot run': "The AI can't run on this computer. I will use simple rules instead.",
} as const;

export const DOWNLOAD_LABEL = 'Download the AI';

/** Download progress (7.9). "<percent>" becomes a whole number from 0 to 100. */
export const DOWNLOAD_PROGRESS = 'The download is <percent> percent done.';

/** Shown when the download stops before it ends (7.10). */
export const DOWNLOAD_FAILED = "The download didn't finish. You can try again later.";
// The "Try the helper" buttons (21.4; 7.5, 7.11, 7.14).
/** Says what the buttons do. */
export const TEST_HELPER_HINT = 'You can try me on a sample sign-up page with a cookie box. It shows what I would say.';
/** The main button, which uses the chosen AI and its fallbacks. */
export const TEST_HELPER_LABEL = 'Try the helper';
/** The smaller buttons, which each try one helper alone, so you can compare them. */
export const TEST_ONLY_LABELS = {
  cloud: 'Try just Gemini online',              // "Try only Gemini" scores above grade 7
  'on-device': 'Try just the AI on this computer',
  rules: 'Try just simple rules',
} as const;
/** Shown while a test runs. */
export const TEST_RUNNING = 'I am trying the sample page now.';
/** The time taken. "<seconds>" becomes a number such as 1.2. */
export const TEST_TIME = 'It took <seconds> seconds.';
/** Which Gemini model answered (22.5). "<model>" becomes its name, such as gemini-3.8-flash. */
export const TEST_MODEL = 'It came from <model>.';             // "The Gemini model was <model>." scored grade 7.6
/** Shown when the test gets no answer. */
export const TEST_ERRORS = {
  cloud: "Gemini didn't answer. You can try again later.",
  'on-device-not-ready': "The AI on this computer isn't ready.",
  'on-device': "The AI on this computer didn't answer. You can try again later.",
  none: "I didn't get an answer. You can try again later.",
} as const;
/**
 * After the reason Gemini didn't answer, in the "Try just Gemini online" result (22.3). The
 * reason itself says to check the key for errors 400, 401, and 403, and to try again after a
 * timeout, so those get no hint (22.7).
 */
export const TEST_CLOUD_HINT = 'You can try again later.';
/** In place of TEST_CLOUD_HINT when Gemini answered but I didn't use the answer (22.4), or was busy (22.5). */
export const TEST_REJECTED_HINT = 'The key works. You can try again later.';
/** After the "Answered by" line, when an AI answer was too hard to read at first (22.6). */
export const TEST_NOTE_HINTS = {
  simpler: 'Its first answer was too hard to read, so I asked it to try again.',
  kept: 'Short answers often score a bit above grade 7, so I still showed it.',
} as const;

// Talk to me (task 23.2; 12.9)

/** The visible label of the "Talk to me" checkbox in the AI helper section. */
export const TALK_TO_ME_LABEL = 'Talk to me: ask me questions out loud';

/** The plain text next to the checkbox. */
export const TALK_TO_ME_HINT = 'This works only with Gemini. Your recording goes to Google only while you press the microphone button. It is never kept.';

/** Shown next to the checkbox when the microphone was not allowed. The setting stays off. */
export const TALK_TO_ME_DENIED = 'The microphone was not allowed, so "Talk to me" stays off. You can try again and choose "Allow".';
