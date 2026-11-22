// Shared data types (design.md "Data Models"). [local] marks data saved in chrome.storage.local,
// which survives restarts and never syncs, and [session] marks data in chrome.storage.session,
// which Chrome clears when it closes. Unmarked data stays in memory. No type here has a
// property for a form field value (Requirement 6 criteria 1 to 3).

// Watcher and Interruption_Governor

export type SignalType = 'hesitation' | 'rage-click' | 'repeated-error' | 'abandoned-form';

export interface StruggleSignal {                // [session] in `signals`
  type: SignalType;
  pageKey: string;
  time: number;                                  // when the signal's condition was met, epoch ms
  weight: number;                                // SIGNAL_WEIGHTS[type]
}

export interface GovernorState {
  offerTimes: number[];                          // [local] time of each recent Unsolicited_Offer, a list and not a counter
  dismissedAt: Record<string, number>;           // [local] time of the last Dismissal per Page_Key
  resetAt: Record<string, number>;               // [local] time of the latest Unsolicited_Offer or Summon per Page_Key
  activeTyping: boolean;                         // true while any [session] TabRecord has `typing` set; never in local
}                                                // Quiet_Mode and the Offer_Budget come from Settings

export type GovernorRecord = Omit<GovernorState, 'activeTyping'>;   // [local] under the `governor` key

export interface DecideInput {
  pageKey: string;
  signals: readonly StruggleSignal[];            // this Page's signals, from chrome.storage.session
  state: GovernorState | null;                   // null when it cannot be read or fails validation (3.13)
  settings: { offerBudget: number; quietMode: boolean } | null;  // null as for state
  visible: boolean;                              // the Page is a Visible_Page
  speechBubbleShown: boolean;                    // a Speech_Bubble is shown on any Page, visible or not
  now: number;                                   // epoch ms, read by the host
}

export type GovernorInput = DecideInput;

export type DenyReason = 'unreadable' | 'quiet' | 'typing' | 'hidden' | 'bubble' | 'budget' | 'cooldown' | 'confidence';

export type Decision = { allow: true } | { allow: false; reason: DenyReason; retryAt?: number };

// Page_Outline and the Helper

export type FieldKind = 'sensitive' | 'payment' | null;

export interface OutlineControl {                // a button, link, or other control
  selector: string;
  label: string;
  submit?: boolean;
  header?: true;                                 // a button or link in a header or navigation part of the Page (task 23.6); left out otherwise
}

export interface OutlineField extends OutlineControl {
  type: string;
  autocomplete?: string;                         // the autocomplete attribute, in lower case, when the field has one
  required: boolean;
  filled: boolean;                               // from isFilled(); the field's value itself is never read
  kind: FieldKind;
  hasError: boolean;
  search?: boolean;                              // true when isSearchBox() says it is a search box; left out otherwise
}

export interface PageOutline {                   // never stored; holds no field values, and its text is already redacted
  domain: string;
  title: string;
  headings: { level: number; text: string }[];
  text: string[];
  forms: { selector: string | null; fields: OutlineField[]; buttons: OutlineControl[] }[];  // null: fields outside any form
  // cookie: its own text names cookies and it has an accept, reject, allow, or settings button.
  // widget: a fixed chat or help box, not a modal dialog; left out otherwise (task 21.5).
  // visible: the box is rendered, at least partly in the viewport, and not hidden (task 24.2).
  // buildOutline() lists only visible dialogs and sets this on each, so a model and the
  // Local_Fallback talk only about boxes that the User can see.
  dialogs: { selector: string; text: string; cookie: boolean; widget?: boolean; visible?: boolean; buttons: OutlineControl[] }[];
  buttons: OutlineControl[];
  links: (OutlineControl & { host: string })[];
  formErrors: string[];
}

export type HelpTask = 'summary' | 'steps' | 'question' | 'safety';

/** The four answers of the "Is this safe?" check (task 27.4). */
export type SafetyVerdict = 'looks-ok' | 'be-careful' | 'looks-like-a-scam' | 'not-sure';

/**
 * What the content script's own detectors found, sent with a `safety` request as data (task 27.4).
 * It holds names and numbers only, never a field value. `knownSigns` is the extension point for
 * the rule-based warnings of task 27.8: each entry is one plain sentence about a sign they found.
 */
export interface SafetyFacts {
  host: string;
  lookalikeBrand: string | null;                 // the Brand_List brand that the host name might copy
  techSupportScore: number;                      // the tech-support score of the visible page, 0 or more
  brandLoginMismatch: boolean;                   // a sign-in page that uses a brand's name on another address
  knownSigns: string[];
}

/** One warning sign in a safety answer, and the words from the Page that back it up ('' when a detector found it). */
export interface SafetySign {
  sign: string;
  quote: string;
}

/** What the "Is this safe?" check shows: a verdict, a summary that says what to do next, and up to 3 signs (task 27.4). */
export interface SafetyReport {
  verdict: SafetyVerdict;
  summary: string;
  signs: SafetySign[];
}

/** One earlier question and its answer from the same Speech_Bubble, kept in memory only (task 23.1). */
export interface QuestionTurn {
  question: string;
  answer: string;
}

/** The element that answers a question, grounded in the outline (task 23.1). */
export interface QuestionTarget {
  selector: string;
  label: string;                                 // its outline label, or '' for a dialog or a control with none
  safetyNote?: string;                           // for a Sensitive_Field or Payment_Field (6.6)
}

