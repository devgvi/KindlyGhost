// Messages between the content script, the service worker, and the offscreen document
// (design.md "Messages between contexts"). Only help-request, scam-check, and model-run carry
// a Page_Outline, and no message has a property for a form field value (6.1 to 6.4).
import type {
  BuiltWarningType,
  Decision,
  DetailKind,
  HelperName,
  GuidanceStep,
  PageOutline,
  PageSummary,
  QuestionTarget,
  QuestionTurn,
  SafetyFacts,
  SafetySign,
  SafetyVerdict,
  Settings,
  StruggleSignal,
  TabSettings,
  WarningHistoryEntry,
  WarningType,
} from './types.ts';

/** Content script to service worker, at document_start. */
export interface PageStartMessage {
  type: 'page-start';
  pageKey: string;
  domain: string;
}

export interface PageStartReply {
  settings: TabSettings;
  closedWarnings: WarningType[];                 // types closed for this Page_Key within WARNING_HOLDBACK_MS (8.15)
}

/** Service worker to every tab, after a setting changes (13.4). */
export interface SettingsChangedMessage {
  type: 'settings-changed';
  settings: TabSettings;
}

/**
 * Content script to service worker. The reply is the offer decision. Never carries key values (1.6).
 * The service worker saves the Page_Key and the flags in the tab's TabRecord, and a signal under
 * its Page_Key in `signals`, in the order a tab sends them, so a tab reports a Dismissal before
 * the Speech_Bubble close that follows it.
 */
export type WatchEventMessage = { type: 'watch-event'; pageKey: string } & (
  | { kind: 'signal'; signal: StruggleSignal }
  | { kind: 'typing'; typing: boolean }
  | { kind: 'visibility' }                       // asks again after visibilitychange; the service worker works out Visible_Page
  | { kind: 'bubble'; shown: boolean }
  | { kind: 'offer'; outcome: 'accepted' | 'dismissed' | 'closed' }
  // At start-up, at retryAt, in place of a signal whose reply was lost, after a prerendered
  // Page is shown, and after a Page comes back from the back-forward cache.
  | { kind: 'sync'; typing: boolean; bubbleShown: boolean }
);

export interface WatchEventReply {
  decision: Decision;
  visible: boolean;
}

/**
 * Service worker to content script: the offer decision for the tab's Page, made again after a
 * change that affects every Page, such as typing ending or a Speech_Bubble closing in another
 * tab (1.9). Sent only for an allow, or for a denial that carries retryAt. The content script
 * handles it as it handles a watch-event reply, and answers with sendResponse(), because the
 * service worker treats an unanswered message as a tab without a content script.
 */
export type OfferDecisionMessage = { type: 'offer-decision'; pageKey: string } & WatchEventReply;

/**
 * Service worker to content script, when Chrome reports that a tab with a typing or Speech_Bubble
 * flag is loading: asks whether a content script whose Watcher has started still runs in the
 * tab's top frame. The content script answers with sendResponse() and changes nothing. A tab
 * without one, such as a chrome:// page, an error page, or a new document whose content script
 * has not started yet, rejects the message.
 */
export interface PingMessage {
  type: 'ping';
}

/**
 * Content script to service worker, for Repeated_Error (1.3): the tab's FingerprintStore
 * (src/watcher/repeated-error.ts) asks to remember the Form_Error fingerprints collected on a
 * Page_Key. A fingerprint is a Form_Error's text with card and ID numbers hidden, or a field's
 * label, never what a field holds (6.1). The service worker keeps each one hashed together with
 * its Page_Key in the tab's TabRecord, so a reload forgets none.
 */
export interface RememberErrorsMessage {
  type: 'remember-errors';
  pageKey: string;
  fingerprints: string[];
}

export interface RememberErrorsReply {
  seen: number;                                  // how many of the fingerprints the tab had seen on the Page_Key before
}

/** Content script to service worker: the User sent a form from the tab's document (FingerprintStore.noteSubmit()). */
export interface NoteSubmitMessage {
  type: 'note-submit';
  pageKey: string;
}

/**
 * Content script to service worker, once as each new document starts (FingerprintStore.takeSubmit()):
 * whether the User sent a form from the document before. The service worker forgets the note as it answers.
 */
export interface TakeSubmitMessage {
  type: 'take-submit';
}

export interface TakeSubmitReply {
  formSent: boolean;
}

