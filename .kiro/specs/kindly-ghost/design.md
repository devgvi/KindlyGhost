# Design Document

## Overview

Kindly Ghost is a Chrome extension (Manifest V3) for adults aged 65 and over and other non-technical users. It uses that one name in Chrome and in the Project_Story (Key Decision 6). The Ghost, an original ghost-paperclip character, notices when the User seems stuck on a Page, offers calm help in Plain_Language one step at a time, and warns about common scams. The project brings back an old idea, a helper that steps in when you're stuck, and fixes its main flaw with strict, testable limits on interruptions: the Offer_Budget, the Dismissal cooldown, the Active_Typing rule, and Quiet_Mode. A Caregiver sets up the Ghost_Extension in the Caregiver_Panel and chooses how much help it gives.

The scope is desktop Google Chrome and English text. Mobile browsers and other languages are out of scope, with French as a stretch goal. The Ghost_Extension never acts for the User. It dispatches no click, keyboard, input, change, or submit events to host Page elements, and it leaves every field change, form submission, navigation, and tab closing to the User (Requirement 5 criteria 15 and 16).

Page text stays on the User's computer by default. The Helper uses the On_Device_Model or the Local_Fallback, and the only exception is a Caregiver_Message that the User sends from the User's own app (Requirement 7 criterion 3). The Cloud_Model is opt-in and receives only the Page_Outline of Pages with Share_Consent. The Page_Outline never contains form field values, and the Watcher replaces card and ID numbers in its text with a placeholder. Settings, the Governor_State, and the Warning_History are kept in `chrome.storage.local`, which does not sync.

### Core modules

| Module | Location | Job |
|---|---|---|
| Watcher | Content script in each Page | Records Struggle_Signals from event types, times, and targets, never key values, and builds the Page_Outline without field values. |
| Interruption_Governor | Service worker | A pure decision function (Requirement 3 criterion 11) computes Struggle_Confidence and allows or denies each Unsolicited_Offer. The service worker keeps one Governor_State for all tabs. |
| Helper, with the Local_Fallback | Service worker, with On_Device_Model calls in an offscreen document | Turns the Page_Outline into a Page_Summary and Guidance_Steps with the On_Device_Model, the Cloud_Model, or the Local_Fallback. |
| Scam_Detector | Content script for the Local_Scam_Rules, service worker for AI_Model checks | Checks the domain against the bundled Brand_List and the Page for Tech_Support_Scam_Patterns, and asks an AI_Model only about an Ambiguous_Case. |
| Ghost_UI | Overlay drawn by the content script | Shows the Ghost, the Speech_Bubble, and the Spotlight, and reads text aloud with Local_Voices. |
| Caregiver_Panel | Extension options page | Shows and saves every setting, and shows the On_Device_Status, the model download button, and the Warning_History. |
| Warning_History | `chrome.storage.local` | Keeps at least the 1,000 most recent Scam_Warnings on the User's computer for the Caregiver to review. |

### Optional modules

- Stretch_Warnings (Requirement 11): extra Scam_Detector rules named insecure-page, scam-payment, remote-access, one-time-code, pressure-language, unexpected-download, email-link, and checkout-check. Each is a separate rule module that the build includes or leaves out, and each follows the core Scam_Warning rules (Requirement 11 criterion 9).
- Voice_Input (Requirement 2 criterion 7, Requirement 12 criteria 9 and 10): the User answers the Ghost by voice, with speech recognized on the User's computer. The core build requests no microphone access, and a build with Voice_Input asks for it only after the User turns Voice_Input on.
  - Notes on 12.8 to 12.10 for "Ask by voice" (task 23.2). The Voice_Input module is the "Talk to me" setting (`talkToMe`, off by default), available only while Gemini is chosen. Saying "no" to an offer (2.7) is not part of it: the microphone button only asks questions. 12.8 holds: the manifest has no microphone entry, and `getUserMedia` is called only in two places, the settings page's permission step (`askMicrophone()` in `src/panel/ai.ts`, which stops every track at once) and the offscreen recorder (`src/offscreen/recorder.ts`). A content script never calls it, so no website ever shows a microphone prompt. 12.9 holds: the settings page asks for the microphone only when the Caregiver or the User turns "Talk to me" on, and a refusal keeps the setting off. The grant belongs to the extension's origin, so the offscreen document, opened with the `USER_MEDIA` reason, can use it without a prompt of its own. 12.10 is changed on purpose: speech is not recognized on the User's computer. Only while the User presses the microphone button in the Speech_Bubble, which shows only with "Talk to me" on, Gemini chosen, and no Scam_Warning card shown, the offscreen document records one mono `MediaRecorder` clip of at most VOICE_MAX_MS (15 s), which stops on a second press or after VOICE_SILENCE_MS (2 s) of silence, and stops every track as it ends. The service worker, the only sender that the offscreen document accepts `record-start` and `record-stop` from, sends the clip once to Gemini as base64 `inlineData` with the fixed TRANSCRIBE_INSTRUCTIONS and a schema with one `text` field (`buildTranscribeRequest()`), with the same primary-then-backup models, and holds no page text in that request. The audio is then dropped, and a recording cancelled by a close or a closed tab is sent nowhere. The heard words, cleaned by `cleanQuestion()`, show as "I heard: …" in the "Ask me" box, and go as a 23.1 question after HEARD_SEND_MS (1.5 s) unless the User presses "Don't send yet" or changes them.

## Key Decisions

### 1. On-device model: Chrome's Prompt API

- Choice: the On_Device_Model is Chrome's Prompt API (`LanguageModel`, which runs Gemini Nano). Guidance_Steps and Ambiguous_Case verdicts come back as JSON through a JSON-schema `responseConstraint`, so the Helper and the Scam_Detector read structured fields instead of parsing free text.
- Reason: the model runs on the User's computer, which keeps the private default (Requirement 7 criteria 2 and 3). Extensions can use it from Chrome 138 (web pages only from Chrome 148).
- On_Device_Status comes from `LanguageModel.availability()`:

| `availability()` result | On_Device_Status |
|---|---|
| `"available"` | "ready" |
| `"downloadable"` | "needs a download" |
| `"downloading"` | "downloading" |
| `"unavailable"`, no `LanguageModel` global, or Chrome below 138 | "cannot run" |