export interface PageSummary {                   // SummaryAnswer joined, or with ADVICE_SENTENCE as the want
  text: string;
  safetyNote?: string;
}

export interface GuidanceStep {
  selector: string;
  instruction: string;
  fieldKind: FieldKind;
  safetyNote?: string;
  hint?: string;                                 // the autofill hint for a name, address, phone, or email field (5.4, 6.6)
}

export type ModelLocation = 'on-device' | 'cloud';

/** The provider that gave an answer, for the label under it (21.3). */
export type HelperName = 'on-device' | 'cloud' | 'local-fallback';

export type OnDeviceStatus = 'ready' | 'needs a download' | 'downloading' | 'cannot run';   // [session] `onDeviceStatus`

// Scam_Detector and Warning_History

export type StretchWarningName =
  | 'insecure-page'
  | 'scam-payment'
  | 'remote-access'
  | 'one-time-code'
  | 'pressure-language'
  | 'unexpected-download'
  | 'email-link'
  | 'checkout-check';

export type WarningType = 'lookalike-site' | 'tech-support' | 'brand-login' | StretchWarningName;

/** The two required Scam_Warnings, which every build has. */
export type CoreWarningType = Exclude<WarningType, StretchWarningName>;

/** The three rule-based Scam_Warnings of task 27.8: a payment request, a request for a one-time code, and pressure language. */
export type RuleWarningType = Extract<StretchWarningName, 'scam-payment' | 'one-time-code' | 'pressure-language'>;

/** Every Scam_Warning type that this build has texts for: the core ones and the rule-based ones. */
export type BuiltWarningType = CoreWarningType | RuleWarningType;

export interface PageFacts {                     // ScamRule.check() input, built in the content script, never stored or sent
  host: string;
  protocol: string;
  text: string;                                  // the visible text, redacted
  techPhrase: boolean;
  phone: boolean;
  fullscreen: boolean;
  countdown: boolean;
  unloadTrap: boolean;
  fields: { kind: FieldKind; editable: boolean }[];   // Stretch_Warning modules add optional facts by declaration merging
}

export interface ScamFinding {                   // a match at or above SCAM_AMBIGUOUS_SCORE
  type: WarningType;
  score: number;
  band: 'clear' | 'ambiguous';
  text: string;
  brand?: string;
}

export interface ShownWarning {                  // `id` becomes the Warning_History entry id
  id: string;
  type: WarningType;
  text: string;
  brand?: string;
  shownAt: number;
}

export type ClosedWarnings = Record<string, Partial<Record<WarningType, number>>>;   // [local] close time per Page_Key and type

export interface WarningHistoryEntry {           // [local] in `warningHistory`
  id: string;
  shownAt: number;
  domain: string;                                // location.hostname, never the full URL
  type: WarningType;
  text: string;
}

export interface CaregiverMessage {              // the Message_Preview, never stored
  text: string;
  links: { via: 'email' | 'sms'; href: string }[];
  missing: ('email address' | 'phone number')[];
}

// Settings and per-tab state

/** Where the small Ghost button sits on a Page, or 'off' for no button (task 27.1). */
export type CornerGhost = 'bottom-right' | 'bottom-left' | 'off';

/** The User's own details for the "My details" copy card (task 27.6). Kept in `settings` in chrome.storage.local, never in TabSettings. */
export interface MyDetails {
  fullName: string;
  street: string;
  city: string;
  postcode: string;
  phone: string;
  email: string;
}

/** The kinds of detail that a box on a Page can match, which are also the keys of MyDetails. */
export type DetailKind = keyof MyDetails;

export interface Settings {                      // [local] every field, under the `settings` key
  offerBudget: number;
  hesitationMs: number;
  abandonMs: number;
  voiceOutput: boolean;
  localVoiceFallback: boolean;                   // when Gemini's voice can't play, read with the computer's voice; off means silence (task 24.6)
  textSize: number;
  quietMode: boolean;
  modelLocation: ModelLocation;
  cloudApiKey: string;
  caregiver: { name: string; email: string; phone: string };
  trustedSites: string[];                        // website names, such as "mybank.com", with no lookalike or brand-name warning (17.4)
  talkToMe: boolean;                             // "Talk to me": the microphone button, only while Gemini is chosen (task 23.2)
  cornerGhost: CornerGhost;                      // the small Ghost button in a corner of the Page, or none (task 27.1)
  welcomeDone: boolean;                          // the first-run welcome was finished or skipped; an update sets it to true (task 27.3)
  myDetails: MyDetails;                          // never sent to a tab, a model, or a log; a tab asks for one detail at a time (task 27.6)
}

/** What `page-start` and `settings-changed` carry to tabs: no API key, no contacts (13.4), and no details of the User's. */
export type TabSettings = Omit<Settings, 'cloudApiKey' | 'caregiver' | 'welcomeDone' | 'myDetails'> & { summonShortcut: string };

export interface TabRecord {                     // [session] per tab, in `tabs`
  pageKey: string;
  typing: boolean;
  bubbleShown: boolean;
  consentPageKey: string | null;                 // the Page_Key with Share_Consent in this tab
  guiding: boolean;                              // Show_Me_Mode or the 5.8 message is shown
  errorPrints: string[];                         // Form_Error fingerprints for Repeated_Error, each hashed with its Page_Key; the newest ERROR_PRINTS_MAX
  formSent: boolean;                             // the User sent a form from the tab's document, and no later document has taken the note
}