/**
 * Service worker to content script, for a toolbar click, the summon-ghost shortcut, or the small
 * Ghost button in the Page's corner. The corner button's click goes the other way first: the tab
 * sends this message with source 'button', and the service worker answers it as a toolbar Summon
 * with the same source, so the Governor is reset in the same place (task 27.1).
 */
export interface SummonMessage {
  type: 'summon';
  source: 'toolbar' | 'shortcut' | 'button';     // the shortcut and the button move keyboard focus into the bubble (14.11)
}

export interface SummonReply {
  summoned: boolean;                             // false for a shortcut press that only moved focus (14.8), which sets no resetAt
  pageKey: string;                               // the Page_Key whose resetAt the Summon sets (1.10)
}

/**
 * Service worker to content script, for "Ask the Ghost about this" (task 27.5). `text` is the
 * selected words from the context menu, or from the get-selection reply of the shortcut, and is ''
 * when nothing was selected. The reply is a SummonReply, so the worker saves the Summon as it does for a toolbar click.
 */
export interface ExplainSelectionMessage {
  type: 'explain-selection';
  text: string;
}

/** Service worker to content script, for the explain-selection shortcut: asks for the words selected on the Page now (task 27.5). */
export interface GetSelectionMessage {
  type: 'get-selection';
}

/** The selected words, already cleaned by cleanSelection(), or '' when none are selected or the selection is in a field. */
export interface GetSelectionReply {
  text: string;
}

/** Content script to service worker. Steps are asked for only from the Next_Step_Button, after a summary. */
export type HelpRequestMessage = {
  type: 'help-request';
  requestId: string;                             // the content script drops late results by this id (4.10)
  pageKey: string;
  outline: PageOutline;
} & (
  | {
      task: 'summary';
      reason: 'accept' | 'summon' | 'continue-helping' | 'try-again';
      shownWarning?: { type: BuiltWarningType; brand?: string };   // a lookalike-site or tech-support warning shown on this Page (4.12)
    }
  | { task: 'steps' }
  // A typed question (task 23.1): trimmed, redacted, and capped by cleanQuestion(), with up to
  // QUESTION_HISTORY_MAX earlier turns from the same Speech_Bubble.
  // selection (task 27.5): the words the User selected and chose to ask about, cut by cleanSelection()
  | { task: 'question'; question: string; history: QuestionTurn[]; selection?: string }
  // An "Is this safe?" check (task 27.4): the facts that the content script's detectors found.
  | { task: 'safety'; reason: SafetyReason; facts: SafetyFacts }
);

/** Where an "Is this safe?" check was asked: the help bubble's button, or the corner Ghost's bubble (task 27.4). */
export type SafetyReason = 'help-bubble' | 'corner-ghost';

/**
 * Why Gemini didn't answer (22.3): the HTTP status with Google's own `error.status` and
 * `error.message` as `said`, or a network failure, a timeout, an answer that wasn't JSON, or no
 * saved key, or an answer that failed the Helper's answer check named in `check` (22.4). It never
 * holds the key, the request, the answer, or page text.
 */
export type CloudProblem =
  | { kind: 'http'; code: number; said?: string }
  | { kind: 'network' | 'timeout' | 'unreadable' | 'no-key' }
  | { kind: 'rejected'; check: AnswerProblem };

/** Which answer check an AI_Model answer failed (design.md "Answer checks"). It holds no page text. */
export type AnswerProblem = 'schema' | 'quote-marks' | 'sentence-count' | 'reading-grade' | 'microsoft-mark' | 'evidence' | 'wording';

/**
 * How an AI_Model answer that first scored above PLAIN_GRADE_MAX was used (task 22.6): "simpler"
 * when its rewrite passed, "kept" when the answer shown is within AI_GRADE_TOLERANCE.
 */
export type AnswerNote = 'simpler' | 'kept';

// cloudProblem: why Gemini didn't answer, when it was tried and another helper answered (22.3)
// answerNote: set only when an AI answer was too hard at first (22.6)
export type HelpResult = { type: 'help-result'; requestId: string; cloudProblem?: CloudProblem } & (
  | { ok: true; task: 'summary'; summary: PageSummary; answeredBy: HelperName; answerNote?: AnswerNote }   // answeredBy: the provider that answered (21.3)
  | { ok: true; task: 'steps'; steps: GuidanceStep[]; answeredBy: HelperName; answerNote?: AnswerNote }
  // target: only an outline selector (task 23.1); the content script drops it unless it matches one element
  | { ok: true; task: 'question'; answer: string; target?: QuestionTarget; answeredBy: HelperName; answerNote?: AnswerNote }
  | { ok: true; task: 'safety'; verdict: SafetyVerdict; summary: string; signs: SafetySign[]; answeredBy: HelperName; answerNote?: AnswerNote }
  // slow: a question that no AI answered because Gemini was slow or busy every time (task 23.9)
  | { ok: false; slow?: true }
);