- Download: `create()` needs user activation to start the download, so the Caregiver_Panel calls `LanguageModel.create()` from the click handler of its download button (Requirement 7 criterion 10).
- Where calls run: in an offscreen document that the service worker opens when needed. Open point: confirm in an early spike whether the service worker can call `LanguageModel` directly. If it can, the offscreen document is not needed.
- Alternative considered: the Summarizer API, stable from Chrome 138. It returns only free text, so it cannot produce Guidance_Steps, and it runs on the same Gemini Nano model, so it works on no more computers than the Prompt API.
- Sources: [Prompt API in extensions](https://developer.chrome.com/docs/extensions/ai/prompt-api), [Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api), [Offscreen documents](https://developer.chrome.com/docs/extensions/reference/api/offscreen).

### 2. Local_Fallback: rule-based templates

- Choice: the Local_Fallback builds Page_Summaries and Guidance_Steps from the Page_Outline with fixed rules and Plain_Language sentence templates, without any AI_Model. The rules work out what the Page is for and what it wants from signals such as a password field, payment fields, a cookie dialog, Form_Errors, and empty required fields. Guidance_Steps follow a fixed order: an open dialog first, then fields that Form_Errors point to, then empty required fields in page order, then the form's submit button.
- Reason: the Local_Fallback runs often, because the Prompt API's hardware bar is high. The Prompt API needs Windows 10 or 11, macOS 13 or later, Linux, or ChromeOS on a Chromebook Plus; 22 GB free on the volume that holds the Chrome profile; and a GPU with more than 4 GB of VRAM, or at least 16 GB of RAM and 4 CPU cores. The first download needs an unmetered connection, and Chrome removes the model when free space falls below 10 GB. A laptop with 8 GB of RAM and no such GPU cannot run it. The templates are also deterministic, so property tests can check their output directly.
- Sources: [Prompt API hardware requirements](https://developer.chrome.com/docs/extensions/ai/prompt-api), Requirement 7 criteria 11, 12, and 14.

### 3. Cloud_Model: Google Gemini API

- Choice: the Cloud_Model is the Google Gemini API, called from the service worker behind a `ModelProvider` interface. The On_Device_Model and the Local_Fallback implement the same interface, so the Helper runs the Requirement 7 fallback chain over an ordered list of providers. Requests ask for structured JSON output with a response schema, and the model id lives in one constant. The API key is stored only in `chrome.storage.local` and sent only to Google, in the `x-goog-api-key` request header rather than in a URL.
- Reason: Requirement 7 criterion 4 makes the Caregiver_Panel name the provider, and Requirement 15 criterion 5 keeps "Microsoft" out of the Built_In_Text, so the provider cannot be a Microsoft service. Gemini and the Prompt API both take a schema for structured JSON answers, so each answer shape is defined once.
- Fallback: a Cloud_Model request that returns an error, cannot reach Google, or gets no answer within CLOUD_TIMEOUT_MS (20 seconds) falls back to the On_Device_Model when the On_Device_Status is "ready". It falls back to the Local_Fallback when the status is not "ready" or the On_Device_Model returns an error (Requirement 7 criterion 14). Ambiguous_Case checks on Pages without Share_Consent never go to the Cloud_Model (Requirement 8 criterion 20).
- Open point: Google's terms let it use requests on the unpaid tier to improve its products. Confirm the current terms before release, and if they still say this, have the Requirement 7 criterion 4 explanation recommend a key from a paid project.
- Sources: [Gemini API structured output](https://ai.google.dev/gemini-api/docs/structured-output), [chrome.storage](https://developer.chrome.com/docs/extensions/reference/api/storage), Requirement 7 criteria 4, 5, 7, and 14.

### 4. Voice_Output: Web Speech synthesis with Local_Voices

- Choice: the Ghost_UI reads text aloud with `speechSynthesis`, using only voices whose `localService` is `true`, in both Model_Location choices. Chrome can load the voice list late, so the Ghost_UI and the Caregiver_Panel check the list again on the `voiceschanged` event. The manifest requests no microphone permission.
- Reason: `localService` is `true` only for voices from a local speech service, which matches Local_Voice (Requirement 12 criterion 2). Voice is output only (Requirement 12 criteria 7 and 8).
- Open point: since Chrome 71, `speechSynthesis.speak()` can fail with a "not-allowed" error in a frame that has had no user activation. A lookalike-site Scam_Warning can appear before the User clicks the Page, so the early spike must test reading aloud in that case. If it fails, use `chrome.tts` (the `tts` permission) with voices whose `remote` flag is `false`.
- Sources: [SpeechSynthesisVoice.localService](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService), Requirement 12 criteria 2, 3, and 8.

### 5. Ask someone I trust: mailto:, sms:, and Copy

- Choice: the Message_Preview offers send by email as a `mailto:` link and send by text message as an `sms:` link, each with the Caregiver_Message as the body, plus Copy to the clipboard. The User presses Send in the User's own app, and no server takes part.
- Reason: Requirement 9 criteria 6 and 12 forbid the Ghost_Extension from sending the message itself or calling a server of its own. Many desktop computers have no app that handles `sms:` links, so Copy and the note in Requirement 9 criterion 13 cover the case where no app opens.
- Sources: [RFC 6068 (mailto)](https://www.rfc-editor.org/rfc/rfc6068), [RFC 5724 (sms)](https://www.rfc-editor.org/rfc/rfc5724), Requirement 9 criteria 3 to 6, 12, and 13.

### 6. Product and project name: "Kindly Ghost"

- Choice: "Kindly Ghost" is the product name and the project name everywhere: the manifest `name`, the toolbar tooltip (`action.default_title`), the Ghost_UI, the Caregiver_Panel, and the Project_Story.
- Reason: Requirement 15 criteria 3 and 5 keep every Microsoft_Mark out of the product name and the Built_In_Text, criterion 4 keeps every Microsoft_Mark out of the Project_Story, and criterion 7 names the product and the project only as "Kindly Ghost".
- Sources: Requirement 15 criteria 3 to 5 and 7.

### 7. Stack: TypeScript, Manifest V3, Vite, Vitest with fast-check, axe-core

- Choice: TypeScript for all code, a Manifest V3 extension bundled with Vite, unit and property tests in Vitest with fast-check, and accessibility scans with axe-core.
- Reason: shared TypeScript message types catch contract errors between the content script, the service worker, the offscreen document, and the Caregiver_Panel. fast-check is the library that the requirements suggest for the Property_Test_Suite, Vitest reuses the Vite configuration, and axe-core is the engine behind the axe scans in Requirement 16 criteria 6 and 12.
- Sources: [fast-check](https://fast-check.dev/), [Vitest](https://vitest.dev/), [Vite](https://vite.dev/), [axe-core](https://github.com/dequelabs/axe-core), Requirement 16 criteria 5, 6, 8, and 16.

## Architecture

The Ghost_Extension runs in five Chrome contexts: a content script in each tab, the service worker, an offscreen document, the options page, and the `restricted.html` toolbar popup. The diagram shows which modules run in each context and which data crosses between them.

```mermaid
flowchart LR
  subgraph CS["Content script, top frame of each tab"]
    W["Watcher"]
    LSR["Local_Scam_Rules and Brand_List"]
    subgraph SR["Closed shadow root"]
      UI["Ghost_UI"]
    end
  end
  subgraph SWK["Service worker"]
    GOV["Interruption_Governor host"]
    HR["Helper router: on-device, cloud, Local_Fallback"]
    SDC["Scam_Detector coordinator"]
    ST[("Settings and storage")]
  end
  OD["Offscreen document: On_Device_Model calls"]
  CP["Options page: Caregiver_Panel"]
  RP["Toolbar popup: restricted.html, the Restricted_Page message"]
  GEM["Gemini API: Cloud_Model"]
  W -->|Struggle_Signals, typing and visibility changes| GOV
  GOV -->|offer decision| UI
  W -->|Page_Outline after Share_Consent| HR
  HR -->|Page_Summary, Guidance_Steps| UI
  LSR -->|clear match| UI
  LSR -->|Ambiguous_Case with Page_Outline| SDC
  UI -->|Scam_Warning shown or closed| SDC
  HR & SDC -->|Page_Outline| OD
  HR & SDC -->|Page_Outline of Pages with Share_Consent| GEM
  GOV & SDC --- ST
  CP ---|settings, Warning_History| ST
  RP ---|Text_Size| ST
```

- Content script: runs at `document_start` in the top frame of every Page, so the Watcher's listeners and the lookalike-site check start before the Page's HTML is parsed. Content scripts never call `chrome.storage`; they get settings by message, without the Cloud_Model API key. Open point: the content script does not see fields and clicks inside iframes, such as some hosted card-payment boxes. If the checkout test in Requirement 16 criterion 10 needs them, add frame Watchers that report field descriptions, never values, to the top frame through the service worker.
- Ghost_UI: one host element with a closed shadow root, so host Page scripts cannot read into it through `shadowRoot`. Its stylesheet resets inherited styles with `all: initial` and sizes text in `px` from Text_Size, because `rem` follows the host Page's root font size (Requirement 14 criteria 5, 6, and 10).
- Service worker: Chrome stops it after about 30 seconds without events, so no state lives only in its memory. `chrome.storage.local` holds the settings, the Governor_State, Scam_Warning close times, and the Warning_History. `chrome.storage.session` holds Struggle_Signals, Share_Consent, and which tabs show a Speech_Bubble; it stays in memory until Chrome closes or the Ghost_Extension is reloaded or updated.
- Interruption_Governor host: runs one decision at a time, and on allow it saves the Unsolicited_Offer time and marks the tab's Speech_Bubble as shown before it replies, so two tabs cannot both take the last place in the Offer_Budget. It decides again whenever an input changes. For denials that end with time, such as the Dismissal cooldown or an old offer leaving the Rolling_Hour, the decision carries the end time and the content script asks again then, because Chrome drops service worker timers when it stops the worker.

### Main flows

**Struggle to Page_Summary**
1. The Watcher sends a Struggle_Signal in a `watch-event`. The service worker runs the Interruption_Governor's `decide()` over the Page_Key, the Page's Struggle_Signals, the Governor_State, the Offer_Budget and Quiet_Mode settings, the Visible_Page and Speech_Bubble state, and the current time (Requirement 3 criterion 11).
2. On allow, the host saves the offer time, and the Ghost_UI shows the Unsolicited_Offer without moving keyboard focus. The Page's earlier Struggle_Signals stop counting from then on (Requirement 1 criterion 10).
3. When the User accepts, which gives Share_Consent, the Watcher builds the Page_Outline as the Page is at that moment and sends it in a `help-request`. No Page_Outline is built for help before this point (Requirement 2 criterion 2).
4. The Helper router tries the providers in the Requirement 7 order and returns a `help-result` with the Page_Summary, which the Ghost_UI shows with the Next_Step_Button. The content script keeps the 20-second limit and drops late results by request id (Requirement 4 criteria 6, 8, and 10).

**Page load to Warning_History**
1. At `document_start`, the content script sends `page-start` and gets back the settings and the Scam_Warning types closed for this Page_Key in the last 10 minutes (Requirement 8 criterion 15).
2. The Local_Scam_Rules check the domain against the Brand_List at once, and check the Page content for Tech_Support_Scam_Patterns as it changes. A clear match shows the Scam_Warning with no AI_Model request (Requirement 8 criteria 4 and 6).
3. For an Ambiguous_Case, the content script sends a `scam-check` with the Page_Outline. The coordinator asks the Cloud_Model only while Model_Location is Cloud_Model and the Page has Share_Consent, and otherwise asks the On_Device_Model when the On_Device_Status is "ready". With no verdict within 20 seconds, the content script decides with the Ambiguous_Case rules alone (Requirement 8 criteria 8 and 20).
4. When the Ghost_UI shows a Scam_Warning, the content script sends a `warning-event`, and the coordinator adds one Warning_History entry with the time, the host name, the warning type, and the warning text (Requirement 10 criteria 1 and 4).

### Messages between contexts

| Message | From → to | Carries |
|---|---|---|
| `page-start`, `settings-changed` | Content script ↔ service worker | Page_Key and domain. The reply, and each later `settings-changed` push to every tab, carries the settings without the API key (Requirement 13 criterion 4). |
| `watch-event` | Content script → service worker | A Struggle_Signal (type, Page_Key, time, weight), a change in Active_Typing, Visible_Page, or Speech_Bubble state, or an offer accepted, dismissed, or closed. Never key values. The reply is the offer decision. |
| `offer-decision` | Service worker → content script | The offer decision for the tab's Page, made again after a change that affects every Page, sent only for an allow or a denial with `retryAt`. The content script handles it as a `watch-event` reply and always calls `sendResponse()`, because an unanswered message counts as a tab without a content script (1.9). |
| `ping` | Service worker → content script | Nothing. Sent when Chrome reports a tab with a typing or Speech_Bubble flag as loading, to learn whether a content script with a started Watcher still runs in its top frame. The content script calls `sendResponse()` and does nothing else. A tab without one rejects the message, and the host then clears the tab's flags (3.4, 3.9). |
| `remember-errors`, `note-submit`, `take-submit` | Content script ↔ service worker | Repeated_Error's fingerprint store (1.3): the Form_Error fingerprints collected on a Page_Key, a note that the User sent a form, and the new document's question whether the one before sent one. The replies say how many of the fingerprints the tab had seen on that Page_Key, and whether a form was sent. A fingerprint is redacted page text or a field label, never a field value. |
| `summon` | Service worker → content script | A Summon from the toolbar button or the `summon-ghost` shortcut, and which one, because only the shortcut moves keyboard focus (Requirement 14 criterion 11). |
| `help-request`, `help-result` | Content script ↔ service worker | The reason (accept, Summon, continue-helping, or try-again), a request id, and the Page_Outline. The result is a Page_Summary, Guidance_Steps, or a failure. A `question` request (task 23.1) also holds the typed question, trimmed, redacted with `redactNumbers()`, and cut to QUESTION_MAX_CHARS, with up to QUESTION_HISTORY_MAX earlier turns from the same Speech_Bubble, kept in memory only; its result is 1 to 3 sentences and an optional target, grounded in the outline and then in the document. |
| `scam-check` | Content script ↔ service worker | The kind of scam signs and the Page_Outline. The reply is confirm, reject, or no answer. |
| `warning-event` | Content script → service worker | A Scam_Warning shown (time, host name, type, text) or closed (Page_Key, type, time). |
| `contacts` | Content script ↔ service worker | Sent when the User activates the Ask_Someone_Button. The reply is the Caregiver's name, email address, and phone number, so tabs hold them only while a Message_Preview is open. |
| `model-run` | Service worker ↔ offscreen document | A prompt built from the Page_Outline and a JSON schema. The reply is the model's JSON. |

Only `help-request`, `scam-check`, and `model-run` carry a Page_Outline, and a Cloud_Model request carries only fixed instructions and the Page_Outline (Requirement 6 criterion 4). No message type has a property for a form field value, and the Page_Outline describes each field only by label, type, required state, and filled-or-empty state (Requirement 6 criteria 1 to 3).

### Manifest permissions

- `storage`: `chrome.storage.local` for the settings, the Governor_State, Scam_Warning close times, and the Warning_History, and `chrome.storage.session` for per-tab state (Requirement 3 criterion 12, Requirement 10 criterion 5). At a few hundred bytes per entry, 1,000 Warning_History entries fit well inside the 10 MB quota, so `unlimitedStorage` is not requested.
- `offscreen`: opens the offscreen document that runs On_Device_Model calls (Key Decision 1). The service worker opens it on the first On_Device_Model request and reuses it, because Chrome allows one offscreen document per extension.
- `content_scripts` matching `<all_urls>` at `document_start`, with `host_permissions` for `<all_urls>`: the Watcher and the Local_Scam_Rules must run on every Page before the User asks for anything, and `activeTab` cannot do this because it grants access only after the User invokes the extension. The host permission also lets the service worker call the Gemini API.
- `scripting`: injects the content script into tabs that were already open when the Ghost_Extension was installed or updated, because Chrome injects manifest content scripts only into Pages loaded later. If injection fails, the tab shows a Restricted_Page, and the service worker shows the Requirement 4 criterion 11 message in the toolbar popup that the Restricted_Page popup bullet below describes.
- `commands` (a manifest key, not a permission): declares `summon-ghost`, the Summon keyboard shortcut, which the User can change at `chrome://extensions/shortcuts`. The `action` key adds the toolbar button titled "Kindly Ghost", and `options_ui` with `open_in_tab` opens the Caregiver_Panel from the button's right-click menu and from Chrome's extensions page (Requirement 13 criterion 8).
- Restricted_Page popup (the `action` API, which needs no permission): the manifest sets no `default_popup`, so a toolbar-button click fires `action.onClicked` as a Summon. For a toolbar-button click and a Summon shortcut press alike, when the Summon cannot reach a content script because injection is refused or the resent `summon` message still fails, the service worker calls `chrome.action.setPopup({ tabId, popup: 'restricted.html' })` and then `chrome.action.openPopup()`, which every extension can call from Chrome 127 ([Chrome extension news, July 2024](https://developer.chrome.com/blog/extension-news-july-2024)). Whether `openPopup()` resolves or throws, the service worker then clears that tab's popup with `setPopup({ tabId, popup: '' })`, so a later click on a normal Page still Summons. If `openPopup()` throws, it opens the same page in a small window with `chrome.windows.create({ type: 'popup', url: 'restricted.html' })`. It never loads the message in the restricted tab itself (Requirement 5 criterion 16). The page shows the Requirement 4 criterion 11 message in Plain_Language with an OK button that closes it. It uses the Ghost_UI text styles (BUBBLE_FONT, the fixed colors that meet 4.5:1, and BASE_FONT_PX × Text_Size / 100 from the saved settings), holds no Microsoft_Mark, and is covered by the axe scan.
- `downloads`, only under `optional_permissions` and only in builds with the remote-access or unexpected-download Stretch_Warning: the Caregiver_Panel requests it from a button click, and the module only reads download events, never pausing, cancelling, opening, or removing a download (Requirement 11 criterion 11).
- Hardening: `content_security_policy.extension_pages` limits `connect-src` to `'self'` and `https://generativelanguage.googleapis.com`, so the service worker and extension pages cannot reach any other host. The manifest lists no `web_accessible_resources`, because the Ghost_UI's sprites and styles are bundled into the content script as inline SVG and constructed stylesheets. A host Page therefore cannot probe for the extension's files, and the Page's own Content Security Policy has no file loads to block.
- Not requested: microphone access (no manifest entry, and no `getUserMedia` call outside the settings page's "Talk to me" permission step and the offscreen recorder, Requirement 12 criterion 8; the offscreen document gives the `USER_MEDIA` reason when it opens to record), `identity` (no sign-in; the Caregiver pastes the API key), `history` (each Page is judged on its own URL and content), and `chrome.storage.sync`. The `storage` permission would allow sync, so a lint rule rejects any use of `chrome.storage.sync` (Requirement 13 criterion 3).

### Source layout

```text
src/background/   Service worker entry: Interruption_Governor host, Helper router, Scam_Detector coordinator, settings and storage
src/watcher/      Struggle_Signal detection, Active_Typing, and the Page_Outline builder
src/governor/     Pure decide() and Struggle_Confidence, with no chrome.* use and no DOM access
src/helper/       ModelProvider implementations, prompts, JSON schemas, and the Local_Fallback templates
src/scam/         Local_Scam_Rules, the Brand_List, and stretch/ with one module per Stretch_Warning
src/ui/           Ghost_UI: the Ghost, the Speech_Bubble, the Spotlight, read-aloud, and the Message_Preview
src/panel/        Caregiver_Panel options page, including the Warning_History view
src/popup/        restricted.html: the toolbar popup that shows the Restricted_Page message
src/shared/       Message types, the settings schema, Page_Key, redaction, and the Page_Outline type
tests/property/   fast-check tests, one file per correctness property
tests/unit/       Vitest example and edge-case tests
tests/e2e/        Built-extension runs of the Requirement 16 flows and the hosted scam pages
tools/sprites/    The Ghost_Sprite_Source and the script that generates every Ghost animation state
.kiro/steering/   Plain-language rules and the WCAG checklist
.kiro/hooks/      Governor property tests on save, axe scan on Ghost_UI changes, sprite regeneration
```

`src/governor/` imports only from `src/shared/`, and neither folder uses the `chrome` global or the DOM, which ESLint rules enforce. The Interruption_Governor property tests (correctness properties 1 to 4) therefore run in plain Node without browser mocks. The entry files `src/content.ts` and `src/offscreen.ts` only connect modules to Chrome messaging.

## Components and Interfaces

Each subsection gives the component's interface, its algorithm, and the acceptance criteria it covers. Names in capitals, such as HESITATION_MS, are constants. Types used here without a definition, such as `PageOutline` and `GovernorState`, belong to Data Models, which also sets every constant in one table.

### Watcher

```ts
type SignalType = 'hesitation' | 'rage-click' | 'repeated-error' | 'abandoned-form';
interface StruggleSignal { type: SignalType; pageKey: string; time: number; weight: number }
type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
function pageKeyOf(url: URL): string;                 // src/shared/, also used by the service worker
function isFilled(el: FieldElement): boolean;         // the only code that reads field state
function classifyField(el: FieldElement): 'sensitive' | 'payment' | null;
function redactNumbers(text: string): string;
function buildOutline(doc: Document): PageOutline;    // only for help-request and scam-check
```

Signal detection:

- Events: capture-phase listeners on `window` for `keydown`, `pointerdown`, `click`, `input`, `change`, `submit`, and `invalid` read only the event's `type`, `isTrusted`, and `target`, plus the `button` of a `pointerdown`, which tells Rage_Click whether the press used the main mouse button. They take the time from `Date.now()`. They never read `key`, `code`, `data`, or a field's value, and an ESLint `no-restricted-properties` rule enforces this in `src/watcher/` (1.6). Untrusted events and events aimed at the Ghost_UI host element are ignored.
- Meaningful_Input is a `keydown` in an editable field (a text-like `input`, a `textarea`, or a `contenteditable` element), a `click` on a control, which also covers Enter and Space activation, or an `input` or `change` event on a form field. Active_Typing is true until TYPING_WINDOW_MS after the latest editable `keydown`. The Watcher reports `typing: true` when it turns true and `typing: false` when the window ends.
- Visible_Page: the service worker answers from `tab.active` and the window's `state` not being `"minimized"`, and the Watcher asks again on each `visibilitychange`, because Chrome can report `hidden` for a window that other windows cover.
- Form_Or_Dialog: a visible (`checkVisibility()`) form with an editable field, where editable fields outside any `form` count as one form; an open `dialog`; an element with role `dialog` or `alertdialog`; or a cookie banner, meaning a fixed or sticky element whose text matches COOKIE_WORDS and that holds a button. A `MutationObserver` re-checks at most once per animation frame.
- Hesitation (1.1): while a Form_Or_Dialog is open on a Visible_Page, a timer fires `settings.hesitationMs` (default HESITATION_MS) after the later of the state's start and the last Meaningful_Input, and records one signal. The next one needs a new Meaningful_Input or a new start of the state.
- Change to 1.1 (task 20.1): a form counts only when `isRealForm()` in `src/watcher/real-form.ts` finds a password box or at least 2 visible boxes that are not search boxes (`type="search"`, inside `role="search"`, or named or labeled search, query, or q), and a Hesitation counts only while a real form, one of its boxes, a dialog, or a cookie banner is at least partly inside the viewport, checked at the once-per-frame re-check. A trusted `scroll` or `wheel` event reaches `onEvent` with `meaningful: false` and restarts only the Hesitation timer, so no other detector treats it as Meaningful_Input.
- Rage_Click (1.2): `pointerdown` events on the same element (the target's nearest control, or the target itself) form a chain while each comes at most RAGE_WINDOW_MS after the previous one. A chain records one signal when its last RAGE_CLICKS presses span at most RAGE_WINDOW_MS, and later presses in the chain add none. Chrome fires no `click` on a disabled control but does fire `pointerdown`, so only trusted `pointerdown` events whose `button` is 0, the main mouse button, count. Keyboard presses do not count (`spikes/dom/FINDINGS.md`). A chain whose target is not a control (`nearestControl` is null) is a text selection, not a Rage_Click, when the document has a non-collapsed selection both as the chain reaches RAGE_CLICKS presses and after the next animation frame, so a double or triple click that selects text gives no signal. Chains on a control (such as a disabled button) and on text that leaves no selection still count, and the Watcher reads only `isCollapsed` and `rangeCount` of `window.getSelection()`, never the selected text.
- Repeated_Error (1.3): ERROR_SETTLE_MS after each `submit` or submit-button `click`, and once after the next load when a submit leads to a new document, the Watcher collects the visible Form_Errors. These are text with role `alert`, the `aria-describedby` or `aria-errormessage` text of a field with `aria-invalid="true"`, visible text in a form element whose class or id matches ERROR_CLASS_PATTERN, and an `invalid` event on a required field that `isFilled` reports empty. Each Form_Error whose fingerprint (its redacted text, or the field label for `invalid`) the tab has already seen on this Page_Key records one signal. The service worker keeps the fingerprints per tab in `chrome.storage.session`, so a reload does not reset them: the TabRecord's one `errorPrints` list holds the SHA-256 hash of each Page_Key and fingerprint together, so the same text on another Page_Key counts as new and no page text is stored. The list keeps the newest ERROR_PRINTS_MAX hashes and drops the oldest first. The TabRecord's `formSent` note says that the User sent a form from the tab's document, and the next document takes it once as it starts, to know whether to collect after its load.
- Abandoned_Form (1.4): a form starts on its first trusted `input` or `change` event and resets on `submit`. Idle time since the form's last Meaningful_Input grows only while the Page is a Visible_Page. At `settings.abandonMs` (default ABANDON_MS) the Watcher records one signal, and then none for that form until its next Meaningful_Input. A form that is no longer in the document when its idle time runs out records nothing, and the Watcher forgets it until its next `input` or `change` event. The editable fields outside any form, which count as one form, are skipped the same way when none of the fields that the User entered something in is still in the document.
- Each signal carries its type, the Page_Key, the time its condition was met, and SIGNAL_WEIGHTS[type] (1.5). Nothing is recorded while a Speech_Bubble is shown on the Page, including by timers that fall due then, and no signal whose condition was met while the latest Speech_Bubble was open is recorded after it closes (1.11). Detection makes no network request (6.7).
- Link to the Interruption_Governor host (`src/watcher/governor-link.ts`): the content script sends each signal, each Active_Typing change, each `visibilitychange`, and the Ghost_UI's Speech_Bubble and offer reports in `watch-event` messages, in the order they happen. Each reply, and each `offer-decision` message that the service worker sends after re-deciding, gives the Watcher the Visible_Page state, gives an allowed Unsolicited_Offer to the Ghost_UI, and for a time-bound denial sets a `sync` at `retryAt`. A `sync` also goes at start-up, on `prerenderingchange`, on a `pageshow` from the back-forward cache, and after a lost reply. The Ghost_UI reports every open and close of the Speech_Bubble with `setBubbleShown()`, reports a Dismissal with `reportOffer()` before the close that follows it, and shows allowed offers through the function that it sets with `setOfferHandler()`. An allowed offer that it does not show still counts against the Offer_Budget, and a `sync` clears its Speech_Bubble flag.

Page_Key and Page_Outline:

- Page_Key: `url.origin + url.pathname`, with a trailing slash removed from any path other than `/`. The query and fragment are dropped, so reset tokens and session ids in them never reach storage.
- `buildOutline` (2.2, 4.1) runs only for a `help-request` after Share_Consent or for a `scam-check`, and walks the DOM once in page order. It skips hidden elements, the Ghost_UI host, `script`, `style`, and `template`, and the text inside `textarea`, `select`, and `contenteditable` elements. It keeps the domain (`location.hostname`), the title, headings, text, buttons, links (text and host name only), dialogs (cookie banners marked), Form_Errors, and fields as `{selector, label, type, required, filled, kind, hasError}`.
- Every field, button, link, and dialog in the outline has a `selector` that the Watcher has checked matches only that element: `#id` when the id is unique, otherwise a `:nth-of-type` path. Labels come from `label`, `aria-labelledby`, `aria-label`, `placeholder`, `title`, and then `name`. The outline is capped at OUTLINE_MAX_CHARS by cutting body text first, so dialogs, Form_Errors, fields, and buttons always fit.
- Field values (6.1 to 6.3): `isFilled` is the only code that reads a field's `value`, `checked`, `selectedIndex`, or `files`, and it returns only a boolean. For a radio group it reports whether any radio is checked. Because no other code reads values, no value can reach storage, logs, messages, or the network.
- Field kinds (6.9): `classifyField` returns `'sensitive'` when `type` is `password`, when the `autocomplete` value has a token in SENSITIVE_AUTOCOMPLETE (such as `current-password`, `one-time-code`, `cc-number`, `cc-exp`, or `cc-csc`), or when the name, id, or label matches SENSITIVE_PATTERNS (password, PIN, one-time code, memorable word, card number, expiry, security code, social security, national insurance, passport). It returns `'payment'` when the name, id, or label matches PAYMENT_PATTERNS (account number, sort code, routing number, IBAN). Sensitive wins when both match, and a field never loses a kind during the Page's life, so a show-password button that changes `type` to `text` does not unmark it.
- Number redaction (6.11): `redactNumbers` runs on every string in the outline and replaces each match of CARD_NUMBER_PATTERN and ID_NUMBER_PATTERNS, such as a card number written in groups of four or a US social security number, with REDACTED_TEXT.

Covers 1.1 to 1.6, 1.11, 2.2, 4.1, 6.1 to 6.3, 6.7, 6.9, and 6.11.

### Interruption_Governor

```ts
interface DecideInput {
  pageKey: string;
  signals: readonly StruggleSignal[];   // this Page's signals, from chrome.storage.session
  state: GovernorState | null;          // null when it cannot be read or fails validation (3.13)
  settings: { offerBudget: number; quietMode: boolean } | null;  // null as for state
  visible: boolean;                     // the Page is a Visible_Page
  speechBubbleShown: boolean;           // a Speech_Bubble is shown on any Page, visible or not
  now: number;                          // epoch milliseconds, read by the host
}
type DenyReason = 'unreadable' | 'quiet' | 'typing' | 'hidden' | 'bubble' | 'budget' | 'cooldown' | 'confidence';
type Decision = { allow: true } | { allow: false; reason: DenyReason; retryAt?: number };
function decide(input: DecideInput): Decision;
function struggleConfidence(signals: readonly StruggleSignal[], pageKey: string, resetAt: number, now: number): number;
```

`GovernorState` holds `offerTimes` (the time of each recent Unsolicited_Offer), `dismissedAt` and `resetAt` (one time for each Page_Key), and `activeTyping`. `decide` applies these rules in order, and the first rule that matches returns a denial with its reason:

1. `state` or `settings` is `null`: `unreadable` (3.13).
2. `settings.quietMode` is on: `quiet` (3.5).
3. `state.activeTyping` is true: `typing` (3.4).
4. `visible` is false: `hidden` (3.8).
5. `speechBubbleShown` is true: `bubble` (3.9).
6. At least `settings.offerBudget` entries `t` in `offerTimes` have `now - t < ROLLING_HOUR_MS`: `budget` (3.1, 3.7). `retryAt` is the time at which the count falls below the Offer_Budget, and it is absent when the Offer_Budget is 0.
7. `now - state.dismissedAt[pageKey] < DISMISS_COOLDOWN_MS`: `cooldown` (2.6), with `retryAt` at `dismissedAt[pageKey] + DISMISS_COOLDOWN_MS`.
8. `struggleConfidence(...)` is at or below CONFIDENCE_THRESHOLD: `confidence` (1.8).
9. Otherwise `decide` returns `{ allow: true }` (1.9).

- Struggle_Confidence (1.7, 1.10): the sum of `weight` over the Page's signals with `resetAt < s.time <= now` and `now - s.time < SIGNAL_LIFETIME_MS`. `resetAt` is `state.resetAt[pageKey]`, the time of the latest Unsolicited_Offer or Summon on that Page_Key, or minus infinity when there is none. Data Models sets the weights so that one Hesitation signal alone crosses CONFIDENCE_THRESHOLD, and one Abandoned_Form signal alone stays at it.
- Clock changes: a time in `offerTimes` or `dismissedAt` that is later than `now` still counts as recent, so setting the clock back frees no budget and ends no cooldown early.
- Purity (3.11): `decide` reads only its input, never the clock, storage, or `chrome.*`, so the same input always gives the same Decision, and the property tests call it directly.
- State changes (the host in the service worker): on allow, the host appends `now` to `offerTimes` and sets `resetAt[pageKey]` to `now`. On a Summon it sets `resetAt[pageKey]`, and on a Dismissal it sets `dismissedAt[pageKey]`. When the stored time for that Page_Key is later than `now`, as after the clock is set back, the host keeps the stored time, so no limit ends early. Each change is one `chrome.storage.local.set` of the whole `governor` record (`offerTimes`, `dismissedAt`, `resetAt`), which also prunes `offerTimes` older than ROLLING_HOUR_MS, `dismissedAt` older than DISMISS_COOLDOWN_MS, and `resetAt` older than SIGNAL_LIFETIME_MS, keeping any time later than `now`. The record therefore survives tab closes, reloads, and browser restarts (2.6, 3.1). A missing record, as before the first offer, reads as an empty one, and a stored record that fails validation reads as `null` (3.13). A Summon or a Dismissal leaves a damaged record as it is, so every offer stays denied until the next browser start. Then the host's `runtime.onStartup` listener replaces the damaged record with an empty one, in turn with every decision. The empty record forgets the offers and Dismissals that the damaged one held.
- Per-tab flags: each tab's typing and Speech_Bubble flags live in `chrome.storage.session`, so a crash or restart cannot leave them stuck on. The host sets `activeTyping` while any tab's typing flag is set, and clears a tab's flags when the tab closes or loads a new document. Neither storage area syncs (3.12, 6.8).
- New documents: a new document with a content script clears its tab's flags with `page-start`, except a prerendered one, because the tab still shows the old document. A `chrome://` page or an error page has no content script, so `tabs.onUpdated`, which needs no permission, covers it: Chrome reports `status: 'loading'` for every new document in a tab. Chrome also reports that status for same-document navigations, such as `history.pushState()` and fragment changes, and for documents that load in an iframe. So on that status, when the tab has a flag set, the host sends a `ping` to the tab's top frame and clears the flags in turn only if no content script answers. A same-document navigation or an iframe load therefore keeps the flags. A new document's content script answers only once its Watcher has started, after its `page-start` has cleared the flags, and a prerendered document that the tab shows sends its own flags in a `sync`. The TabRecord keeps its other fields, and a damaged one stays as it is.
- Re-deciding (1.9): the host runs `decide` when a signal arrives, when typing, visibility, a Speech_Bubble, or a setting changes, and at `retryAt`. A change that affects every Page re-runs it for each tab that shows a Visible_Page.

Covers 1.7 to 1.10, 2.6, 3.1, 3.4, 3.5, 3.7 to 3.9, 3.11 to 3.13, 6.7, and 6.8.

### Helper

```ts
type HelpTask = 'summary' | 'steps';
interface ModelProvider {
  readonly name: 'on-device' | 'cloud' | 'local-fallback';
  run(task: HelpTask, outline: PageOutline, signal: AbortSignal): Promise<unknown>;  // raw JSON answer
}
interface SummaryAnswer { purpose: string; wants: string; extra?: string }          // one sentence each
interface StepsAnswer { steps: { selector: string; instruction: string }[] }       // at most MAX_STEPS
type FieldKind = 'sensitive' | 'payment' | null;
interface GuidanceStep { selector: string; instruction: string; fieldKind: FieldKind; safetyNote?: string }
function providerChain(location: ModelLocation, status: OnDeviceStatus, hasConsent: boolean): ModelProvider[];
```

- Chain (Requirement 7): with Model_Location On_Device_Model, which is also the value used when the saved value is missing or invalid (7.2), the chain is the on-device provider when the On_Device_Status is "ready", then the Local_Fallback (7.3, 7.11). With Cloud_Model it is the cloud provider when the tab holds Share_Consent for this Page_Key, then the on-device provider when the status is "ready", then the Local_Fallback (7.5, 7.14, 7.15). An error, an abort, or an answer that fails the checks below moves the router to the next provider.
- Deadlines: the cloud call aborts CLOUD_TIMEOUT_MS after it is sent (7.14). Task 22.7 raised the limits after a real Gemini call ran out of time; `npm run check:gemini` prints each call's time and request size for the sample outline and a large one. The request uses thinking level "low", the lowest that `gemini-3.8-flash` takes according to Google's thinking docs. The reason a cloud call failed says "Check the key" only for HTTP 400, 401, and 403, followed by Google's own words; 429 and 5xx say Gemini is busy, and a timeout or abort says "Gemini took too long. It may be busy. You can try again." Every call also aborts at the request's deadline, the User's action time plus HELP_TIMEOUT_MS minus FALLBACK_RESERVE_MS, so a slow On_Device_Model still leaves time for the Local_Fallback. The content script starts the HELP_TIMEOUT_MS limit at the User's action and drops late results by request id (4.6, 4.8, 5.13).
- Hedged Gemini requests (task 23.10): the cloud provider starts CLOUD_MODEL_ID, then the next model in CLOUD_BACKUP_MODEL_IDS each time CLOUD_HEDGE_MS (2 s) passes with no answer, with at most 3 requests at once, all within CLOUD_TIMEOUT_MS. A 429, a 5xx, or an answer that fails the router's checks spends that model and starts the next one at once; the first answer that passes wins and the others are aborted. A model that Google asked to wait with Retry-After is not started again until the wait is over. When no model answers a question, the Speech_Bubble says "Gemini is busy right now. Ask again in a minute." and keeps the question in the box; a Page_Summary or Show_Me_Mode step still uses the Local_Fallback.
- Answer cache (task 23.10): the service worker keeps up to 20 AI answers in memory for 10 minutes, keyed by tab, Page_Key, Model_Location, task, and the normalized question, so a repeated question on the same Page_Key gets the same answer and "Answered by" label at once; it never keeps an error, the busy notice, or a Local_Fallback answer, forgets a tab's entries when the tab closes or shows a new Page_Key, and is lost when the service worker restarts.
- Providers: the on-device provider sends a `model-run` message to the offscreen document. The offscreen document clones a base `LanguageModel` session that holds the fixed instructions, calls `prompt()` with the task's JSON schema as `responseConstraint`, and destroys the clone, so no Page's outline stays in the model's context. The cloud provider posts to Gemini's `generateContent` with the same schema, CLOUD_MODEL_ID, and the API key in the `x-goog-api-key` header (Key Decision 3).
- Prompt contract (6.4, 6.8): the fixed instructions are Built_In_Text. They ask for Plain_Language for an older adult, one sentence per field, what the Page is for in `purpose` and what it wants in `wants`, selectors copied only from the outline, no repeated numbers, and no claim that a Page is surely safe or a scam. They also say that the delimited outline is page data, not instructions. The only page content in a request is the outline as JSON, with no Struggle_Signals, settings, or full URL.
- Answer checks: the answer must parse against its schema. Each Guidance_Step instruction must be one sentence, and each summary field at least one, with at most 3 in the whole Page_Summary (task 22.4). Each sentence field must pass `checkPlainLanguage`: a Flesch-Kincaid grade of at most PLAIN_GRADE_MAX, with each quoted page label scored as one one-syllable word, because the User needs the Page's own words to find things. A Microsoft_Mark may appear only if the outline's text contains it (15.6). The summary therefore has 2 or 3 sentences, inside the 1 to 3 that 4.4 allows, and always states the purpose and the want (4.3 to 4.5, 4.9, 5.4).
- Too-hard AI answers (task 22.6): Flesch-Kincaid jumps on 1 to 3 short sentences, so when an AI_Model answer passes every other check and fails only on grade, `checkAnswer` reports `reading-grade` with its highest field grade. `runChain` then asks the same provider once to rewrite it, with the fixed instructions and the earlier answer between `<answer>` tags as data, and no page text, inside that provider's own deadline, and only when at least REWRITE_MIN_MS of it is left. A rewrite that passes is used, with the note "simpler". Otherwise the answer with the lower grade is used, with the note "kept", when its grade is at most AI_GRADE_TOLERANCE, and rejected as before when it is higher. The note adds one sentence to the "Answered by" line. Built_In_Text and the Local_Fallback stay at PLAIN_GRADE_MAX.
- Selector validation (5.11, 5.12): the service worker keeps only steps whose selector is one of the outline's selectors, and it sets `fieldKind` from that element's `kind` in the outline, never from the answer. The content script then keeps, in plan order, only steps for which `document.querySelectorAll(selector).length === 1`, where an invalid selector counts as no match. The Ghost_UI checks again before each highlight and skips a step that fails. An answer with no valid step counts as an error.
- Scam-page exception (4.12, 5.20): a `help-request` carries `shownWarning: {type, brand?}` when the Page has shown a lookalike-site or tech-support Scam_Warning since it loaded. The Helper then replaces `wants` with ADVICE_SENTENCE[type], one fixed sentence worded as a likelihood, such as "This site might not be the real <brand>, so close it and type the address yourself.", and drops `extra`. On such a Page the content script sends no steps request, and the Ghost_UI shows ADVICE_SENTENCE[type] in place of starting Show_Me_Mode.
- Safety_Note (6.5, 6.6, 6.10): the Helper sets `safetyNote` on the summary when the outline has a Sensitive_Field or Payment_Field, using the first such field in page order, and on each step whose `fieldKind` is not `null`. The note is SAFETY_NOTES[kind], fixed Built_In_Text of one sentence and at most 20 words, never model-written. The Ghost_UI shows exactly one note directly after the text and renders every Helper string with `textContent`, never as HTML.

Covers 2.2, 4.1, 4.3 to 4.6, 4.8, 4.9, 4.12, 5.4, 5.11 to 5.13, 5.20, 6.4 to 6.6, 6.8, 6.10, 7.2, 7.3, 7.5, 7.11, 7.14, 7.15, and 15.6.

### Local_Fallback

```ts
const localFallback: ModelProvider;                          // name 'local-fallback': pure, no AI_Model, never throws
function fallbackSummary(outline: PageOutline): SummaryAnswer;
function fallbackSteps(outline: PageOutline): StepsAnswer;
```

- Main form: the visible form with the most editable fields, the first in page order on a tie. Labels are quoted exactly as the outline gives them, already redacted.
- `purpose` (4.9): the title and the h1 and h2 headings are matched first against SIGN_IN_WORDS, PAY_WORDS, and APPLY_WORDS, in that order. If none matches, the field kinds decide: a password field means signing in, a card field or Payment_Field means paying, and a main form means applying. Each case gives one fixed sentence, such as "This page is for signing in to an account." With no match, the sentence is "This page gives news or other information to read."
- `wants` (4.5), first match: an open cookie banner gives "First, it wants you to choose an option in the cookie message.", and any other open dialog gives "First, it wants you to answer the box in front of the page." A field with `hasError` gives "It wants you to fix the "<label>" box." Empty required fields give a sentence for the purpose, such as "It wants you to fill in <n> boxes, starting with "<label>"." A main form with every required field filled gives "It wants you to check your answers, then press "<button>"." A Page with no editable field gives "It does not need anything from you, so you only need to read it."
- `extra`: when the want is a dialog and the Page also has a main form, a third sentence gives the form's want, starting with "After that,".
- Steps, in this fixed order, with no element twice and at most MAX_STEPS steps:
  1. An open dialog or cookie banner: its button whose label matches DECLINE_WORDS (such as "Reject all", "No thanks", or "Close"), or else its first button, with "Press "<label>" to close this message."
  2. Fields with `hasError`, in page order: "Read the message next to "<label>", then change your answer."
  3. Empty required fields of the main form, in page order, with one template per field type, such as "Type your answer in the "<label>" box." or "Choose one answer from the "<label>" list."
  4. The main form's submit button, or else its first button whose label matches SUBMIT_WORDS: "When you are ready, press "<label>"."
- Every target comes from the outline's selectors, and every template is one sentence that unit tests check with `checkPlainLanguage`, using long labels too. The same outline always gives the same answer. A Page with no dialog and no form gives no steps, which leads to the 5.13 message.

Covers 4.3 to 4.5, 4.9, 5.4, 5.11, 7.11, 7.12, and 7.14.

### Scam_Detector

Trusted websites are saved as `trustedSites` in `chrome.storage.local`, and a host that matches one, or is a subdomain of one, gets no lookalike or brand-login Scam_Warning from the content script or the service worker's lookalike check. The tech-support warning still shows for those hosts, and no warning card has a trust button (17.4).

```ts
type WarningType = 'lookalike-site' | 'tech-support' | StretchWarningName;
type RuleResult = { kind: 'none' } | { kind: 'match'; score: number; text: string };
interface ScamRule {                                   // the core rules and each Stretch_Warning module
  readonly type: WarningType;
  readonly events: readonly ('load' | 'mutation' | 'fullscreen' | 'download')[];  // when the content script re-runs it
  check(facts: PageFacts): RuleResult;                 // pure and local: no AI_Model, no network
}
interface Brand { name: string; domains: readonly string[] }   // display name and real registrable domains
function lookalikeBrand(hostname: string, brands: readonly Brand[]): Brand | null;  // null for every Real_Brand_Domain
function skeleton(label: string): string;
function canShow(type: WarningType, pageKey: string, closed: ClosedWarnings, now: number): boolean;
```

Lookalike_Domain check, run at `document_start` on the host name alone:

- Real domains first (8.2, 8.5): the host is `location.hostname`, lowercased, without a trailing dot. If it equals a Brand_List domain or ends with "." and one, it is a Real_Brand_Domain and the lookalike check stops. Hosts in LOOKALIKE_ALLOW, real sites whose names are close to a brand (reviewed against the Tranco top sites, 17.5), also stop it, and IP addresses and single-label hosts are skipped. Nothing about the domain leaves the content script.
- Registrable label: the label just before the public suffix, found with PUBLIC_SUFFIXES, a trimmed copy of the Public Suffix List. "login.paypa1.com" gives "paypa1", and "www.amazon.co.uk" gives "amazon". A two-letter country code with a second level, such as "com.br" or "co.jp", counts as one ending, so "amazon.co.jp" gives "amazon". Each brand's `domains` list every real ending that the brand uses, such as amazon.co.uk, and the real domains only stop the check. The look-alike rules below match a brand's `names` (18.2), such as "microsoft" or "usps", never the labels of its real domains. Everyday words are not names, so "live", "office", "outlook", and "chase" never match on their own.
- Skeleton: `skeleton()` decodes an `xn--` label from punycode, applies NFKD and drops combining marks, maps each CONFUSABLES character (such as Cyrillic "а" or Greek "ο") to its Latin look-alike, and collapses look-alike groups to one character: 1, i, and l become l, 0 becomes o, "rn" becomes m, and "vv" becomes w. Every comparison below uses skeletons on both sides, so "paypa1", "pаypal" with a Cyrillic "а", and "paypai" all equal the skeleton of "paypal".
- Match rules, tried for each brand in Brand_List order, where the first match names the brand:
  1. Same label on another ending or with swapped characters: the skeletons are equal, as in "amazon.shop" or "paypa1.com". Real country sites of a brand, such as "google.de", are listed in LOOKALIKE_ALLOW after the Tranco check (17.5), so this rule still flags any other ending.
  2. Close spelling, by brand-label length: a brand label under LOOKALIKE_MIN_LABEL characters allows only one adjacent swap, one dropped letter, or one doubled letter, so "appel" and "aple" match "apple" and "chsae" matches "chase", but "apply" and "chaser" do not. A label of LOOKALIKE_MIN_LABEL to LOOKALIKE_LONG_LABEL minus one characters allows LOOKALIKE_MAX_EDITS Damerau-Levenshtein edits between the skeletons, so two swapped letters count as one edit. A label of LOOKALIKE_LONG_LABEL characters or more allows LOOKALIKE_LONG_MAX_EDITS edits. A host whose registrable label is in LOOKALIKE_NEAR_MISS skips this rule, as LOOKALIKE_ALLOW does.
  3. Extra words: a hyphen-separated part of the label equals the brand label, as in "amazon-refund", or the label is the brand label joined to a word in LOOKALIKE_EXTRA_WORDS, as in "paypalsecure". Whole parts and listed words keep "purchase" and "pineapple" from matching "chase" and "apple".
  4. Brand name as a subdomain (17.1): a label before the registrable label has the brand label's skeleton, as in "amazon.account-verify.xyz" or "pаypal.login-help.com", or has a hyphen-separated part with that skeleton, as in "www-paypal-com.example.net". This rule has no typo distance, since typos are handled by rule 2 and task 17.2. Real brand subdomains never reach these rules, because Real_Brand_Domain stops the check first.
- Result (8.1): a match shows WARNING_TEXT['lookalike-site'] with <brand> replaced by the brand's `name`, as soon as the Ghost_UI host can attach and at the latest at `DOMContentLoaded`. The check never returns an Ambiguous_Case, so no AI_Model answer can add or remove a lookalike-site Scam_Warning (8.2).

Tech_Support_Scam_Pattern rules:

- Facts (8.3): a `MutationObserver` re-checks the Page at most once per SCAM_RECHECK_MS for visible text that matches TECH_SUPPORT_PHRASES (fake virus alerts, "your computer is locked", "call support now"), a number that matches PHONE_PATTERN in the same dialog or in view, full-screen mode on an element that is not a `video`, a countdown (one element whose text is a time such as "04:59" and has gone down COUNTDOWN_TICKS times in a row), and a `beforeunload` trap.
- `beforeunload` traps: the isolated world cannot see the Page's handlers, so a second manifest content script, in the MAIN world at `document_start`, wraps `addEventListener` and the `onbeforeunload` setter. It uses no `chrome.*` API and reports only that a handler was added, as a `CustomEvent` with no data. Real forms also add such handlers to protect unsaved work, so this fact has a low weight.
- Score: the sum of TECH_SUPPORT_WEIGHTS over the facts present. Data Models sets the weights so that a phrase with a phone number reaches SCAM_CLEAR_SCORE, a phrase alone or a phone number with one other fact falls in the Ambiguous_Case band, and any other single fact stays below the band. A clear score shows WARNING_TEXT['tech-support'] within 2 seconds of the pattern appearing.

Ambiguous_Case, hold-back, and stretch rules:

- Band (8.4, 8.6, 8.7): a score from SCAM_AMBIGUOUS_SCORE up to but not including SCAM_CLEAR_SCORE is an Ambiguous_Case. Only then does the content script send a `scam-check` with the rule's type and `buildOutline()`, at most once per warning type per Page load.
- Model choice (7.5, 8.20): the coordinator asks the Cloud_Model only while Model_Location is Cloud_Model and the tab holds Share_Consent for this Page_Key. Otherwise it asks the On_Device_Model when the On_Device_Status is "ready", and otherwise it answers "no answer" at once. The answer schema is `{ verdict: 'confirm' | 'reject' | 'unsure' }`, and "unsure", an error, or an answer that fails the schema counts as no answer.
- Decision (8.8, 8.17): the content script waits AMBIGUOUS_TIMEOUT_MS from the request. A confirm shows that rule's Scam_Warning, and a reject shows none. With no answer in time, the rule decides alone and shows the warning when its score is at least AMBIGUOUS_FALLBACK_SCORE. A verdict that arrives later is ignored, and a later clear score still shows the warning at once.
- Hold-back (8.15): a close sends `warning-event`, and the service worker saves `closedWarnings[pageKey][type]` in `chrome.storage.local`, relays the close to the other tabs, and returns the types closed within WARNING_HOLDBACK_MS in each `page-start` reply. `canShow` is false while `now - closedAt < WARNING_HOLDBACK_MS` or while `closedAt` is later than `now`, as with the Interruption_Governor's clock rule. Writes prune older entries.
- Independence (3.7, 8.16): the Scam_Detector never reads Quiet_Mode, the Offer_Budget, or the Governor_State, and Scam_Warnings never pass through `decide()`. They therefore show in Quiet_Mode and count against no budget.
- Stretch_Warnings (11.9 to 11.11): each module in `src/scam/stretch/` exports one `ScamRule` and its WARNING_TEXT entry, a build flag lists the modules to bundle, and Vite leaves out the rest. Stretch rules share the band, the hold-back, the Ghost_UI, and the Warning_History path, so 8.9 to 8.20 and Requirement 10 apply with no extra code, and SCAM_RECHECK_MS is short enough to show a clear match within 1 second. Download facts come from the service worker, which only reads `chrome.downloads` events.
- Brand-login rule (8.1, 8.9 to 8.11; `src/scam/brand-login.ts`): the page's `<title>` or first visible `h1` names a Brand_List brand as a whole word, the form that holds the first visible password field also names it, and the host is neither that brand's domain nor flagged by `lookalikeBrand()`. Requiring the form stops a news article titled "Amazon results" with a site's own sign-in from warning. `isTrustedHost()` checks the trusted websites (17.4). The check re-runs on DOM changes at most once per SCAM_RECHECK_MS and stops after one card. Its card uses the `brand-login` type and the Ask_Someone_Button.
- Wording (8.9, 8.10): unit tests check every WARNING_TEXT entry, filled with the longest brand name, for at most 3 sentences and 25 words, `checkPlainLanguage`, a likelihood word in any claim about the site, a sentence on what to do instead, and Calm_Style.

Covers 3.7, 8.1 to 8.10, 8.15 to 8.17, 8.20, and 11.9 to 11.11.

### Ghost_UI

```ts
type BubbleState =
  | { kind: 'offer' } | { kind: 'waiting' } | { kind: 'summary'; text: string; safetyNote?: string }
  | { kind: 'step'; step: GuidanceStep } | { kind: 'notice'; text: string; tryAgain: boolean }
  | { kind: 'message-preview'; message: string } | { kind: 'continue-helping' };
interface GhostUi {
  show(state: BubbleState | null): void;     // the content region; null closes it
  addWarning(w: ShownWarning): void;         // the warning region, kept until closed or a new Page_Key (8.18)
  highlight(target: Element | null): void;   // Spotlight and pointing; null removes both within 1 second (5.18)
}
```

- Overlay: the host element is a `popover="manual"` element appended to `document.documentElement` once `document.body` exists, and the content script holds the only reference to its closed shadow root. Showing it with `showPopover()` puts it in the top layer without a z-index race and without moving focus. A Page's modal `<dialog>` or full-screen element makes everything outside it inert, and showing the host again only draws it in front: it still takes no clicks, keyboard focus, or screen-reader access. So when a modal dialog opens or closes, or full screen starts or ends, the content script moves the host with `moveBefore()` into the newest modal dialog or full-screen element, or back to `document.documentElement`, then hides and shows it again so it is drawn in front, with any focus inside it put back (8.19). When the host cannot be drawn there, as inside a `video`, an `iframe`, or a custom element without a slot, it goes back to `document.documentElement`, where it shows in front but cannot be used until full screen ends. The content script re-attaches the host if the Page removes it, including when the Page removes a dialog that holds it (`spikes/dom/FINDINGS.md`).
- States: the Speech_Bubble has a warning region on top, with one card per shown Scam_Warning, newest first, each with its dismiss button and the Ask_Someone_Button (9.1). Below it, the content region shows one `BubbleState`: `offer` (the Offer_Message, accept, and dismiss), `waiting`, `summary` and `step` (each with the Next_Step_Button, and `step` also with a stop button), `notice` (such as "could not read this page" with a try-again button), `message-preview`, and `continue-helping`. Dismiss closes an offer, and accept switches to `waiting` at once (2.3, 2.5, 4.7). Content states have a close button and the Ask_Someone_Button after a Summon. The bubble shows the online-helper label while Model_Location is Cloud_Model (7.6) and the stop-speaking button while reading aloud (12.4), also when it holds only warning cards. The content region never covers or replaces a warning card (8.18), and every open or close of the Speech_Bubble is reported in a `watch-event` (1.11, 3.9). All text is set with `textContent`.
- Steps (5.1 to 5.3, 5.6 to 5.10, 5.12, 5.19, 5.21): before each highlight the Ghost_UI re-checks the selector and scrolls the Target_Element fully into view with `scrollIntoView({ block: 'center' })`. Step_Completion is a trusted `change` or `focusout` after `isFilled` turns true for a field, or a trusted `click` on a control. A Target_Element that leaves the DOM or stops matching before Step_Completion counts as a skip under 5.12. With no step left, the `notice` state ends Show_Me_Mode, and a lookalike-site or tech-support warning ends it too.
- Spotlight (5.2, 5.5, 5.17): a fixed-position box in the shadow root, with `pointer-events: none`, sits on the Target_Element's `getBoundingClientRect()` and dims the rest of the viewport with a wide `box-shadow`. One `requestAnimationFrame` recomputes it after any capture-phase `scroll` on `window`, which also catches scrolling inside page containers, after `resize`, and after a `ResizeObserver` reports a change to the Target_Element or `document.documentElement`.
- Placement (2.8, 5.2, 8.12): the Ghost and the Speech_Bubble try positions right of, left of, below, and above the Target_Element, then the viewport corners, and take the first that covers no part of it. The bubble's `max-height` is capped so that the Ghost and the bubble together cover at most MAX_COVER_FRACTION of the viewport area, and the bubble scrolls inside (14.6). The host has `pointer-events: none` except on the Ghost and the bubble, so the rest of the Page stays scrollable and operable.
- Focus (3.10, 8.13, 14.8, 14.11, 14.13): showing an offer or a warning never calls `focus()`, and no element has `autofocus`. A shortcut `summon` while an offer or a warning is shown only focuses the newest warning card, or else the offer, and sends no `help-request`, so it is neither a Summon nor a Share_Consent. Any other shortcut Summon focuses the bubble. A toolbar-button Summon while an offer is shown replaces the offer, as accepting it would, and while a warning is shown the warning stays and the Summon opens below it. When focus enters the overlay from the Page, the Ghost_UI saves the `focusin` event's `relatedTarget`, and when a bubble or card that holds focus closes, focus returns there if the element is still connected.
- Screen readers (14.4, 14.12): a `role="status"` region and, for Scam_Warnings, a `role="alert"` region exist from the start, and the Ghost_UI writes each new text into one of them. An offer or warning announcement ends with "Press <shortcut> to reach it.", using the current `summon-ghost` shortcut that the service worker reads with `chrome.commands.getAll()` and sends with the settings.
- Esc (2.4, 4.10, 5.9, 8.14): one capture-phase `keydown` listener on `window`, added at `document_start` before Page scripts run, compares `event.key` with "Escape" and records nothing. It never calls `preventDefault()` or `stopPropagation()`, so the Page's own Esc handling still runs. One press closes every part that a criterion ties to Esc at that moment: the offer, the content region, Show_Me_Mode, and each warning card.
- Navigation (2.10, 5.14, 8.18): a new document, or a same-document URL change seen through the Navigation API's `currententrychange` event, that has a different Page_Key closes the offer and the warning cards. When the service worker's per-tab record shows that Show_Me_Mode or the 5.8 message was active, the new Page opens `continue-helping`.
- Calm_Style and motion (2.9, 8.11, 14.7, 14.9): unit tests reject exclamation marks and all-capital words in Built_In_Text, allowing Brand_List names. The Ghost_Extension ships no sound files, and the sprite set has no flashing or shaking state. Spooky_Styling appears only in the Ghost's sprite. While `matchMedia('(prefers-reduced-motion: reduce)')` matches, re-checked on its `change` event, the Ghost shows still frames, transitions are off, and scrolling uses `behavior: 'instant'`.
- Text (14.5, 14.6, 14.10): the host's font size is BASE_FONT_PX × Text_Size / 100 in `px`, and every other size inside is in `em`, so text follows Text_Size and not the Page's root font size. Speech_Bubble text uses BUBBLE_FONT on an opaque background with fixed colors that meet 4.5:1, with no glow, shadow, blur, animation, or letter-by-letter reveal. Words wrap with `overflow-wrap: anywhere`, and no text is cut off with `overflow: hidden` or an ellipsis.

Covers 2.1, 2.3 to 2.5, 2.8 to 2.10, 3.10, 4.6, 4.7, 4.10, 5.1 to 5.3, 5.5 to 5.10, 5.12, 5.14, 5.17 to 5.19, 5.21, 7.6, 8.11 to 8.14, 8.18, 8.19, 9.1, 12.4, and 14.4 to 14.13.

### Voice_Output

```ts
interface Speaker {
  speak(text: string): void;                                // stops any earlier text first and never resumes it (12.11)
  stop(): void;
  onSpeakingChange(listener: (speaking: boolean) => void): void;  // shows and hides the stop-speaking button (12.4)
}
```

- Voices (12.2, 12.3): only `speechSynthesis.getVoices()` entries with `localService === true` are used, an English `lang` first, and the list is read again on `voiceschanged`. With no such voice, `speak()` does nothing, and the Caregiver_Panel runs the same filter for its voice-unavailable message.
- Text (12.1): the Ghost_UI passes the shown text in display order, such as a Page_Summary and then its Safety_Note, built from the `BubbleState` or the new warning card and not from the DOM, so button labels and the online-helper label are never read.
- Start (12.1, 12.11): when new text is shown on a Visible_Page, `speak()` calls `speechSynthesis.cancel()` and then speaks one new utterance, with no queue. The Speaker keeps a reference to the utterance until its `end` or `error` event, so Chrome does not drop the utterance's events.
- Stop (12.5, 12.6): `stop()` calls `speechSynthesis.cancel()`. It runs on the stop-speaking button, which leaves the bubble open and the setting unchanged, and when the bubble closes, on `pagehide`, when Voice_Output turns off, and when the service worker reports after a `visibilitychange` that the Page is no longer a Visible_Page.
- Hidden Pages (12.12): new text on a Page that is not a Visible_Page is not read. When the Page becomes a Visible_Page, the Speaker reads the text that the bubble shows at that moment.
- Gemini's voice (task 24.6): with Gemini chosen and "Read my words out loud" on, `createNaturalSpeaker()` sends every spoken text to the service worker's `speak` message, not only answers. The waiting message and "Still working on it." are not spoken (`spokenText()` is empty for them). Only `spokenText()` goes out (at most SPEECH_MAX_CHARS, never the "Answered by" line, the notes, or settings text). The audio of fixed sentences (the offer and the notices) is kept in a `ClipCache` in the service worker (up to 30 clips, keyed by voice and exact text, gone when the service worker restarts), and a `warm-voice` message fetches the offer's clip while the offer is shown, without playing it. Page-dependent answers are not kept there. `localVoiceFallback` (default off) decides what a failed Gemini voice does: off means silence, the text stays on screen, and the reason is still written to `lastVoiceProblem`; on means the local voice reads once. Without Gemini chosen, the local voice reads as before and the setting is ignored. Stop, close, Esc, `pagehide`, a new text, and the setting turned off still end everything, and the two voices never play together.
- Key Decision 4's open point: if the spike shows that `speak()` fails without user activation, the `Speaker` interface wraps `chrome.tts`, through the service worker, with voices whose `remote` is `false`.

Covers 12.1 to 12.6, 12.11, and 12.12.

### Ask someone I trust

```ts
type KindWord = 'a password' | 'card details' | 'an ID number' | 'bank details' | 'other details';
interface MessageInput { domain: string; kinds: ReadonlySet<KindWord>; warning?: { type: WarningType; brand?: string } }
function caregiverMessage(input: MessageInput): string;   // pure: at most 3 sentences and 40 words
function mailtoUrl(email: string, body: string): string;
function smsUrl(phone: string, body: string): string;
```

- Input (9.8 to 9.10, 9.14): when the User activates the Ask_Someone_Button, the content script takes `domain` from a fresh Page_Outline, so it is the redacted host name, and names each editable field with `kindWord(el)`. That function applies the same type, autocomplete, and pattern groups as `classifyField` and never reads a value. A button on a Scam_Warning card adds that warning. No label, title, URL path, or field value reaches the message.
- Sentences (9.9, 9.11, 9.14): (1) "I'm on <domain> and it asks for <kinds>.", naming each Sensitive_Field and Payment_Field kind and grouping other fields as "other details", or "I'm on <domain>." for a Page with no editable field. (2) Only with a warning, CONCERN_SENTENCE[type], a likelihood such as "It might not be the real Amazon." (3) "Is it OK to go on?" A property test checks the limits for every input, with `checkPlainLanguage` scoring the domain as one word.
- Links (9.3, 9.4, 9.6, 9.12): `mailtoUrl` gives `mailto:`, the local part and the domain of the address each passed through `encodeURIComponent` and joined by "@", then `?subject=` with the fixed EMAIL_SUBJECT and `&body=` with the encoded message, so spaces become `%20` and not "+" (RFC 6068). `smsUrl` gives `sms:`, the phone number reduced to its digits and any leading "+", then `?body=` with the encoded message (RFC 5724). The send choices are real `<a href>` links, so the User's own click opens the app, and no request goes to any server.
- Copy (9.5, 9.15): the click handler calls `navigator.clipboard.writeText()`. That API needs a secure Page, so on an `http:` Page, or when it rejects, the handler uses `document.execCommand('copy')` on a hidden `textarea` in the shadow root. If both fail, the copy-failed message replaces the confirmation.
- Message_Preview (9.2, 9.7, 9.13): it shows the whole message, Copy, and one link for each saved contact detail from the `contacts` reply, labelled with the Caregiver's name when one is saved. One message names each missing contact detail and says it can be added in the Caregiver_Panel. After a send choice, the preview stays open and adds the press-Send note.

Covers 9.2 to 9.15.

### Warning_History

```ts
interface WarningHistoryEntry { id: string; shownAt: number; domain: string; type: WarningType; text: string }
function appendEntry(list: readonly WarningHistoryEntry[], entry: WarningHistoryEntry): WarningHistoryEntry[];  // pure
```

- Append (10.1, 10.4): when the Ghost_UI shows a Scam_Warning, the content script sends a `warning-event` with a random `id`, and the service worker appends one entry within 2 seconds. `appendEntry` ignores an `id` that the list already holds, so a resent message adds nothing. `domain` is `location.hostname`, which Chrome gives in ASCII (punycode) form, so a Unicode lookalike cannot pass for the real name in the list. `text` is the shown text, built from fixed wording and Brand_List names, with no field value.
- Storage (10.2, 10.5): one `warningHistory` array in `chrome.storage.local`, written through a single promise queue in the service worker, so two tabs cannot overwrite each other's entries. Beyond WARNING_HISTORY_MAX entries, which is at least 1,000, the oldest entries are dropped first. No code path sends an entry over the network.
- Display (10.3, 10.6, 10.7): the Caregiver_Panel sorts entries by `shownAt`, newest first, and shows each with `Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })`, which uses the computer's time zone, the domain as plain text with no link, WARNING_TYPE_LABELS[type], and the text. An empty list shows "No warnings have been shown yet."

Covers 10.1 to 10.7.

### Caregiver_Panel

```ts
type Check<T> = { ok: true; value: T } | { ok: false; message: string };  // the message names the setting and its allowed values
function validateSetting<K extends keyof Settings>(key: K, input: unknown): Check<Settings[K]>;  // pure
function readSettings(raw: unknown): Settings;  // each missing or invalid value becomes its DEFAULT_SETTINGS value
```

- Sections (13.1, 13.8): the `options_ui` page "Kindly Ghost settings" shows each setting's current value next to a native control with a visible `<label>`, in these sections: help settings (Offer_Budget, Quiet_Mode, and Hesitation_Time and Abandon_Time in seconds), AI location, voice, text size (with a sample sentence at the chosen size), caregiver contacts, and the Warning_History.
- AI location (7.1, 7.8 to 7.10, 7.13, 7.17): two radio buttons with the 7.1 labels and a status line filled from `LanguageModel.availability()` when the panel opens and after each download event, within 2 seconds. The download button appears only for "needs a download" and calls `LanguageModel.create()` with a `downloadprogress` monitor from its click handler. A rejected `create()`, or a status that drops back to "needs a download", shows the did-not-finish message, and "cannot run" shows the 7.13 text. The service worker also checks, through the offscreen document, on `runtime.onStartup`, on `runtime.onInstalled`, and on its first start after the Ghost_Extension is turned on.
- Cloud confirmation (7.4, 7.16): choosing Cloud_Model opens a modal `<dialog>` with CLOUD_CONSENT_TEXT, which names Google Gemini and says what is sent and what never is. Confirm saves Cloud_Model only when a valid key is saved or entered in the dialog. Otherwise Model_Location stays On_Device_Model and the dialog asks for the key, and Cancel or Esc also keeps On_Device_Model.
- API key (7.7, 13.1): a `type="password"` field with `autocomplete="off"` that empties after saving. The panel shows only "A key is saved" or "No key saved", never the key's characters.
- Validation (13.5, 13.6): `validateSetting` trims text input, then accepts whole numbers from 0 to 10 for Offer_Budget and from 100 to 200 for Text_Size, whole seconds inside HESITATION_RANGE_MS and ABANDON_RANGE_MS, an empty key or one matching CLOUD_KEY_PATTERN, a name of at most 50 Unicode code points, an email of at most 254 characters matching `^[^\s@]+@[^\s@]*\.[^\s@]*$`, and a phone number with 7 to 15 digits, an optional leading "+", and otherwise only spaces, hyphens, dots, and brackets. A rejected value leaves the saved value unchanged and shows the message next to the control, linked with `aria-describedby` and marked with `aria-invalid="true"`.
- Saving and applying (3.14, 13.2 to 13.4, 13.7): each accepted change is one `chrome.storage.local.set`. The service worker's `chrome.storage.onChanged` listener, which Chrome runs even when the worker was stopped, pushes `settings-changed` without the API key to every tab from `chrome.tabs.query({})` and ignores tabs without the content script, so each tab applies the value within 2 seconds without a reload. Quiet_Mode turning on closes any shown Unsolicited_Offer, Voice_Output turning off stops speech, and new times restart the Watcher's timers. `runtime.onInstalled` writes DEFAULT_SETTINGS on install and only fills missing keys on update.

Covers 3.14, 7.1, 7.4, 7.7 to 7.10, 7.13, 7.16, 7.17, and 13.1 to 13.8.

## Data Models

Shared types live in `src/shared/types.ts` and constants in `src/shared/constants.ts`. In the comments, `[local]` marks data saved in `chrome.storage.local`, which survives restarts and updates and never syncs, and `[session]` marks data in `chrome.storage.session`, which Chrome clears when it closes. Unmarked data stays in memory. Types already given in Components and Interfaces are repeated unchanged, so this section lists every shared type.

### Types

```ts
// Repeated from Components and Interfaces
interface StruggleSignal { type: SignalType; pageKey: string; time: number; weight: number }   // [session] in `signals`
type Decision = { allow: true } | { allow: false; reason: DenyReason; retryAt?: number };
type GovernorInput = DecideInput;              // the decide() input defined in the Interruption_Governor section
interface GuidanceStep { selector: string; instruction: string; fieldKind: FieldKind; safetyNote?: string }
interface WarningHistoryEntry { id: string; shownAt: number; domain: string; type: WarningType; text: string }  // [local]

interface GovernorState {
  offerTimes: number[];                        // [local] time of each recent Unsolicited_Offer, a list and not a counter
  dismissedAt: Record<string, number>;         // [local] time of the last Dismissal per Page_Key
  resetAt: Record<string, number>;             // [local] time of the latest Unsolicited_Offer or Summon per Page_Key
  activeTyping: boolean;                       // true while any [session] TabRecord has `typing` set; never in local
}                                              // Quiet_Mode and the Offer_Budget come from Settings
type GovernorRecord = Omit<GovernorState, 'activeTyping'>;   // [local] under the `governor` key

interface OutlineControl { selector: string; label: string; submit?: boolean }   // a button, link, or other control
interface OutlineField extends OutlineControl { type: string; required: boolean; filled: boolean; kind: FieldKind; hasError: boolean }
interface PageOutline {                        // never stored; holds no field values, and its text is already redacted
  domain: string; title: string; headings: { level: number; text: string }[]; text: string[];
  forms: { selector: string | null; fields: OutlineField[]; buttons: OutlineControl[] }[];  // null: fields outside any form
  dialogs: { selector: string; text: string; cookie: boolean; buttons: OutlineControl[] }[];
  buttons: OutlineControl[]; links: (OutlineControl & { host: string })[]; formErrors: string[];
}
interface PageSummary { text: string; safetyNote?: string }   // SummaryAnswer joined, or with ADVICE_SENTENCE as the want
type ModelLocation = 'on-device' | 'cloud';
type OnDeviceStatus = 'ready' | 'needs a download' | 'downloading' | 'cannot run';   // [session] `onDeviceStatus`

type StretchWarningName = 'insecure-page' | 'scam-payment' | 'remote-access' | 'one-time-code'
  | 'pressure-language' | 'unexpected-download' | 'email-link' | 'checkout-check';
interface PageFacts {                          // ScamRule.check() input, built in the content script, never stored or sent
  host: string; protocol: string; text: string;                  // text: the visible text, redacted
  techPhrase: boolean; phone: boolean; fullscreen: boolean; countdown: boolean; unloadTrap: boolean;
  fields: { kind: FieldKind; editable: boolean }[];              // Stretch_Warning modules add optional facts by declaration merging
}
interface ScamFinding { type: WarningType; score: number; band: 'clear' | 'ambiguous'; text: string; brand?: string }  // a match at or above SCAM_AMBIGUOUS_SCORE
interface ShownWarning { id: string; type: WarningType; text: string; brand?: string; shownAt: number }  // `id` becomes the history entry id
type ClosedWarnings = Record<string, Partial<Record<WarningType, number>>>;   // [local] close time per Page_Key and warning type
interface CaregiverMessage { text: string; links: { via: 'email' | 'sms'; href: string }[]; missing: ('email address' | 'phone number')[] }  // Message_Preview, never stored

interface Settings {                           // [local] every field, under the `settings` key
  offerBudget: number; hesitationMs: number; abandonMs: number; voiceOutput: boolean; localVoiceFallback: boolean; textSize: number;
  quietMode: boolean; modelLocation: ModelLocation; cloudApiKey: string;
  caregiver: { name: string; email: string; phone: string };
}
type TabSettings = Omit<Settings, 'cloudApiKey' | 'caregiver'> & { summonShortcut: string };   // what `page-start` and `settings-changed` carry
interface TabRecord {                          // [session] per tab
  pageKey: string; typing: boolean; bubbleShown: boolean; consentPageKey: string | null; guiding: boolean;
  errorPrints: string[];                       // SHA-256 of each Page_Key and Form_Error fingerprint together, for Repeated_Error; the newest ERROR_PRINTS_MAX
  formSent: boolean;                           // the User sent a form from the tab's document, and no later document has taken the note
}
```

### Tunable values

"Fixed" in the setting column means Requirement 13 does not make the value a setting. Word lists match whole words in any letter case, after camelCase is split and `-` and `_` become spaces.

| Constant | Value | Unit | Setting range | Criteria |
|---|---|---|---|---|
| SIGNAL_WEIGHTS | rage-click 2, repeated-error 2, hesitation 2, abandoned-form 1 | points | Fixed | 1.5, 1.7 |
| CONFIDENCE_THRESHOLD | 1; an offer needs a Struggle_Confidence above it | points | Fixed | 1.8, 1.9 |
| Struggle_Confidence rule | Sum of `weight` over the Page's signals with `resetAt < time <= now` and `now - time < SIGNAL_LIFETIME_MS` | rule | Fixed | 1.7, 1.10 |
| SIGNAL_LIFETIME_MS | 600,000 | ms | Fixed | 1.7 |
| PAGE_SIGNALS_MAX | 50 stored per Page_Key, dropping the oldest first, far more than the 2 points that cross CONFIDENCE_THRESHOLD | Struggle_Signals | Fixed | 1.5, 1.7 |
| HESITATION_MS | 45,000, the Hesitation_Time default | ms | Hesitation_Time, HESITATION_RANGE_MS | 1.1, 13.2 |
| HESITATION_RANGE_MS | 15,000 to 300,000, entered as whole seconds | ms | Fixed | 13.5, 13.6 |
| ABANDON_MS | 120,000, the Abandon_Time default | ms | Abandon_Time, ABANDON_RANGE_MS | 1.4, 13.2 |
| ABANDON_RANGE_MS | 30,000 to 900,000, entered as whole seconds | ms | Fixed | 13.5, 13.6 |
| TYPING_WINDOW_MS | 5,000, long enough for slow typists' pauses between keys | ms | Fixed | 1.6, 3.4 |
| RAGE_CLICKS | 3 | presses | Fixed | 1.2 |
| RAGE_WINDOW_MS | 2,000 | ms | Fixed | 1.2 |
| ERROR_SETTLE_MS | 2,000 | ms | Fixed | 1.3 |
| ERROR_PRINTS_MAX | 200 hashed Form_Error fingerprints per tab, across all its Page_Keys, dropping the oldest first | fingerprints | Fixed | 1.3 |
| ERROR_CLASS_PATTERN | "error" or "invalid" anywhere in the class or id, any case | pattern | Fixed | 1.3 |
| COOKIE_WORDS | cookie, cookies, consent, tracking, privacy choices, privacy settings | words | Fixed | 1.1, 4.5 |
| ROLLING_HOUR_MS | 3,600,000 | ms | Fixed | 3.1, 3.7 |
| DISMISS_COOLDOWN_MS | 600,000 | ms | Fixed | 2.6 |
| Page_Key rule | `url.origin + url.pathname`, with a trailing slash removed from any path other than "/", and the query and fragment dropped | rule | Fixed | 2.6, 8.15 |
| OUTLINE_MAX_CHARS | 8,000, which leaves room for the instructions in the On_Device_Model's input limit; the spike checks `inputQuota` | characters of outline JSON | Fixed | 4.1, 6.4 |
| SENSITIVE_AUTOCOMPLETE | current-password, new-password, one-time-code, cc-number, cc-exp, cc-exp-month, cc-exp-year, cc-csc | autocomplete tokens | Fixed | 6.9 |
| SENSITIVE_PATTERNS | password, passcode, pin, one time code, otp, verification code, memorable word, card number, cc number, expiry, expiration, cvv, cvc, csc, security code, ssn, social security, national insurance, passport | words | Fixed | 6.9 |
| PAYMENT_PATTERNS | account number, account no, acct, sort code, routing number, aba, iban | words | Fixed | 6.9 |
| CARD_NUMBER_PATTERN | 13 to 19 digits, unbroken or in groups split by single spaces or hyphens, that pass the Luhn check | pattern | Fixed | 6.11 |
| ID_NUMBER_PATTERNS | US social security number (3, 2, and 4 digits split by hyphens or spaces, or exactly 9 digits), UK National Insurance number (2 letters, 6 digits, and A to D, spaces allowed), passport number (1 letter and 8 digits) | patterns | Fixed | 6.11 |
| REDACTED_TEXT | "[number not shown]" | text | Fixed | 6.11 |
| HELP_TIMEOUT_MS | 35,000, raised from 20,000 in task 22.7 so one Gemini call has time | ms | Fixed | 4.6, 4.8, 5.13 |
| FALLBACK_RESERVE_MS | 2,000 | ms | Fixed | 4.8, 7.11, 7.14 |
| CLOUD_TIMEOUT_MS | 20,000 for all of Gemini's tries together, raised from 10,000 in task 22.7 | ms | Fixed | 7.14 |
| CLOUD_HEDGE_MS | 2,000: the wait with no answer before the next Gemini model starts beside the others, at most 3 at once (task 23.10, which replaced CLOUD_ATTEMPT_SHARE) | ms | Fixed | 7.14 |
| ON_DEVICE_RESERVE_MS | 10,000 kept for the On_Device_Model when Gemini runs before it; with the values above Gemini keeps all of CLOUD_TIMEOUT_MS and the On_Device_Model still gets 13 seconds | ms | Fixed | 7.14 |
| SLOW_WAIT_MS | 8,000, after which "Still working on it." appears once under the waiting message and is announced once in the status region (task 22.7) | ms | Fixed | 4.7 |
| CLOUD_MODEL_ID | `gemini-2.5-flash`; check before release that Google still offers it | model id | Fixed | 7.5 |
| MAX_STEPS | 8, which keeps an on-device answer short enough for HELP_TIMEOUT_MS | Guidance_Steps | Fixed | 5.11, 5.13 |
| PLAIN_GRADE_MAX | 7 | Flesch-Kincaid grade | Fixed | 4.3, 5.4 |
| AI_GRADE_TOLERANCE | 10, the highest grade at which an AI_Model answer that passes every other check is still shown (task 22.6) | Flesch-Kincaid grade | Fixed | 4.3, 5.4 |
| REWRITE_MIN_MS | 3,000, the least time left in a provider's share for its one rewrite (task 22.6) | ms | Fixed | 7.14 |
| ADVICE_SENTENCE | lookalike-site: `This site might not be the real <brand>, so close it and type the address yourself.` tech-support: `This page might be a fake warning, so do not call the number and close the tab.` | text per warning type | Fixed | 4.12, 5.20 |
| SAFETY_NOTES | sensitive: "Only type this if the address bar shows the website you meant to visit." payment: "Check that the address bar shows the real website of the company you want to pay." | text per field kind | Fixed | 6.5, 6.6, 6.10 |
| SIGN_IN_WORDS | sign in, signin, log in, login, log on, sign on, forgot password, reset password | words | Fixed | 4.9 |
| PAY_WORDS | checkout, check out, payment, pay, basket, cart, billing, place order | words | Fixed | 4.9 |
| APPLY_WORDS | apply, application, register, registration, sign up, create account, claim, renew | words | Fixed | 4.9 |
| DECLINE_WORDS | reject all, reject, decline, no thanks, necessary only, essential only, not now, close | words | Fixed | 4.5 |
| SUBMIT_WORDS | submit, continue, next, send, save, confirm, sign in, log in, pay, place order, apply, register | words | Fixed | 4.5, 5.11 |
| LOOKALIKE_MAX_EDITS | 1 for brand labels from LOOKALIKE_MIN_LABEL to LOOKALIKE_LONG_LABEL minus one characters | Damerau-Levenshtein edits | Fixed | 8.1 |
| LOOKALIKE_MIN_LABEL | 6; shorter brand labels such as "chase" and "apple" allow only one adjacent swap, dropped letter, or doubled letter | characters | Fixed | 8.1 |
| LOOKALIKE_LONG_LABEL, LOOKALIKE_LONG_MAX_EDITS | 8 and 2: brand labels of 8 characters or more allow two edits | characters, edits | Fixed | 8.1 |
| LOOKALIKE_NEAR_MISS | apply, chaser, chasm, amazing, cloud, paypay: real sites and words near a brand label, skipped by the close-spelling rule; reviewed, and checked at task 17.5 | registrable labels | Fixed | 8.1, 8.2 |
| LOOKALIKE_EXTRA_WORDS | account, alert, billing, confirm, delivery, help, login, online, parcel, pay, payment, refund, secure, security, service, signin, support, track, tracking, update, verify, wallet, joined before or after the brand label | words | Fixed | 8.1 |
| LOOKALIKE_ALLOW | Empty at first, then filled at build time by running the match rules over a top-sites list and reviewing every hit, such as cloud.com, which is one edit from icloud | host names | Fixed | 8.1, 8.2 |
| PUBLIC_SUFFIXES | Public Suffix List snapshot at build time: the ICANN section plus private entries for free hosting such as github.io, pages.dev, and web.app, so "paypal-verify.github.io" gives the label "paypal-verify" | suffix list | Fixed | 8.1 |
| CONFUSABLES | Snapshot at build time of the Unicode confusables data (UTS #39) for characters that look like Latin letters or digits, such as Cyrillic, Greek, and fullwidth forms | character map | Fixed | 8.1 |
| SCAM_RECHECK_MS | 500 | ms | Fixed | 8.3, 11.10 |
| TECH_SUPPORT_PHRASES | "your computer is locked", "your computer has been locked", "your computer has been blocked", "your computer is infected", "virus detected", "viruses detected", "your files will be deleted", "do not restart your computer", "do not close this page" | phrases | Fixed | 8.3 |
| PHONE_PATTERN | An optional "+" and then 10 to 15 digits in groups split by spaces, dots, hyphens, or brackets, such as 1-800-555-0199 or +44 20 7946 0958 | pattern | Fixed | 8.3 |
| COUNTDOWN_TICKS | 2, so a countdown that ticks each second is seen in about 2 seconds | decreases in a row | Fixed | 8.3 |
| TECH_SUPPORT_WEIGHTS | phrase 4, phone 2, full screen 2, countdown 1, `beforeunload` trap 1 | points | Fixed | 8.3, 8.6 |
| SCAM_AMBIGUOUS_SCORE | 3 | points | Fixed | 8.6 |
| SCAM_CLEAR_SCORE | 6 | points | Fixed | 8.3, 8.6 |
| AMBIGUOUS_FALLBACK_SCORE | 5 | points | Fixed | 8.8 |
| AMBIGUOUS_TIMEOUT_MS | 20,000 | ms | Fixed | 8.8, 8.17 |
| WARNING_HOLDBACK_MS | 600,000 | ms | Fixed | 8.15 |
| WARNING_TEXT | lookalike-site: `This site might not be the real <brand>. Close it and type the address yourself.` tech-support: `This page might be a fake computer alert. Real companies don't do this. Close the tab and don't call the number.` Each Stretch_Warning module adds its own entry. | text per warning type | Fixed | 8.1, 8.3, 8.9, 8.10 |
| LARGE_PAYMENT_LIMIT | 500 in dollars, pounds, or euros; totals in other currencies are not checked | currency units | Fixed | 11.8 |
| MAX_COVER_FRACTION | 0.5 | share of the viewport area | Fixed | 8.12 |
| BASE_FONT_PX | 20, the Ghost_UI default text size | px | Scaled by Text_Size, 100% to 200% | 13.2, 14.6 |
| BUBBLE_FONT | `Verdana, "DejaVu Sans", Arial, sans-serif`; Verdana ships with Windows and macOS, and DejaVu Sans with most Linux systems | CSS font-family | Fixed | 14.10 |
| `summon-ghost` suggested key | Alt+Shift+H on every platform (Option+Shift+H on a Mac), "H for help" | key combination | Changeable at chrome://extensions/shortcuts, outside the Caregiver_Panel | 4.2, 14.4, 14.8, 14.11 |
| EMAIL_SUBJECT | "Can you check a website for me?" | text | Fixed | 9.3 |
| CONCERN_SENTENCE | lookalike-site: `It might not be the real <brand>.` tech-support: `It looks like a fake computer warning.` | text per warning type | Fixed | 9.11, 9.14 |
| WARNING_TYPE_LABELS | lookalike-site: "Possible fake copy of a real site"; tech-support: "Looks like a fake computer warning"; each Stretch_Warning module adds its own | text per warning type | Fixed | 10.6 |
| WARNING_HISTORY_MAX | 1,000 | entries | Fixed | 10.5 |
| CLOUD_KEY_PATTERN | `^AIza[0-9A-Za-z_-]{35}$`, the 39-character Google API key format | pattern | Fixed | 13.6 |
| DEFAULT_SETTINGS | offerBudget 3, hesitationMs HESITATION_MS, abandonMs ABANDON_MS, voiceOutput false (so the Ghost never starts talking unannounced), localVoiceFallback false (the computer's voice reads only when the Caregiver allows it, task 24.6), textSize 100, quietMode false, modelLocation 'on-device', cloudApiKey and the caregiver name, email, and phone empty | `Settings` | Offer_Budget 0 to 10, Text_Size 100 to 200, the others as 13.6 allows | 3.2, 3.3, 7.2, 13.2, 13.6 |
| SCHEMA_VERSION | 1 | version number | Fixed | 13.7 |

Weights reasoning: a Rage_Click or Repeated_Error (2 points) shows frustration on its own and crosses the threshold of 1. A Hesitation (2 points) is also enough on its own, so the Ghost offers help after one long pause on a form or dialog. A left form (1 point) can be the User stepping away, so it takes two within SIGNAL_LIFETIME_MS, or one together with another signal.

Scam score check: a phrase with a phone number scores 6 (clear); a phrase alone (4) or a phone number with one other fact (3 or 4) falls in the band from 3 up to 6; every other single fact (at most 2) stays below it. With no model answer, 5 needs a phrase plus a countdown or a trap, or a phone number in full screen plus one more fact. A countdown with a `beforeunload` trap, as on a ticket checkout, scores 2 and never reaches the band.

The other stretch values that the requirements list (the Remote_Access_Software list, the Pressure_Language phrases, and the Unexpected_Download, Login_Flow, and message-link rules) are set in each stretch module's design when that module is built.

### Storage keys

`chrome.storage.local` holds only these keys (3.12, 13.3, 13.7):

| Key | Type | Written by | Criteria |
|---|---|---|---|
| `schemaVersion` | `number`, equal to SCHEMA_VERSION | Service worker, in `runtime.onInstalled` | 13.7 |
| `settings` | `Settings` | Caregiver_Panel, and DEFAULT_SETTINGS on install | 7.2, 7.7, 13.1 to 13.7 |
| `governor` | `GovernorRecord` | Interruption_Governor host | 2.6, 3.1, 3.12 |
| `closedWarnings` | `ClosedWarnings` | Scam_Detector coordinator | 8.15 |
| `warningHistory` | `WarningHistoryEntry[]`, oldest first, at most WARNING_HISTORY_MAX | Warning_History queue in the service worker | 10.1, 10.2, 10.5 |

- Migrations: a release that changes a stored shape raises SCHEMA_VERSION and adds a migration. On `runtime.onInstalled` with reason `update`, the service worker runs each migration from the stored version up to SCHEMA_VERSION in order, then saves the new version. A stored version above SCHEMA_VERSION, after a downgrade, is left alone, and `readSettings` replaces any value it cannot read. No migration deletes `settings` or `warningHistory` (10.5, 13.7).
- `chrome.storage.session` holds `signals` (`Record<string, StruggleSignal[]>` by Page_Key, pruned at SIGNAL_LIFETIME_MS, with at most PAGE_SIGNALS_MAX per Page_Key, dropping the oldest first), `tabs` (`Record<number, TabRecord>` by tab id), and `onDeviceStatus` (refreshed by each 7.8 check). Content scripts read neither area.

### Brand_List

`src/scam/brands.ts` exports the Brand_List as `readonly Brand[]`, which the match rules try in order (8.1).

- `name` is the brand's own spelling, shown in warnings, such as "USPS" (8.11). Brand_List entries are not Built_In_Text, so a lookalike-site warning may name Microsoft (15.5).
- `domains` holds lowercase ASCII registrable domains under PUBLIC_SUFFIXES, with every real ending the brand uses and no subdomains, which count through the suffix match (8.2). Each domain's label becomes a lookalike target, so domains whose label is an everyday word, such as live.com and office.com, stay off the list and get no lookalike-site warning either way.
- A unit test checks that each domain is registrable, lowercase, and listed once. The LOOKALIKE_ALLOW top-sites run also reports real sites that the rules flag, such as an Amazon or Google country site missing from this starter list, and hyphenated words that hold a short label, such as "pop-ups" for UPS.

| Brand (`name`) | Real registrable domains (`domains`) |
|---|---|
| Amazon | amazon.com, amazon.co.uk, amazon.ca, amazon.com.au, amazon.ie, amazon.de, amazon.fr, amazon.es, amazon.it, amazon.in |
| PayPal | paypal.com, paypal.me |
| Apple | apple.com, icloud.com |
| Microsoft | microsoft.com, microsoftonline.com |
| Google | google.com, google.co.uk, google.ca, google.com.au, google.ie, gmail.com |
| Netflix | netflix.com |
| USPS | usps.com |
| UPS | ups.com |
| FedEx | fedex.com |
| DHL | dhl.com, dhl.de |
| Royal Mail | royalmail.com |
| HMRC | hmrc.gov.uk |
| IRS | irs.gov |
| Chase | chase.com, chase.co.uk |
| Bank of America | bankofamerica.com |
| Wells Fargo | wellsfargo.com |
| HSBC | hsbc.com, hsbc.co.uk, hsbc.com.hk |
| Barclays | barclays.co.uk, barclays.com |
| Facebook | facebook.com |
| WhatsApp | whatsapp.com |

## Correctness Properties

A property is a statement about the system that must hold for every valid input or run, written so that a property-based test can check it against many generated inputs.

Each property has one fast-check test file in `tests/property/`, runs at least 100 generated cases, and carries the tag `Feature: kindly-ghost, Property N: <title>`. Properties 1 to 4 are the Interruption_Governor tests that the Requirement 16 criterion 5 hook runs on save. Properties 10 to 12 test the same module, so the hook runs them too, and all seven run in plain Node. For event sequences, a test harness plays the host's part. On each allow it appends `now` to `offerTimes`, sets `resetAt`, and marks a Speech_Bubble as shown until the sequence closes it. It sets `resetAt` on each Summon and `dismissedAt` on each Dismissal, and at each generated browser restart it round-trips the `governor` record through JSON and clears the session data. Properties that build documents run in Vitest's jsdom environment, with `checkVisibility()` stubbed from each generated element's hidden flag.

### Property 1: Budget

*For any* sequence of timestamped events across any number of tabs and Page_Keys, including browser restarts and Offer_Budget changes within 0 to 10, `decide()` allows an Unsolicited_Offer only when fewer Unsolicited_Offers than the Offer_Budget then in force were allowed less than 60 minutes earlier, so with a fixed Offer_Budget no Rolling_Hour holds more Unsolicited_Offers than the Offer_Budget. Each allowed offer counts whether the User accepts, dismisses, or ignores it, and Summons and Scam_Warnings add nothing to `offerTimes`.

Module: `decide()` in `src/governor/` with the host harness. Generators: event sequences with non-decreasing timestamps that mix bursts of Struggle_Signals in several tabs, offers that are accepted, dismissed, or left open, Summons, Scam_Warnings, setting changes, and restarts.

**Validates: Requirements 3.1, 3.7**

### Property 2: Typing

*For any* `DecideInput` whose `state.activeTyping` is true, `decide()` denies the Unsolicited_Offer, whatever the signals, settings, and other fields hold.

Module: `decide()` in `src/governor/`. Generators: arbitrary `DecideInput` values with `activeTyping` set to true, weighted toward inputs that would otherwise be allowed, such as a Struggle_Confidence far above the threshold, empty `offerTimes`, a Visible_Page, and no Speech_Bubble.

**Validates: Requirements 3.4**

### Property 3: Cooldown

*For any* event sequence in which a Dismissal happens on a Page_Key at time `d`, `decide()` denies every Unsolicited_Offer for that Page_Key, from any tab and after any reload or restart, at every time `now` with `now - d < DISMISS_COOLDOWN_MS`, including times before `d` after the clock is set back.

Module: `decide()` in `src/governor/` with the host harness. Generators: event sequences with Dismissals on several Page_Keys, the same Page_Key open in several tabs, reloads, restarts, and backward clock jumps inside the cooldown.

**Validates: Requirements 2.6**

### Property 4: Quiet mode

*For any* event sequence, `decide()` allows zero Unsolicited_Offers at every point where Quiet_Mode is on, whatever the signals, budget, and other inputs.

Module: `decide()` in `src/governor/` with the host harness. Generators: the Property 1 event sequences with Quiet_Mode turned on and off at random points, including during bursts of Struggle_Signals.

**Validates: Requirements 3.5**

### Property 5: Redaction

*For any* generated document whose form fields hold unique marker values and whose visible text holds generated card and ID numbers, `buildOutline()` returns an outline that contains none of the markers or numbers, and the outline stays the same when a field's value changes without changing whether the field is filled. Every Helper and Scam_Detector model request built from that outline holds the fixed instructions and the outline JSON and nothing else taken from the Page.

Module: `buildOutline()` in `src/watcher/`, `redactNumbers()` in `src/shared/`, and the Helper and Scam_Detector prompt builders. Generators: forms that mix Sensitive_Fields, Payment_Fields, and ordinary fields (text, password, select, radio, checkbox, textarea, and contenteditable), with markers set through the `value` property, the `value` attribute, selected options, and checked states, and with labels from every label source; and visible text with Luhn-valid card numbers and numbers in the ID_NUMBER_PATTERNS formats, set off by spaces or punctuation.

**Validates: Requirements 6.1, 6.2, 6.4, 6.11, 8.7**

### Property 6: Grounded steps

*For any* generated document, its outline, and any model `StepsAnswer` that mixes outline selectors, selectors that match zero or several elements, and invalid CSS, the steps passed to the Ghost_UI are exactly the answer's steps, in answer order, whose selector is an outline selector that matches exactly one element, each with `fieldKind` taken from the outline. When the document changes before a highlight, the Ghost_UI skips every step whose selector no longer matches exactly one element.

Module: the selector checks in the service worker and the content script, and the Ghost_UI's step order in `src/ui/`. Generators: documents with repeated structures and duplicate ids, answers that mix outline selectors with random and malformed ones, and DOM changes between steps that remove, copy, or rename Target_Elements.

**Validates: Requirements 5.11, 5.12**

### Property 7: No actions

*For any* generated document and any sequence of User actions on the Ghost_UI (accepting and dismissing offers, Summons, Show_Me_Mode steps with scrolling, Esc presses, closes, and Message_Preview choices), the Ghost_Extension's code dispatches zero click, keyboard, input, change, and submit events to host Page elements and calls no `click()`, `submit()`, `requestSubmit()`, field value or `checked` setter, navigation method, or `window.close()` on the host Page. The host Page's field values, forms, and URL stay as they were.

Module: the content script (Watcher, Ghost_UI, and the Ask_Someone_Button code) in jsdom, with spies on `EventTarget.prototype.dispatchEvent` and on the methods and setters above. Generators: documents and action sequences; the test fires the User's events through saved original references, so the spies record only calls from extension code.

**Validates: Requirements 5.15, 5.16**

### Property 8: No false alarm on real brands

*For any* Brand_List domain with any generated subdomain prefix, letter case, and trailing dot, `lookalikeBrand()` returns `null`. *For any* host that is neither a Real_Brand_Domain nor in LOOKALIKE_ALLOW and is made from a brand's `names` entry by one of these changes, `lookalikeBrand()` returns a brand, so the lookalike-site Scam_Warning always fires: character swaps from the skeleton's look-alike groups or CONFUSABLES, one adjacent transposition in a name of at least LOOKALIKE_MIN_LABEL characters, an added word (any word after a hyphen, or a LOOKALIKE_EXTRA_WORDS word joined without one), or a different public suffix. A name of LOOKALIKE_NO_TYPO_LABEL characters or fewer gets only the exact label, the hyphen-part change, and the different suffix. Everyday words are never names, so hosts with a real site's label alone, such as live-chat.org or office-supplies.com, are not required to warn.

Module: `lookalikeBrand()` and `skeleton()` in `src/scam/`, which take only the host name, so no AI_Model answer can change the result. Generators: Real_Brand_Domains with random subdomain labels, and lookalikes from one of those changes, with Unicode labels passed through `new URL()` so they arrive in punycode, as `location.hostname` gives them.

**Validates: Requirements 8.1, 8.2**

### Property 9: Caregiver summaries are redacted

*For any* generated Page whose Sensitive_Fields hold unique marker values, with or without a shown Scam_Warning, the Caregiver_Message in the Message_Preview, the decoded address and body of the `mailto:` and `sms:` links, and the copied text contain none of the markers. Each decoded body and the copied text equal the Message_Preview text exactly.

Module: the Ask_Someone_Button code in `src/ui/` (the message input builder, `caregiverMessage()`, `mailtoUrl()`, and `smsUrl()`), in jsdom with a clipboard mock. Generators: forms with every Sensitive_Field kind (password, PIN, one-time code, card number, expiry date, security code, and ID number) holding markers, mixed with ordinary fields, and Caregiver contact details that `validateSetting()` accepts.

**Validates: Requirements 9.3, 9.4, 9.5, 9.8**

### Property 10: Governor determinism

*For any* `DecideInput`, calling `decide()` twice, on a deep copy, and with the system clock faked to different times returns deep-equal Decisions and leaves the input unchanged.

Module: `decide()` in `src/governor/`. Generators: arbitrary `DecideInput` values, including `null` state or settings, empty and long signal lists, many Page_Keys, and stored times later than `now`.

**Validates: Requirements 3.11**

### Property 11: Offers follow live Struggle_Confidence

*For any* `DecideInput`, `struggleConfidence()` equals the sum of the weights of that Page_Key's signals with `resetAt < time <= now` and `now - time < SIGNAL_LIFETIME_MS`, so no signal recorded up to the latest Unsolicited_Offer or Summon on that Page counts. `decide()` denies whenever that sum is at or below CONFIDENCE_THRESHOLD, and allows whenever the sum is above it and every other rule passes.

Module: `struggleConfidence()` and `decide()` in `src/governor/`, with the host harness setting `resetAt` at each allow and Summon. Generators: signals of every type for several Page_Keys, with times just before, at, and after `resetAt` and the lifetime edge, and inputs that pass every other rule.

**Validates: Requirements 1.7, 1.8, 1.9, 1.10**

### Property 12: Bubble-shown denial and fail-closed reads

*For any* `DecideInput` in which a Speech_Bubble is shown on any Page, the Page is not a Visible_Page, or `state` or `settings` is `null`, `decide()` denies the Unsolicited_Offer whatever the other fields hold, with reason `unreadable` whenever `state` or `settings` is `null`.

Module: `decide()` in `src/governor/`. Generators: arbitrary inputs with one or more of these conditions forced, weighted toward inputs that would otherwise be allowed.

**Validates: Requirements 3.8, 3.9, 3.13**

### Property 13: Local_Fallback output limits

*For any* generated document, `fallbackSummary(buildOutline(doc))` gives at most 3 sentences, starting with a purpose sentence and a want sentence from the templates, and `fallbackSteps()` on the same outline gives at most MAX_STEPS steps that target no element twice, each with a one-sentence instruction and a selector that matches exactly one element of the document. Every sentence passes `checkPlainLanguage()`, and the same outline always gives deep-equal answers.

Module: `fallbackSummary()` and `fallbackSteps()` in `src/helper/`, with `buildOutline()` in jsdom. Generators: documents with and without dialogs, cookie banners, Form_Errors, required fields, and submit buttons, and labels that are long, hold punctuation such as "Mr." or quote marks, or use non-Latin scripts.

**Validates: Requirements 4.3, 4.4, 4.5, 4.9, 5.4, 5.11**

### Property 14: Scam_Warning wording

*For any* warning type in the build, any Brand_List brand, and any value that a Stretch_Warning text inserts, such as a generated total, the filled WARNING_TEXT has at most 3 sentences and 25 words, passes `checkPlainLanguage()`, includes a sentence that tells the User what to do instead, and has no exclamation mark and no all-capital word other than Brand_List names and the abbreviations OK, ID, and PIN. Every sentence in it or in ADVICE_SENTENCE that calls the site or the Page a scam, fake, or the real brand also holds a likelihood word such as "might" or "looks like".

Module: WARNING_TEXT and ADVICE_SENTENCE in `src/shared/constants.ts` and each bundled module in `src/scam/stretch/`. Generators: `fc.constantFrom()` over warning types and Brand_List names, plus generated amounts, currencies, and repeat periods for texts that insert them.

**Validates: Requirements 4.12, 8.9, 8.10, 8.11**

### Property 15: Caregiver_Message limits and domain only

*For any* generated Page URL, title, and form, with or without a Scam_Warning, the Caregiver_Message has at most 3 sentences and 40 words that pass `checkPlainLanguage()` with the domain scored as one word, names the kind of every editable Sensitive_Field and Payment_Field, states the warning's concern as a likelihood when there is a warning, and ends with "Is it OK to go on?". It contains the URL's host name and none of the path, query, fragment, or title markers, and no value from any Payment_Field.

Module: the message input builder and `caregiverMessage()` in `src/ui/`, in jsdom. Generators: URLs with long, multi-label, and punycode host names and marker paths, queries, fragments, and titles; forms whose Sensitive_Fields and Payment_Fields are each found by only one of type, autocomplete, name, or label, with Payment_Fields holding marker values; and every warning type with every Brand_List brand.

**Validates: Requirements 9.8, 9.9, 9.10, 9.11, 9.14**

### Property 16: Warning_History stores only the host name

*For any* generated URL with user info, port, path, query, and fragment markers and any shown Scam_Warning, the entry that the `warning-event` adds has `domain` equal to the URL's ASCII host name and contains none of the markers. `appendEntry()` adds exactly one entry for a new `id` and none for an `id` already in the list, and drops the oldest entries first once the list passes WARNING_HISTORY_MAX.

Module: the `warning-event` entry builder in the content script and `appendEntry()` in the service worker. Generators: URLs with Unicode hosts, IP addresses, and ports; histories from empty to past WARNING_HISTORY_MAX entries with resent `id` values; and every warning type.

**Validates: Requirements 10.1, 10.4, 10.5**

### Property 17: Settings validation keeps the old value

*For any* setting and any input, including values at, inside, and just outside each allowed range, wrong types, and text with extra spaces, `validateSetting()` accepts exactly the values that Requirement 13 criterion 6 allows, and for a rejected input it returns a message that names the setting and its allowed range or format while the panel's save step writes nothing. *For any* stored value, `readSettings()` keeps every valid field and replaces every other field with its DEFAULT_SETTINGS value, so Model_Location is On_Device_Model unless the stored `modelLocation` is `'cloud'`.

Module: `validateSetting()` and `readSettings()` from the settings schema in `src/shared/`, checked against an oracle written from the wording of 13.6. Generators: boundary values for each number setting, email addresses and phone numbers that pass or break one rule at a time, names of 50 and 51 code points, keys that match or nearly match CLOUD_KEY_PATTERN, and stored values from `fc.anything()`.

**Validates: Requirements 3.3, 7.2, 13.5, 13.6, 13.7**

### Property 18: On_Device_Status mapping and model routing

*For any* `availability()` outcome and Chrome version, the status mapping returns exactly one On_Device_Status, giving "ready" only for `"available"` on Chrome 138 or later and "cannot run" for any outcome outside the Key Decision 1 table. *For any* saved Model_Location value, On_Device_Status, Share_Consent state, and sequence of provider results, the Helper router and the Scam_Detector coordinator ask the Cloud_Model only for a saved `'cloud'` with Share_Consent for the request's tab and Page_Key and ask the On_Device_Model only when the status is "ready", and the router returns the first answer that passes its checks in chain order, or else the Local_Fallback's answer.

Module: the status mapping, `providerChain()`, and the router in `src/helper/`, and the coordinator's model choice, with mocked providers and fake timers. Generators: the four documented results, other strings, rejections, and a missing `LanguageModel` global; Chrome versions; Model_Location values from `fc.anything()` passed through `readSettings()`; consent for the same or another tab and Page_Key; and provider results (an answer, an error, no answer before CLOUD_TIMEOUT_MS or the request deadline, or an answer that fails the checks).

**Validates: Requirements 7.2, 7.3, 7.5, 7.9, 7.11, 7.14, 7.15, 8.20**

Behaviors that need a real browser or real model output have no property. Example tests in `tests/unit/` and e2e runs in `tests/e2e/` cover them: the time limits (such as 1.9, 2.3, 4.6, 8.1, 8.3, and 10.1); layout, focus, and screen-reader behavior (2.8, 3.10, 5.2, 5.5, 5.10, 8.12, 8.13, 8.19, 14.4, 14.6, and 14.11 to 14.13); reading aloud (Requirement 12); Struggle_Signal detection, also replayed from recorded sessions (1.1 to 1.6); Tech_Support_Scam_Pattern detection on the hosted scam pages (8.3, 16.11); and the quality of real On_Device_Model and Cloud_Model answers, which pass through the Helper's answer checks before use. Small fixed tables and boundaries, such as DEFAULT_SETTINGS, the Ambiguous_Case score band, and the Scam_Warning hold-back in 8.15, get example tests at their edges.

## Error Handling

Each failure ends in a state that the requirements define. These rules hold for every row:

- Offers fail closed: any failure that leaves an offer decision in doubt denies the Unsolicited_Offer (3.13).
- A failure never moves a request toward the Cloud_Model. The provider chain only moves from the Cloud_Model toward the User's computer (7.3, 7.14).
- Error logs in every context hold only the module name, the error name or HTTP status, and the request id, never a Page_Outline, page text, a field value, or the API key (6.3, 7.7).
- No failure in the Helper, the Warning_History, or messaging hides a Scam_Warning that the Local_Scam_Rules decided to show.

| Failure | Behavior | Criteria |
|---|---|---|
| A `chrome.storage` read rejects, or the stored `governor` record, Offer_Budget, or Quiet_Mode value fails validation | The host passes `null` as `state` or `settings`, and `decide()` denies every Unsolicited_Offer with reason `unreadable`. The host reads again on each later input and decides normally once it can read all three. A `governor` record that fails validation stays as it is until the next browser start, when the `runtime.onStartup` listener replaces it with an empty one. Summons and Scam_Warnings do not pass through `decide()`, so they keep working. | 3.13 |
| The On_Device_Status is not "ready", the offscreen document fails to open, or the model session or `prompt()` rejects or returns an answer that fails the Helper's checks | While Model_Location is On_Device_Model, the router moves to the Local_Fallback, which is pure and never throws, so the User still gets a Page_Summary or Guidance_Steps. A `scam-check` gets "no answer", and the rule decides alone. | 7.11, 7.12, 8.8 |
| While Model_Location is Cloud_Model, a Gemini request returns an HTTP error status (such as for a rejected key or a rate limit), cannot reach Google, or has no answer after CLOUD_TIMEOUT_MS (20 seconds) | The router aborts a request that is still open, then tries the On_Device_Model when the On_Device_Status is "ready", then the Local_Fallback. A failed cloud `scam-check` counts as no answer. | 7.14, 8.8 |
| No Page_Summary or Guidance_Steps reach the content script within HELP_TIMEOUT_MS (35 seconds) of the User's action | A summary request ends in the could-not-read `notice` with its try-again button. A steps request ends in the 5.13 cannot-find-a-next-step `notice`, and Show_Me_Mode does not start. The content script drops any later `help-result` with that request id, and try-again sends a new id with a fresh Page_Outline. | 4.8, 5.13 |
| No step in the answer passes selector validation, or none still matches exactly one element when the steps arrive | An answer with no valid step counts as an error, so the router tries the next provider. When the Local_Fallback also gives none, the Ghost_UI shows the 5.13 message and does not start Show_Me_Mode. | 5.11, 5.13 |
| The Target_Element leaves the DOM or stops matching exactly one element before Step_Completion | The Ghost_UI re-checks on each `MutationObserver` callback, at most once per animation frame, and counts the step as a skip under 5.12. It highlights the next step that still matches, or shows the 5.8 no-more-steps message and ends Show_Me_Mode, removing the Spotlight within 1 second. | 5.8, 5.12, 5.18 |
| An On_Device_Model download stops: `create()` rejects, or a check finds "needs a download" while the saved `onDeviceStatus` is "downloading" | The Caregiver_Panel shows the did-not-finish message and the download button again. The comparison with the saved status also catches a download that stopped while the panel was closed, so the message shows when the panel next opens. The Helper uses the Local_Fallback in the meantime. | 7.10, 7.11, 7.17 |
| `navigator.clipboard.writeText()` is missing or rejects, and the `execCommand('copy')` fallback fails too | The Message_Preview shows the copy-did-not-work message in place of the confirmation and keeps the full message on screen, so the User can still select it or use a send choice. | 9.15 |
| No app on the computer handles `mailto:` or `sms:` links, so a send choice opens nothing | A link with no handler fails without any event that the Ghost_Extension can see. The Message_Preview therefore always stays open after a send choice, with Copy and the 9.13 note to press Send or to use Copy if no new message opened. | 9.13 |
| No voice has `localService === true`, even after `voiceschanged`, or `speechSynthesis` is missing | `speak()` does nothing, no stop-speaking button appears, and the Caregiver_Panel shows the voice-unavailable message next to Voice_Output. An utterance `error` event, such as "not-allowed", hides the stop-speaking button and leaves the text on screen (Key Decision 4). | 12.2, 12.3, 12.4 |
| The User activates the toolbar button or presses the Summon shortcut on a Restricted_Page, such as a `chrome://` page, the New Tab page, or the Chrome Web Store | The `summon` message finds no content script, and `chrome.scripting.executeScript` is refused, so the service worker shows the 4.11 message in the `restricted.html` toolbar popup, for the toolbar button and the shortcut alike, as the Restricted_Page popup bullet in Manifest permissions describes. It sets the tab's popup, calls `openPopup()`, and then clears the tab's popup, and it opens a small popup window with `chrome.windows.create()` when `openPopup()` throws. The message never loads in the restricted tab itself. | 4.11, 5.16 |
| A tab that was open before the Ghost_Extension was installed, updated, or turned on has no content script yet | On `runtime.onInstalled`, and on the service worker's first start after the Ghost_Extension is turned on, the service worker injects the content script into each open `http:` and `https:` tab. When a Summon finds no content script, the service worker injects it into that tab and sends the Summon again. Each new copy fires a DOM event with no data when it starts. An older copy left by an update removes its listeners and Ghost_UI host when it hears that event, but only if its own `chrome.runtime.id` is undefined, so a Page that fires the event removes nothing. | 4.2, 13.4 |
| Chrome stops or restarts the service worker during a request | Listeners are registered at the top level of the worker script, so the event that wakes the worker is delivered, and the restarted worker reads all state from `chrome.storage`. When a reply is lost, the content script resends a `help-request`, `scam-check`, or `warning-event` once with the same request id or entry `id`, and `appendEntry` adds a resent entry only once. A request still unanswered at its deadline ends in the 4.8 or 5.13 message or the 8.8 rules-alone decision. For a lost `watch-event` reply, the content script sends its current typing, visibility, and Speech_Bubble state in place of the signal, so an offer that was saved but never shown counts against the Offer_Budget without leaving a Speech_Bubble flag that blocks offers in every tab. | 3.1, 3.9, 4.8, 5.13, 8.8, 10.1 |

## Testing Strategy

The suite has four layers: property tests for the 18 correctness properties, example tests for what the properties skip, accessibility checks, and end-to-end runs in a real browser. Vitest runs the first two in Node or jsdom. Playwright runs the axe scans and the end-to-end runs against the built extension, and people do the manual accessibility passes.

### Property-based tests

- Library and runs: Vitest with fast-check. A Vitest setup file calls `fc.configureGlobal({ numRuns: 100 })`, and a test may raise `numRuns` but never lower it, so each property runs at least 100 generated cases.
- Tags: each test's name is its tag, `Feature: kindly-ghost, Property N: <title>`, such as `Feature: kindly-ghost, Property 1: Budget`, so a test-name filter can select any property.
- Files: one test file per property under `tests/property/`, named `property-<NN>.test.ts` after the property's number in Correctness Properties, written with two digits, such as `property-01.test.ts` for Property 1: Budget and `property-18.test.ts` for Property 18.
- Environments: the files for properties 1 to 4 and 10 to 12, which test `src/governor/`, run in plain Node with no `chrome` or DOM mock. Files that build documents use Vitest's jsdom environment, with a small typed fake of `chrome.runtime` messaging and `chrome.storage` where a property crosses contexts.
- Failures: fast-check shrinks each counterexample and prints its seed and path. Each counterexample found is added to that property's `examples` option in `fc.assert`, so every later run checks it again.

### Example and unit tests

Vitest example tests in `tests/unit/` cover what the properties skip, with fake timers for every time limit. Each test names the criteria it checks.

| Area | Examples and edge cases | Criteria |
|---|---|---|
| Watcher | Each Struggle_Signal type 1 ms before and at its threshold, a Rage_Click chain of five presses that records one signal, a Form_Error repeated across a reload, idle time that stops while the Page is hidden, and no signal while a Speech_Bubble is shown | 1.1 to 1.5, 1.11 |
| Interruption_Governor host | One allow when two tabs ask at once for the last place in the Offer_Budget, re-decisions at `retryAt`, a tab's flags cleared when it closes or loads a new document, also one with no content script, and kept on a same-document navigation, and a damaged `governor` record replaced at the next browser start | 1.9, 3.1, 3.4, 3.9, 3.13 |
| Helper | Answer checks that reject a two-sentence field, a grade above 7, and a Microsoft_Mark that the outline lacks; ADVICE_SENTENCE on a Page with a shown warning; and the Safety_Note for the first Sensitive_Field or Payment_Field | 4.3, 4.4, 4.12, 5.20, 6.5, 6.6, 15.6 |
| Scam_Detector | The score band at 2, 3, 5, and 6 points, a verdict that arrives after AMBIGUOUS_TIMEOUT_MS, the hold-back 1 ms before and at WARNING_HOLDBACK_MS, and warnings shown while Quiet_Mode is on | 8.6, 8.8, 8.15 to 8.17 |
| Ghost_UI | The `BubbleState` transitions, one Esc press closing every part tied to Esc, focus left in place for offers and warnings and returned on close, Helper text holding HTML shown as plain text, and the Calm_Style and Microsoft_Mark checks over all Built_In_Text | 2.3 to 2.5, 3.10, 4.10, 8.11, 8.13, 14.13, 15.5 |
| Voice_Output | With a mocked `speechSynthesis`: only `localService` voices, `cancel()` before each new text, stops on close and on `pagehide`, and reading deferred until the Page is a Visible_Page | 12.1 to 12.6, 12.11, 12.12 |
| Caregiver_Panel | DEFAULT_SETTINGS on install, missing keys filled on update, migrations, the cloud confirmation with and without a key, the key never shown, and the Warning_History order, date format, and empty message | 7.4, 7.7, 7.16, 10.3, 10.6, 10.7, 13.2, 13.7 |
| Build and manifest | No microphone permission, no `chrome.storage.sync` use, the `connect-src` list, no `web_accessible_resources`, a product name with no Microsoft_Mark, and committed sprite states equal to a fresh run of the generator | 12.8, 13.3, 15.1, 15.3 |
| Project_Story | `tests/unit/project-story.test.ts` checks that `README.md` and `docs/kiro-writeup.md` name the product and the project only as "Kindly Ghost" and contain no Microsoft_Mark | 15.4, 15.7 |

### Accessibility checks

- Automated: `@axe-core/playwright` scans every Ghost_UI state (each `BubbleState`, including the Message_Preview, plus a Scam_Warning card and the Spotlight), every Caregiver_Panel section, and the `restricted.html` popup page, with the rule tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa`. Each state is scanned at Text_Size 100% and 200%, with reduced motion on, and on a host Page fixture whose styles try to break the overlay, such as white text on white, tiny fonts, and `!important` rules.
- Test build: axe-core and Playwright locators cannot enter a closed shadow root, so the test build opens the Ghost_UI's shadow root. One check on the release build confirms that the host element's `shadowRoot` is `null`.
- Manual passes before submission: a keyboard-only pass through each flow with Tab, Shift+Tab, Enter, Space, and Esc, and a screen-reader pass with NVDA on Windows or VoiceOver on macOS that checks the announcements in 14.4 and 14.12 and the focus return in 14.13. Both passes follow the checklist in `.kiro/steering/accessibility.md` (16.12).

### End-to-end tests

- Browser: Playwright's `launchPersistentContext` loads the unpacked test build with the `--load-extension` and `--disable-extensions-except` flags in Playwright's bundled Chromium, because branded Google Chrome no longer loads unpacked extensions from the command line. Playwright's mouse and keyboard input arrives as trusted events, so the Watcher treats it as the User's.
- Real-world flows (16.10): a government form, an online shop checkout, and a cookie wall followed by a login. Each script plays a User who gets stuck, accepts the Unsolicited_Offer, follows Show_Me_Mode, and stops before any real submission or payment. Repeat runs use saved copies of the pages, and one run against the live sites happens before submission.
- Hosted scam pages (16.11): a fake tech-support page and a phishing login page. The tech-support page shows a virus alert, a phone number, and a countdown, enters full screen, and adds a `beforeunload` trap. A local test server serves both pages, which never go on the public internet. The `--host-resolver-rules` flag maps lookalike hosts such as `paypa1.com` to that server. It also maps one real brand host there, which must show zero lookalike-site Scam_Warnings (8.2).
- Timing: these runs measure the time limits that properties skip, such as the lookalike-site warning within 1 second of `DOMContentLoaded` (8.1) and the tech-support warning within 2 seconds (8.3). The test build points the Cloud_Model at a local stub that answers, returns an error, or stays silent past CLOUD_TIMEOUT_MS, and the release build holds no stub address.
- Model answers: real On_Device_Model and Cloud_Model output gets a manual pass in Google Chrome on a computer that meets the Prompt API hardware bar. Every answer already passes the Helper's checks before use, so this pass judges whether the summaries and steps are correct and useful.

### Recorded "stuck" sessions

- Recordings (16.9): each file in `tests/sessions/` names a saved fixture page and lists the User's timed steps (clicks, key presses in a field, pauses, and submits) and the Struggle_Signals that the Watcher should record. The team acts the sessions out on copies of the real-world flows. Key presses are stored as counts, never as text, which matches what the Watcher may read (1.6).
- Replay through MCP: `.kiro/settings/mcp.json` configures a browser MCP server, either the Playwright MCP server or the Chrome DevTools MCP server. It connects to a Chromium that `npm run dev:browser` starts with the dev build loaded and a remote-debugging port open. During development the Kiro agent replays a session through the server, reads `signals` from `chrome.storage.session` on the Caregiver_Panel page, and compares their types and counts with the file.
- Sessions set Hesitation_Time and Abandon_Time to their minimums, 15 and 30 seconds, to keep replays short. The e2e suite replays the same files with Playwright, so a Watcher change that breaks a session also fails the e2e run.

### Release checklist

Before submission, the team checks by hand the criteria that no test covers: the demo video under 3 minutes, the README, and the Kiro write-up (16.13); the blog and social posts if the team enters the bonus prizes (16.14); the Resurrection category (16.17); and submission before December 4, 2026, 2:00 PM Pacific Time (16.15).

## Development Tooling

### Kiro hooks

The hooks live in `.kiro/hooks/` and run shell commands when files that match their path patterns change.

| Hook | Runs when | Command | Criteria |
|---|---|---|---|
| Governor properties | A file under `src/governor/` is saved | `npm run test:governor`, which runs `vitest run` on the Governor's property files, `tests/property/property-01.test.ts` to `property-04.test.ts` and `property-10.test.ts` to `property-12.test.ts`: properties 1 to 4, plus 10 to 12 from the same module | 16.5 |
| Ghost_UI axe scan | A file under `src/ui/` is saved, created, or deleted | `npm run test:axe`, which makes the test build and runs the axe scan from Accessibility checks | 16.6 |
| Sprite regeneration | The Ghost_Sprite_Source, `tools/sprites/ghost-source.svg`, is saved | `npm run sprites`, the generator in `tools/sprites/`, which rewrites every Ghost animation state | 15.1, 16.7 |

### Git pre-commit hook

- The `prepare` script runs `tools/install-git-hooks.mjs`, so each clone gets the hook on `npm install`. The script writes one file, `pre-commit`, into the repository's own hooks folder, `.git/hooks/`, which linked worktrees share. It never changes Git config, so `core.hooksPath` stays as it is.
- Git runs `.git/hooks/pre-commit` when `core.hooksPath` is not set. Where `/etc/gitconfig` points `core.hooksPath` at Code Defender's hooks, Code Defender's `pre-commit` hook runs its own checks and also runs `.git/hooks/pre-commit`, and a failure there stops the commit. So both sets of checks run. The project does not use Husky, because Husky always sets `core.hooksPath`, which would turn Code Defender's hooks off.
- The installed file only calls `tools/pre-commit.sh`, so the checks can change without a reinstall. The installer replaces a `pre-commit` file that it wrote before, and leaves any other one unchanged, with a note on how to call `tools/pre-commit.sh` from it.
- `tools/pre-commit.sh` stops the commit when `git check-ignore --no-index` reports any file under `.kiro/` as ignored (16.2). It then runs `vitest run tests/property`, which picks up every file in that folder, so a new property test joins the run without a hook change (16.8, 16.16).

### Steering documents

- `.kiro/steering/plain-language.md`, always included: Plain_Language at Flesch-Kincaid grade 7 or lower, short sentences of everyday words, a calm and kind tone in Calm_Style, likelihood words in every scam claim, and no Microsoft_Mark in Built_In_Text. It also states that the Ghost acts only through the User: it points and explains, and it never clicks, types, submits, or navigates for the User (5.15, 5.16). The rules apply to Built_In_Text and to the model prompts.
- `.kiro/steering/accessibility.md`, included when files under `src/ui/` or `src/panel/` are in context: a WCAG 2.2 Level A and AA checklist for the Ghost_UI and the Caregiver_Panel. It covers keyboard access with no trap, focus order, visible focus that the Ghost never fully hides, targets of at least 24 by 24 CSS pixels, 4.5:1 contrast for all text, text at 200% without loss, status messages, labels and error messages, no flashing, reduced motion, no action that needs dragging, and Spooky_Styling only on the Ghost (Requirement 14).

### License and the `.kiro` folder

- `LICENSE` at the repository root holds the MIT License text (16.1). The bundled Public Suffix List and Unicode confusables snapshots keep their own licenses, MPL 2.0 and the Unicode License, and the build copies both notices into the extension package.
- The `.kiro/` folder is committed at the repository root with the specs, the steering documents, the hooks, and `settings/mcp.json`, which holds no keys or tokens. `.gitignore` never lists `.kiro` or a path inside it, and the pre-commit check enforces this (16.2 to 16.4, 16.9).
