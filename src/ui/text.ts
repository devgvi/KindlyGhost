// The Speech_Bubble's Built_In_Text (design.md "Ghost_UI"; .kiro/steering/plain-language.md).
// The Built_In_Text checks (task 8.13) scan this file, so every text the Ghost_UI shows lives
// here: calm Plain_Language, no exclamation mark, no all-capital word, and no Microsoft_Mark.

/** The Offer_Message of an Unsolicited_Offer (2.1). */
export const OFFER_MESSAGE = 'This page looks tricky. Want me to walk you through it?';

/** The message while the Helper reads the Page (4.7). */
export const WAITING_MESSAGE = "I'm reading this page. It takes a few seconds.";

/** The second line under WAITING_MESSAGE when no answer has come after SLOW_WAIT_MS (22.7). */
export const SLOW_WAIT_MESSAGE = 'Still working on it.';

/** The notice when the Helper could not read the Page in time (4.8). */
export const COULD_NOT_READ_MESSAGE = "I couldn't read this page. You can try again, or stop and ask someone.";

/** The notice when the Helper has no Guidance_Step for this Page (5.13). */
export const NO_STEP_MESSAGE = "I can't find a next step on this page. It's OK to stop and ask someone.";

/** The notice at the end of Show_Me_Mode (5.8). */
export const NO_MORE_STEPS_MESSAGE = 'I have no more steps for this page.';

/** The small line under each Page_Summary and Guidance_Step that names the helper that answered (21.3). */
export const ANSWERED_BY_LABELS = {
  cloud: 'Gemini, the online AI, wrote this.',   // "Answered by Gemini online" scored grade 9.6 (21.5)
  'on-device': 'Answered by the AI on this computer',
  'local-fallback': 'Answered with simple rules',
} as const;

/**
 * Why Gemini didn't answer, shown in place of the "Answered by" line when another helper answered
 * instead, and in the panel's test result (22.3). "<code>" becomes the error number, such as 400.
 * In "httpSaid", "<said>" becomes Google's own words in quote marks, shown as they come.
 */
export const CLOUD_PROBLEM_TEXT = {
  http: 'Gemini sent back error <code>.',        // "Gemini didn't answer (error 400)." scored grade 9.96
  httpSaid: 'Gemini sent back error <code>: <said>.',
  // Only errors 400, 401, and 403 (CLOUD_KEY_CODES) may mean a wrong key, so only they say to check it (22.7).
  key: 'Gemini sent back error <code>. Check the key.',
  keySaid: 'Gemini sent back error <code>. Check the key. Google said <said>.',
  busy: 'Gemini is busy right now.',             // errors 429, 500, 502, 503, and 504, after every retry (22.5)
  network: "I couldn't reach Google to ask Gemini.",
  timeout: 'Gemini took too long. It may be busy. You can try again.',   // also when the wait was stopped (22.7)
  unreadable: "Gemini's answer was hard for me to read.",
  'no-key': "Gemini didn't answer. No key is saved.",
} as const;

/**
 * Why I didn't use an answer that Gemini sent, by the answer check it failed (22.4). Each one
 * says Gemini answered, so a turned-down answer is not taken for a bad key.
 */
export const CLOUD_REJECTED_TEXT = {
  schema: 'Gemini answered, but not in the form I asked for.',
  grade: 'Gemini answered, but its words were too hard to read.',
  sentences: 'Gemini answered, but it used too many or too few sentences.',
  quotes: 'Gemini answered, but its quote marks did not match up.',
  mark: 'Gemini answered, but it used a name I must not show.',   // the answer check for marks (15.6)
  // The evidence check (23.7). Since task 23.8 a failed quote gets a retry and then "I can't find
  // that on this page.", so this line is only a calm stand-in that names no error.
  evidence: "Gemini answered, but I couldn't check its answer on this page.",
  // The wording check of "Is this safe?" (task 27.4): a sure claim, or no next step.
  wording: 'Gemini answered, but its words were too sure, or had no next step.',
} as const;

/**
 * At the end of the "Answered by" line, when an AI answer was too hard to read at first (22.6):
 * "simpler" when I asked again and got simpler words, "kept" when I showed words a bit above grade 7.
 */