/** Content script to service worker, for an Ambiguous_Case. */
export interface ScamCheckMessage {
  type: 'scam-check';
  requestId: string;
  pageKey: string;
  warningType: WarningType;
  outline: PageOutline;
}

export interface ScamCheckReply {
  verdict: 'confirm' | 'reject' | 'no-answer';
}

/**
 * Content script to service worker when a Scam_Warning is shown or closed. The service
 * worker relays each close to the other tabs with the same message (8.15).
 */
export type WarningEventMessage =
  | { type: 'warning-event'; event: 'shown'; entry: WarningHistoryEntry }
  | { type: 'warning-event'; event: 'closed'; pageKey: string; warningType: WarningType; closedAt: number };

/** Content script to service worker, when the User activates the Ask_Someone_Button. */
export interface ContactsMessage {
  type: 'contacts';
}

export type ContactsReply = Settings['caregiver'];

/**
 * Content script to service worker, when a step's Target_Element matches one kind of the User's
 * own details (task 27.6). It never goes out at page load. The reply is that one detail as a
 * string, or an empty string when none is saved, and never the whole object.
 */
export interface MyDetailsMessage {
  type: 'my-details';
  kind: DetailKind;
}

export type MyDetailsReply = string;

/** Service worker to offscreen document: one On_Device_Model prompt. */
export interface ModelRunMessage {
  type: 'model-run';
  prompt: string;                                // fixed instructions plus the Page_Outline as delimited JSON
  schema: Record<string, unknown>;               // JSON schema, used as the responseConstraint
  timeoutMs: number;                             // the offscreen document aborts the prompt after this long
}

/** Service worker to offscreen document: what does `LanguageModel.availability()` say in your context? (task 24.3) */
export interface ModelStatusMessage {
  type: 'model-status';
}

export interface ModelStatusReply {
  availability: 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'missing' | 'error';
}

export type ModelRunReply =
  | { ok: true; json: unknown }
  | { ok: false; error: string };                // the error's name only, never page text (design.md "Error Handling")

/**
 * Content script to service worker, from the User's press of the microphone button (task 23.2).
 * The service worker records only while "Talk to me" is on, Gemini is chosen, and a key is saved.
 * The reply comes after the recording ends and Gemini has written down what was said.
 */
export interface VoiceStartMessage {
  type: 'voice-start';
}
/** Content script to service worker: the User's second press, or a close. Stops the tab's own recording only. */
export interface VoiceStopMessage {
  type: 'voice-stop';
  cancel?: boolean;                              // true for a close: the recording goes to no one
}
/**
 * What the tab gets for a voice question: the heard words after cleanQuestion(), '' when Gemini
 * heard no words, or why there are none. It never holds audio.
 */
export type VoiceResult =
  | { ok: true; text: string }
  | { ok: false; problem: 'off' | 'no-permission' | 'busy' | 'failed' };
/**
 * Content script to service worker (task 23.3, 24.1): read this shown answer aloud with Gemini's
 * natural voice. The tab sends it only for a shown answer or Page_Summary, while "Read my words
 * out loud" is on and Gemini is chosen. The service worker checks the settings again, gets the
 * audio from Gemini, and has the offscreen document play it, so the audio never reaches the tab
 * and Chrome's autoplay rule for Pages does not apply. The reply comes once the sound has started.
 */
export interface SpeakMessage {
  type: 'speak';
  text: string;                                  // the shown answer text only, never the "Answered by" line
  speechId: string;                              // the tab's name for this reading, so a late event for an older text is dropped
}
// off: the natural voice isn't set up, so the tab reads with the local voice; muted: "Read my
// words out loud" is off, so nothing is read; failed: Gemini or the playing failed
export type SpeakReply =
  | { ok: true }
  | { ok: false; problem: 'off' | 'muted' | 'failed' };
/**
 * Content script to service worker (task 24.6): get the speech for a fixed sentence ready (the
 * offer) while it is shown, so it plays at once when it is read. The service worker fetches the
 * audio and keeps it in memory. It plays nothing, and it ignores any text that is not one of
 * the fixed sentences. There is no reply that matters.
 */
