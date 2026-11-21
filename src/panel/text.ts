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
  localVoiceFallback: "If Gemini's voice can't play, use the computer's voice",
  textSize: 'Text size, in percent, from 100 to 200',
  name: 'Their name',
  email: 'Their email address',
  phone: 'Their phone number',
  trustedSite: 'Add a website you trust, such as mybank.com',
  cloudApiKey: 'Your Gemini key',
} as const;

/** Under the "use the computer's voice" checkbox (task 24.6). */
export const LOCAL_VOICE_HINT = 'It sounds robotic. With this off, I stay quiet if that happens. My words stay on the screen.';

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
  localVoiceFallback: "Using the computer's voice can only be on or off.",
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
  'cannot run': "Chrome says it can't run the AI on this computer. I will use simple rules instead.",
} as const;

export const DOWNLOAD_LABEL = 'Download the AI';

// What is missing, under the status line (task 24.3). One next step for each case. The facts
// behind it are in docs/on-device-ai.md. "<version>" becomes the Chrome version, such as 120.
export const DIAGNOSIS_TITLE = 'What I found on this computer';
export const CHECK_AGAIN_LABEL = 'Check again';
export const DIAGNOSIS_STEPS = {
  'old-chrome': 'Your Chrome is version <version>. The AI needs version 138 or newer. Update Chrome, then check again.',
  missing:
    "Your Chrome doesn't have the AI turned on. Type each of these two addresses in the address bar and choose \"Enabled\". Then restart Chrome.",
  // Chrome's answer "unavailable" does not say why, so this never names a cause (task 24.5).
  unavailable: "Chrome says it can't run the AI here. That may not be true for your computer.",
  downloadable: 'The AI is not on this computer yet. Click "Download the AI" to get it.',
  downloading: 'The AI is downloading now. This can take a while. You can keep using Chrome, and click "Check again" later.',
  available: 'The AI is ready. Click "Try just the AI on this computer" to see it work.',
  error: "I couldn't check the AI. Restart Chrome, then click \"Check again\".",
} as const;
/** After the two addresses, when Chrome has no AI. */
export const MISSING_AFTER = 'After Chrome restarts, come back here and click "Check again".';

// When Chrome says "unavailable" (task 24.5). Chrome's own pages say only that the device or the
// options are not supported. The two flags and the component step come from the community
// instructions in docs/on-device-ai.md, not from Chrome's current pages. They are for a person who
// has never seen a flag (task 24.7), so each step is one action, and menu and button names are in
// quotes. Step 1 and step 6 show an address with a "Copy it" button under them, because Chrome
// blocks links to its own pages. "<paste>" becomes one of the PASTE_KEYS.
export const UNAVAILABLE_SUMMARY = 'Show me how';
export const FLAG_EXPLAINER = 'A flag is a hidden Chrome setting.';
export const UNAVAILABLE_STEPS = [
  'Click "Copy it" next to the first address below.',
  'Open a new tab in Chrome.',
  'Click the address bar at the top. Paste with <paste>, then press Enter.',
  'A page of settings opens. The setting I want is at the top, with a menu on its right that says "Default".',
  'Choose "Enabled BypassPerfRequirement" in that menu.',
  'Do the same with the second address below, and choose "Enabled".',
  'Click the blue "Relaunch" button at the bottom of the page.',
  'Open a new tab, type "chrome://components" in the address bar, and press Enter. Find "Optimization Guide On Device Model" and click "Check for update".',
  'Come back to Kindly Ghost settings and click "Check again".',
] as const;
/** How to paste, by computer. "both" is for a computer that is not known to be a Mac or Windows. */
export const PASTE_KEYS = {
  mac: 'Command V',
  windows: 'Control V',
  both: 'Command V on a Mac or Control V on Windows',
} as const;
export const UNAVAILABLE_AFTER = "If it still says this, it's OK to stop. I will use simple rules instead.";
/** Chrome's own list. It is shown on its own line and never as the cause. */
export const STATED_NEEDS =
  "Chrome's stated needs: 22 gigabytes of free space on your drive. It also lists a graphics chip with more than 4 gigabytes of memory. Or it lists 16 gigabytes of memory and 4 processor cores.";
export const STATED_NEEDS_NOTE = "I can't tell if any of these is the problem.";