export const ANSWER_NOTE_TEXT = {
  simpler: { cloud: 'I asked Gemini to use simpler words.', 'on-device': 'I asked the AI to use simpler words.' },
  kept: { cloud: "Gemini's words are a bit hard, but I kept them.", 'on-device': "The AI's words are a bit hard, but I kept them." },
} as const;

/** After CLOUD_PROBLEM_TEXT, the helper that answered instead (22.3). */
export const ANSWERED_INSTEAD_LABELS = {
  'on-device': 'I used the AI on this computer.',
  'local-fallback': 'I used simple rules.',
} as const;

/** The one line that names each verdict of the "Is this safe?" check (task 27.4). Each is a likelihood, never a sure claim (8.9). */
export const SAFETY_VERDICT_LINES = {
  'looks-ok': 'This looks OK.',
  'be-careful': 'Be careful.',
  'looks-like-a-scam': 'This looks like a scam.',
  'not-sure': "I'm not sure.",
} as const;

/** The signs that I name myself, from my own checks, when no AI answers. "<brand>" becomes the brand's name (task 27.4). */
export const SAFETY_SIGN_TEXT = {
  lookalike: 'This website name might copy <brand>.',
  techSupport: 'This page might be a fake computer alert.',
  brandLogin: 'This sign-in page might not be on the real website.',
} as const;

/** What I say when one of my own checks found a sign, and when none did (task 27.4). */
export const SAFETY_WITH_SIGNS_SUMMARY = "Don't pay or type private details here. Close the page, or ask someone you trust. It's OK to stop.";
export const SAFETY_NO_SIGNS_SUMMARY = "I found no known warning signs, but that doesn't mean it's safe. If you're not sure, ask someone you trust.";

/** What the "Is this safe?" bubble says while I look at the page, before the verdict (task 27.4). */
export const SAFETY_WAITING_MESSAGE = "I'm looking at this page.";

/**
 * The concern sentence of the Caregiver_Message after a risky "Is this safe?" verdict (task 27.4;
 * 9.10). Each is a likelihood, never a sure claim (8.9).
 */
export const SAFETY_CONCERN_SENTENCE = {
  'be-careful': 'It might not be safe.',
  'looks-like-a-scam': 'It looks like it might be a scam.',
} as const;

/** One sign in the "Is this safe?" list: the sign's sentence, then the page's own words in quotation marks when there are any. */
export function safetySignLine(sign: string, quote: string): string {
  return quote === '' ? sign : `${sign} "${quote}"`;
}

/** The accessible name of the small Ghost button in the Page's corner. It has no visible text, only the Ghost (task 27.1, 14.3). */
export const CORNER_BUTTON_NAME = 'Ask the Ghost for help';

/** Button labels. Each accessible name is its visible label (14.3). */
export const BUTTON_LABELS = {
  accept: 'Yes, please',
  dismiss: 'No, thanks',
  close: 'Close',
  next: 'Next step',
  stop: 'Stop',
  tryAgain: 'Try again',
  stopSpeaking: 'Stop reading aloud',
  closeWarning: 'Close this warning',
  askSomeone: 'Ask someone I trust',
  safe: 'Is this safe?',
  back: 'Back',
  copy: 'Copy the message',
  send: 'Send',
  talk: 'Talk to the Ghost',
  stopListening: 'Stop listening',
  dontSend: "Don't send yet",
} as const;

// Ask the Ghost (tasks 23.1 and 24.10)

/** The visible label, and so the accessible name, of the question box. */
export const ASK_LABEL = 'Ask the Ghost';

/** How many words of a step's instruction the "Back to:" button shows (task 24.10). */
export const BACK_LABEL_WORDS = 8;

/**
 * The label of the button that goes back to a step (task 24.10): "Back to:" and the first
 * BACK_LABEL_WORDS words of the step's instruction, then "…" when the instruction is longer.
 */
export function backToLabel(instruction: string): string {
  const words = instruction.split(/\s+/).filter((word) => word !== '');
  const shown = words.slice(0, BACK_LABEL_WORDS).join(' ');
  return `Back to: ${shown}${words.length > BACK_LABEL_WORDS ? '…' : ''}`;
}

// A step whose box shows a page error (task 24.11)

/** The most characters of the page's error that the bubble quotes. */
export const PAGE_ERROR_MAX_CHARS = 120;