export interface WarmVoiceMessage {
  type: 'warm-voice';
  text: string;
}
/** Content script to service worker: stop the natural voice for this tab now (a new text, a close, or a stop). */
export interface StopSpeechMessage {
  type: 'stop-speech';
}
/**
 * Content script to service worker (task 24.4): the natural voice did not start in time, so the
 * tab is about to read with the local voice. The service worker writes it down in
 * `lastVoiceProblem`, and the reply says so, because the local voice starts only after that.
 * It holds no free text from the tab.
 */
export interface VoiceProblemMessage {
  type: 'voice-problem';
  step: 'wait';
}
/** Caregiver_Panel to service worker (task 24.4): run the "Try the voice" test with a fixed sentence. */
export interface TestVoiceMessage {
  type: 'test-voice';
}
/** The step of the natural voice that failed. `wait` is the tab's wait for the first sound. */
export type VoiceStep = 'request' | 'offscreen' | 'playback' | 'wait';
/** Why the natural voice failed last, in chrome.storage.session under `lastVoiceProblem` (task 24.4). */
export interface VoiceProblem {
  step: VoiceStep;
  detail: string;                                // the HTTP status, the error name and message, or '' for a wait; never the key
  /** Chrome's own error text for a message that got no answer, or a note that the reply was undefined (task 24.8). */
  chrome?: string;
  at: number;                                    // Date.now()
}
/**
 * What each step of one reading did (task 24.4), for the "Try the voice" test and for the
 * Speaker's own record of a failure. A step after the first failure has no entry.
 */
export interface VoiceTrace {
  request: { ok: boolean; status?: number; error?: string; ms: number; model: string; voice: string; bytes: number };
  offscreen?: { ok: boolean; created: boolean; reasons: string[]; error?: string };
  playback?: { ok: boolean } & PlayDetail;
  /** The first step that failed, or nothing when the voice works. */
  failed?: { step: Exclude<VoiceStep, 'wait'>; detail: string; chrome?: string };
  /** A newer reading or a stop ended this one before it played. That is no failure. */
  stopped?: true;
}
/** Service worker to content script: the natural voice that started for `speechId` has ended, or failed while playing. */
export interface SpeechEndedMessage {
  type: 'speech-ended';
  speechId: string;
}
/**
 * Service worker to offscreen document (task 24.1, 24.4): play this speech. Only the service
 * worker may send it. The reply says `started` once sound plays, or `error`; the end comes later
 * in an AudioEventMessage. With `untilEndMs`, which only the "Try the voice" test sends, the
 * reply waits for the end of the sound, and no AudioEventMessage is sent.
 */
export interface PlayAudioMessage {
  type: 'play-audio';
  audio: string;                                 // a whole WAV file (16-bit mono PCM) as base64, which an <audio> element plays
  sampleRate: number;
  speechId: string;
  tabId: number;                                 // the tab that asked, so the offscreen document names it in each event and in a stop
  timeoutMs: number;                             // the offscreen document gives up on a start that takes longer
  untilEndMs?: number;                           // the longest wait for the end of the sound, for the test only
}
/** Service worker to offscreen document: stop the sound of this tab now, with no event back. Another tab's sound goes on. */
export interface StopAudioMessage {
  type: 'stop-audio';
  tabId: number;
}
/** What the offscreen document saw while it played one speech (task 24.4). */
export interface PlayDetail {
  /** The <audio> element, the Web Audio backup, or neither when nothing could play. */
  via: 'audio-element' | 'web-audio' | 'none';
  started: boolean;
  ended: boolean;
  /** The element's state ("playing", "paused", "ended") or the AudioContext's ("running", "suspended", "closed"). */
  state: string;
  /** The browser's error when the <audio> element could not play, even when the backup then did. */
  errorName?: string;
  errorMessage?: string;
  startMs: number;                               // from the play message to the first sound
  playMs: number;                                // from the first sound to its end, 0 until it ends
}
export interface PlayAudioReply {
  event: 'started' | 'error';
  detail?: PlayDetail;
}
/**
 * Offscreen document to service worker: the sound for `speechId` ended, broke while playing, or
 * was replaced by a newer one. The service worker passes it on to the tab, and keeps nothing,
 * because it may have stopped and started again while the sound played.
 */