/** The "Copy it" buttons next to the two addresses. The name says which address, and starts with the visible word. */
export const COPY_LABEL = 'Copy it';
export const COPY_NAMES = ['Copy it: the first address', 'Copy it: the second address'] as const;
export const COPIED_MESSAGE = 'Copied it.';
export const COPY_FAILED = "I couldn't copy it. You can select the address and copy it yourself.";

/** The "Details" box for a helper (task 24.3). Its labels are the raw names, in ./diagnosis.ts. */
export const DETAILS_SUMMARY = 'Details for a helper';
export const DETAILS_VALUES = {
  found: 'found',
  absent: 'not found',
  unknown: 'not known',
  none: 'no answer',
  threw: 'the error was <error>',
  english: 'the English options',
  plain: 'no options',
} as const;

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
/** What "Try just the AI on this computer" asks when this page says the AI is ready (task 24.5). An AI_Model prompt, with no page text. */
export const TEST_DIRECT_PROMPT = 'Say hello in one short, friendly sentence.';
/** "<answer>" becomes the AI's words. */
export const TEST_DIRECT_ANSWER = 'The AI said: <answer>';
/** "<error>" becomes the name of the error, such as NotSupportedError. */
export const TEST_DIRECT_FAILED = "The AI didn't answer. The error was <error>. You can try again later.";
/** After a failed "Try just the AI on this computer" when this page says the AI is ready, but the helper page could not use it (task 24.3). */
export const TEST_NOT_THERE = 'The AI looks ready on this page, but I could not use it from my other page. Restart Chrome, then try again.';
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

// Try the voice (task 24.4). The button sits next to "Read my words out loud" and shows what
// each step of the Gemini voice did. "<...>" words become numbers or the browser's own words.

export const TRY_VOICE_LABEL = 'Try the voice';
export const TRY_VOICE_HINT = 'I ask Gemini to say a short sentence. Then I show what happened at each step.';
export const TRY_VOICE_RUNNING = 'I am trying the voice now.';
/** Under the button while Gemini is not chosen or no key is saved (task 24.8). */
export const TRY_VOICE_NEEDS_GEMINI = 'Choose Gemini and save a key to try the voice.';
/** After a failure: the browser's own words, as it gave them (task 24.8). */
export const CHROME_SAID = 'Chrome said: <message>';

/** The name of each step, for the last line and for "Last problem". */
export const VOICE_STEP_NAMES = {
  request: 'step 1, the voice request',
  offscreen: 'step 2, the sound page',
  playback: 'step 3, the sound',
  wait: 'the wait for the sound',
} as const;

/** One line for each thing that a step can report. */
export const VOICE_TEST_LINES = {
  requestOk: 'Step 1, the voice request: Google said <status> after <ms> milliseconds. It used the model <model> and the voice <voice>. The sound is <size> kilobytes.',
  requestFailed: 'Step 1, the voice request: it failed after <ms> milliseconds. The reason is <reason>.',
  offscreenCreated: 'Step 2, the sound page: I opened it now. Its reasons are <reasons>.',
  offscreenThere: 'Step 2, the sound page: it was already open. Its reasons are <reasons>.',
  offscreenFailed: 'Step 2, the sound page: I could not open it. The reason is <reason>.',
  started: 'Step 3, the sound: it started after <ms> milliseconds.',
  notStarted: 'Step 3, the sound: it did not start.',
  ended: 'It ended. It played for <ms> milliseconds.',
  notEnded: 'It did not end.',
  playerElement: 'I used the player of the browser. It is <state>.',
  playerBackup: 'I used my backup player. It is <state>.',
  playerFirstError: 'The browser player said <error>. So I tried my backup player.',
  playerError: 'The player said <error>.',
  allWorks: 'The Gemini voice works.',
  failed: 'The Gemini voice failed at <step>: <reason>.',
} as const;

/** The plain words for the reasons that have no message from the browser. */
export const VOICE_REASONS = {
  NoReply: 'the sound page did not answer',
  NotEnded: 'the sound did not end in time',
  NoKey: 'there is no Gemini key',
  none: 'no reason was given',
} as const;

/** The last problem, under the button (task 24.4). "<step>" and "<reason>" are words, "<time>" is the time of day. */
export const LAST_PROBLEM_NONE = 'Last problem: None';
export const LAST_PROBLEM = 'Last problem: <step>: <reason>, at <time>.';
/** The reason for a wait that ran out. It has no message from the browser. */
export const VOICE_WAIT_REASON = 'the sound did not start in time';