/** Quotes the page's own error under a step that the User has not finished yet. */
export function pageSaysMessage(errorText: string): string {
  return `The page says: "${errorText}"`;
}

/** The one plain next step shown with the quote when no AI explains the error. */
export const ERROR_ADVICE = 'Change what you typed, then try again.';

/** The question that asks the AI to explain a page error, through the usual question flow. */
export function explainErrorQuestion(errorText: string): string {
  return `The page shows this message next to the box: "${errorText}". What does it mean, and what can I do?`;
}

/** The notice when no helper answered a question in time. */
export const QUESTION_FAILED_MESSAGE = "I couldn't answer that. You can ask again, or stop and ask someone.";

/**
 * The one notice when no Gemini model answered a question because each was slow or busy (tasks
 * 23.9 and 23.10). The question stays in the box, and no simple-rules answer shows in its place.
 */
export const QUESTION_BUSY_MESSAGE = 'Gemini is busy right now. Ask again in a minute.';

// Ask the Ghost about the selected words (task 27.5)

/** The question that goes with the selected words, through the usual question flow. */
export const EXPLAIN_QUESTION = 'What does this mean?';

/** Shown when the shortcut or the menu is used with no words selected, or with a selection inside a box that the User types in. */
export const SELECT_FIRST_MESSAGE = 'Select some words on the page first, then ask me again.';

/** Shown instead of an answer when no AI is on, so the selected words went nowhere. */
export const NO_AI_SELECTION_MESSAGE = 'I need an AI to explain this. You can turn one on in Kindly Ghost settings.';

/** Said after an answer that points at a part of the page with no label to quote, such as a message box. */
export const MARKED_ON_PAGE = 'I marked it on the page.';

/** Said after an answer that points at an element but does not name its label. */
export function lookForLabel(label: string): string {
  return `Look for "${label}". I marked it on the page.`;
}

// Ask by voice (task 23.2)

/** Shown while the microphone records. */
export const LISTENING_MESSAGE = "I'm listening.";

/** Shown after the recording, while the words are written down. */
export const WRITING_MESSAGE = "I'm writing down what you said.";

/** The words that were heard, before they are sent. */
export function heardMessage(text: string): string {
  return `I heard: "${text}"`;
}

/** Said under the heard words while they wait HEARD_SEND_MS to be sent. */
export const HEARD_SEND_NOTE = 'I\'ll send it in a moment. To change it, press "Don\'t send yet".';

/** Said under the heard words after the User stopped them. */
export const HEARD_HELD_NOTE = 'Fix it in the "Ask the Ghost" box if you need to. Then press "Send".';

/** The notice when no words were heard. */
export const NOTHING_HEARD_MESSAGE = "I didn't hear any words. You can try again, or type your question.";

/** The notice when the words could not be written down. */
export const VOICE_FAILED_MESSAGE = "I couldn't hear that. You can try again, or type your question.";

/** The notice when the microphone may not be used, because the grant on the settings page is missing. */
export const NO_MICROPHONE_MESSAGE = 'I can\'t use the microphone yet. Someone can turn on "Talk to me" again in my settings. You can type your question.';

/** The notice when "Talk to me" was turned off, or no Gemini key is saved. */
export const VOICE_OFF_MESSAGE = 'Talking to me is off right now. You can type your question.';

/** The notice when another tab is recording. */
export const VOICE_BUSY_MESSAGE = "I'm listening in another tab. Try again in a moment.";

/** The notice when a Scam_Warning appears while the microphone records. */
export const VOICE_WARNING_MESSAGE = 'I stopped listening. Please read the warning first.';

// Ask someone I trust (design.md "Ask someone I trust"; 9.2 to 9.7, 9.13, 9.15)

/** Shown when Copy worked. */
export const COPIED_MESSAGE = 'I copied the message. You can paste it in an email or a text.';

/** Shown in place of COPIED_MESSAGE when Copy did not work. */
export const COPY_FAILED_MESSAGE = "I couldn't copy the message. You can type it out yourself.";

/** Shown after the User picks a send choice. The Ghost never sends anything itself. */
export const PRESS_SEND_NOTE = 'Your email or text app opens with the message. Press Send there when you are ready. If no app opens, use "Copy the message".';