export interface AudioEventMessage {
  type: 'audio-event';
  event: 'ended' | 'error';
  speechId: string;
  tabId: number;
}
/**
 * Offscreen document to service worker (task 24.8): its message listener is registered, so
 * messages sent to it from now on get an answer. The service worker waits for it, for up to 2
 * seconds, after it opens the document.
 */
export interface OffscreenReadyMessage {
  type: 'offscreen-ready';
}
/**
 * Service worker to offscreen document: record one voice question (task 23.2). Only the service
 * worker may send it. The reply comes when the recording ends.
 */
export interface RecordStartMessage {
  type: 'record-start';
  maxMs: number;                                 // VOICE_MAX_MS
  silenceMs: number;                             // VOICE_SILENCE_MS
}
/** Service worker to offscreen document: stop the recording now. */
export interface RecordStopMessage {
  type: 'record-stop';
}
// audio: base64 data of one recording, which the service worker sends to Gemini once and drops
export type RecordReply =
  | { ok: true; audio: string; mimeType: string }
  | { ok: false; error: 'no-permission' | 'busy' | 'failed' };
/**
 * Caregiver_Panel to service worker (21.4): run the built-in sample outline through the chosen
 * chain, or through one provider alone. The service worker accepts it only from an extension page.
 */
export interface TestHelperMessage {
  type: 'test-helper';
  mode: 'chosen' | 'cloud' | 'on-device' | 'rules';
}

export type TestHelperReply =
  // model: the id of the Gemini model that answered, when Gemini did (22.5)
  | { ok: true; summary: string; answeredBy: HelperName; ms: number; cloudProblem?: CloudProblem; model?: string; answerNote?: AnswerNote }
  // cloud: Gemini had no key or didn't answer; on-device-not-ready: the On_Device_Status isn't "ready"
  | { ok: false; error: 'cloud' | 'on-device-not-ready' | 'on-device' | 'none'; ms: number; cloudProblem?: CloudProblem };

export type ContentToWorkerMessage =
  | PageStartMessage
  | WatchEventMessage
  | RememberErrorsMessage
  | NoteSubmitMessage
  | TakeSubmitMessage
  | HelpRequestMessage
  | ScamCheckMessage
  | WarningEventMessage
  | ContactsMessage
  | MyDetailsMessage
  | VoiceStartMessage
  | VoiceStopMessage
  | SpeakMessage
  | StopSpeechMessage
  | WarmVoiceMessage
  | VoiceProblemMessage
  | SummonMessage;

export type WorkerToContentMessage =
  | SettingsChangedMessage
  | OfferDecisionMessage
  | PingMessage
  | SummonMessage
  | ExplainSelectionMessage
  | GetSelectionMessage
  | SpeechEndedMessage
  | WarningEventMessage;

export type WorkerToOffscreenMessage = ModelRunMessage | ModelStatusMessage | RecordStartMessage | RecordStopMessage | PlayAudioMessage | StopAudioMessage;

export type OffscreenToWorkerMessage = AudioEventMessage | OffscreenReadyMessage;

export type PanelToWorkerMessage = TestHelperMessage | TestVoiceMessage;

export type Message = ContentToWorkerMessage | WorkerToContentMessage | WorkerToOffscreenMessage | OffscreenToWorkerMessage | PanelToWorkerMessage;

/** The reply that each message type gets. */
export interface ReplyMap {
  'page-start': PageStartReply;
  'settings-changed': void;
  'watch-event': WatchEventReply;
  'remember-errors': RememberErrorsReply;
  'note-submit': void;
  'take-submit': TakeSubmitReply;
  'offer-decision': void;
  ping: void;
  summon: SummonReply;
  'explain-selection': SummonReply;
  'get-selection': GetSelectionReply;
  'help-request': HelpResult;
  'scam-check': ScamCheckReply;
  'warning-event': void;
  contacts: ContactsReply;
  'my-details': MyDetailsReply;
  'model-run': ModelRunReply;
  'model-status': ModelStatusReply;
  'test-helper': TestHelperReply;
  'voice-start': VoiceResult;
  'voice-stop': void;
  speak: SpeakReply;
  'stop-speech': void;
  'warm-voice': void;
  'voice-problem': void;
  'test-voice': VoiceTrace;
  'speech-ended': void;
  'play-audio': PlayAudioReply;
  'stop-audio': void;
  'audio-event': void;
  'offscreen-ready': void;
  'record-start': RecordReply;
  'record-stop': void;
}

export type ReplyOf<M extends Message> = ReplyMap[M['type']];
