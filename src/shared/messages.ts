// Messages between the content script, the service worker, and the offscreen document
// (design.md "Messages between contexts"). Only help-request, scam-check, and model-run carry
// a Page_Outline, and no message has a property for a form field value (6.1 to 6.4).
import type {
  CoreWarningType,
  Decision,
  GuidanceStep,
  PageOutline,
  PageSummary,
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
  visible: boolean;                              // whether the Page is a Visible_Page
}

/** Service worker to every tab, after a setting changes (13.4). */
export interface SettingsChangedMessage {
  type: 'settings-changed';
  settings: TabSettings;
}

/** Content script to service worker. The reply is the offer decision. Never carries key values (1.6). */
export type WatchEventMessage = { type: 'watch-event'; pageKey: string } & (
  | { kind: 'signal'; signal: StruggleSignal }
  | { kind: 'typing'; typing: boolean }
  | { kind: 'visibility' }                       // asks again after visibilitychange; the service worker works out Visible_Page
  | { kind: 'bubble'; shown: boolean }
  | { kind: 'offer'; outcome: 'accepted' | 'dismissed' | 'closed' }
  | { kind: 'sync'; typing: boolean; bubbleShown: boolean }   // at retryAt, and in place of a signal whose reply was lost
);

export interface WatchEventReply {
  decision: Decision;
  visible: boolean;
}

/** Service worker to content script, for a toolbar click or the summon-ghost shortcut. */
export interface SummonMessage {
  type: 'summon';
  source: 'toolbar' | 'shortcut';                // only the shortcut moves keyboard focus (14.11)
}

export interface SummonReply {
  summoned: boolean;                             // false for a shortcut press that only moved focus (14.8), which sets no resetAt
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
      shownWarning?: { type: CoreWarningType; brand?: string };   // a lookalike-site or tech-support warning shown on this Page (4.12)
    }
  | { task: 'steps' }
);

export type HelpResult = { type: 'help-result'; requestId: string } & (
  | { ok: true; task: 'summary'; summary: PageSummary }
  | { ok: true; task: 'steps'; steps: GuidanceStep[] }
  | { ok: false }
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

/** Service worker to offscreen document: one On_Device_Model prompt. */
export interface ModelRunMessage {
  type: 'model-run';
  prompt: string;                                // fixed instructions plus the Page_Outline as delimited JSON
  schema: Record<string, unknown>;               // JSON schema, used as the responseConstraint
}

export type ModelRunReply =
  | { ok: true; json: unknown }
  | { ok: false; error: string };                // the error's name only, never page text (design.md "Error Handling")

export type ContentToWorkerMessage =
  | PageStartMessage
  | WatchEventMessage
  | HelpRequestMessage
  | ScamCheckMessage
  | WarningEventMessage
  | ContactsMessage;

export type WorkerToContentMessage = SettingsChangedMessage | SummonMessage | WarningEventMessage;

export type WorkerToOffscreenMessage = ModelRunMessage;

export type Message = ContentToWorkerMessage | WorkerToContentMessage | WorkerToOffscreenMessage;

/** The reply that each message type gets. */
export interface ReplyMap {
  'page-start': PageStartReply;
  'settings-changed': void;
  'watch-event': WatchEventReply;
  summon: SummonReply;
  'help-request': HelpResult;
  'scam-check': ScamCheckReply;
  'warning-event': void;
  contacts: ContactsReply;
  'model-run': ModelRunReply;
}

export type ReplyOf<M extends Message> = ReplyMap[M['type']];