/** The label of the send-by-email link, with the Caregiver's name when one is saved. */
export function sendByEmailLabel(name: string): string {
  return name === '' ? 'Send by email' : `Send by email to ${name}`;
}

/** The label of the send-by-text-message link, with the Caregiver's name when one is saved. */
export function sendByTextLabel(name: string): string {
  return name === '' ? 'Send by text message' : `Send by text message to ${name}`;
}

/** Shown on Windows when only a phone number is saved, in place of the text-message link (9.3, 9.4). */
export const PHONE_PASTE_NOTE = 'You can paste this message in a text on your phone.';

/** Names each missing contact detail and says where it can be added (9.7). Empty when none is missing. */
export function missingContactMessage(missing: readonly ('email address' | 'phone number')[]): string {
  if (missing.length === 0) return '';
  const what = missing.length === 2 ? 'No email address or phone number is saved.' : `No ${missing[0]} is saved.`;
  return `${what} Someone you trust can add it in Kindly Ghost settings.`;
}

/**
 * Ends each offer announcement in the role="status" region (14.4). Without a Summon shortcut,
 * as when the User removed it, the announcement has no such ending.
 */
export function pressToReach(shortcut: string): string {
  return shortcut === '' ? '' : `Press ${shortcut} to reach it.`;
}
/**
 * The Scam_Warning for a sign-in page that uses a brand's name on another address (task 17.3).
 * <brand> is replaced with the brand's name, in each place it appears.
 */
export const BRAND_LOGIN_WARNING = 'This page uses the <brand> name, but the address might be fake. Close it and type the address yourself.';

/**
 * The rule-based Scam_Warnings (task 27.8). Each names what looks unsafe first, and ends with what to do.
 * <method> in the payment warning becomes the way to pay that the page names, such as "gift cards".
 */
export const SCAM_PAYMENT_WARNING = 'This page might ask you to pay by <method>. Real shops rarely do. Stop and ask someone you trust.';
/** The fixed bank sentence, which the wording check accepts in place of a likelihood word. */
export const BANK_CODE_SENTENCE = 'Your bank will never ask you for this code.';
export const ONE_TIME_CODE_WARNING = `${BANK_CODE_SENTENCE} This might be a scam. Stop and ask someone you trust.`;
export const PRESSURE_LANGUAGE_WARNING = 'This page might be trying to rush you. Take your time. Ask someone you trust.';

/** The sentence that each rule-based warning adds to the facts of "Is this safe?" (task 27.8). <method> is filled in as above. */
export const SAFETY_KNOWN_SIGN_TEXT = {
  'scam-payment': 'The page asks for payment by <method>.',
  'one-time-code': 'The page asks you to share a code.',
  'pressure-language': 'The page pushes you to act fast.',
} as const;

// The "My details" copy card (task 27.6). The detail's own value is data: it is set with textContent, and it is never read aloud.

/** What each kind of detail is called, after "Your". */
export const DETAIL_NAMES = {
  fullName: 'full name',
  street: 'street address',
  city: 'town or city',
  postcode: 'postcode',
  phone: 'phone number',
  email: 'email address',
} as const;
/** The line before the value of a saved detail, such as "Your postcode:". */
export function detailLabel(kind: keyof typeof DETAIL_NAMES): string {
  return `Your ${DETAIL_NAMES[kind]}:`;
}
/** What the Copy button says for each kind. This is both its visible label and its accessible name (2.5.3). */
const COPY_DETAIL_LABELS = {
  fullName: 'Copy your name',
  street: 'Copy your street address',
  city: 'Copy your town or city',
  postcode: 'Copy your postcode',
  phone: 'Copy your phone number',
  email: 'Copy your email address',
} as const;
/** The label of the button that copies a detail, such as "Copy your postcode". It has no separate aria-label. */
export function copyDetailLabel(kind: keyof typeof DETAIL_NAMES): string {
  return COPY_DETAIL_LABELS[kind];
}
/** Shown when the copy worked. */
export const DETAIL_COPIED_MESSAGE = 'Copied it.';
/** Shown when copying a detail did not work. */
export const DETAIL_COPY_FAILED_MESSAGE = "I couldn't copy it. You can type it yourself.";
