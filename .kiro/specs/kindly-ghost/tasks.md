# Implementation Plan: Kindly Ghost

## Overview

This plan builds the "Kindly Ghost" Chrome extension (Manifest V3) in TypeScript with Vite, Vitest, fast-check, Playwright, and axe-core, as design.md describes. The order follows the source document: scaffold, a spike on the design's open points, the Interruption_Governor, the Watcher, the Page_Outline with redaction, the Helper, the Ghost_UI, the Caregiver_Panel, accessibility, the real-world flows, the scam safety nets, and delivery. Each correctness property in design.md has one required test file, `tests/property/property-NN.test.ts`, written in a task placed next to the code it tests. Only the Requirement 11 Stretch_Warnings and the Voice_Input stretch feature are optional.

## Tasks

- [x] 1. Scaffold the extension and the repository
  - [x] 1.1 Create the TypeScript, Vite, and Manifest V3 project
    - Add `package.json`, `tsconfig.json`, and a Vite build with entries for the service worker (`src/background/index.ts`), the content script (`src/content.ts`), and the options page (`src/panel/`)
    - Write the manifest from design.md "Manifest permissions": name and toolbar title "Kindly Ghost", `options_ui` with `open_in_tab`, the `summon-ghost` command (Alt+Shift+H), `storage`, `scripting`, the `<all_urls>` content script at `document_start` in the top frame, the `connect-src` policy, no `web_accessible_resources`, and no microphone
    - Add the MIT `LICENSE`, a `.gitignore` with no `.kiro` rule, and commit `.kiro/` with the three spec documents
    - Unit-test the built manifest for these keys and for a product name with no Microsoft_Mark
    - _Requirements: 4.2, 12.8, 13.8, 15.3, 16.1, 16.2, 16.3_

  - [x] 1.2 Set up the test and lint tooling
    - Configure Vitest with `node` and `jsdom` environments and a setup file that calls `fc.configureGlobal({ numRuns: 100 })`
    - Add a Playwright fixture that loads the built extension in bundled Chromium with `launchPersistentContext`, and a smoke test that the service worker starts
    - Add the design's ESLint rules: `src/governor/` imports only `src/shared/`, neither folder uses `chrome` or the DOM, `src/watcher/` reads no `key`, `code`, `data`, or `value` outside the file that holds `isFilled`, and no code uses `chrome.storage.sync`
    - _Requirements: 1.6, 3.11, 6.1, 13.3, 16.16_

  - [x] 1.3 Write the steering documents
    - `.kiro/steering/plain-language.md`, always included: grade 7 or lower, short sentences, Calm_Style, likelihood words in scam claims, no Microsoft_Mark in Built_In_Text, and the rule that the Ghost acts only through the User
    - `.kiro/steering/accessibility.md`, included for `src/ui/**` and `src/panel/**`: the WCAG 2.2 A and AA checklist in design.md "Steering documents"
    - _Requirements: 16.4_

  - [x] 1.4 Add the shared types, constants, messages, and helpers
    - Write `src/shared/types.ts` with every Data Models type, and `src/shared/messages.ts` with the message types, none with a property for a form field value
    - Write `src/shared/constants.ts` with every Tunable value except the build-time snapshots (PUBLIC_SUFFIXES, CONFUSABLES, LOOKALIKE_ALLOW); keep other Built_In_Text in per-module `text.ts` files so later checks can scan it
    - Add `pageKeyOf()`, `redactNumbers()`, and the whole-word list matcher, with unit tests for trailing slashes, Luhn-valid and invalid numbers, and camelCase words
    - _Requirements: 2.6, 6.3, 6.11, 8.15_

  - [x] 1.5 Add the settings and storage layer
    - Add DEFAULT_SETTINGS, `readSettings()`, and `TabSettings` (no API key or contacts, plus `summonShortcut` from `chrome.commands.getAll()`) in `src/shared/settings.ts`
    - Add service worker helpers for the design's `chrome.storage.local` and `chrome.storage.session` keys, and a typed `chrome` fake for tests
    - On `runtime.onInstalled`, write DEFAULT_SETTINGS on install, fill only missing keys on update, and run migrations up to SCHEMA_VERSION; answer `page-start` with TabSettings
    - _Requirements: 3.2, 3.12, 7.2, 13.2, 13.3, 13.7_

- [ ] 2. Spike the design's open points
  - [ ] 2.1 Probe LanguageModel and speech synthesis in extension contexts
    - Build a throwaway probe extension in `spikes/model-voice/` that checks whether the service worker can call `LanguageModel.availability()`, `create()`, and `prompt()` directly or needs the offscreen document, and that reads `inputQuota` against OUTLINE_MAX_CHARS
    - Check whether `speechSynthesis.speak()` with a `localService` voice works in a content script before any user gesture on the Page, and whether `chrome.tts` with a voice whose `remote` is `false` does
    - Run the model probe in Google Chrome 138 or later, because Playwright's Chromium has no Gemini Nano; if no such browser is available, record that and keep the design's defaults (offscreen document, `speechSynthesis`)
    - Record each result and the chosen option in `spikes/model-voice/FINDINGS.md`
    - _Requirements: 7.8, 7.11, 12.1, 12.2_

  - [x] 2.2 Probe pointerdown on disabled buttons and the overlay under a modal dialog
    - With Playwright pages in `spikes/dom/`, check whether trusted `pointerdown` events fire on a disabled `<button>`, and choose the Rage_Click event source from the result
    - Check whether a `popover="manual"` overlay host stays operable while the Page shows a modal `<dialog>`, whether moving the host into the open dialog fixes it, and whether re-showing it on `fullscreenchange` keeps it in front
    - Record each result and the chosen option in `spikes/dom/FINDINGS.md`
    - _Requirements: 1.2, 2.8, 8.12, 8.19_

- [ ] 3. Build the Interruption_Governor
  - [x] 3.1 Implement `struggleConfidence()` and `decide()`
    - Write both as pure functions in `src/governor/`, with the nine ordered rules, `retryAt`, and the clock-change rule from design.md
    - Unit-test each deny reason and the rule order
    - _Requirements: 1.7, 1.8, 1.9, 1.10, 2.6, 3.1, 3.4, 3.5, 3.8, 3.9, 3.11, 3.13_

  - [x] 3.2 Implement the pure Governor_State transitions
    - In `src/governor/state.ts`, add the offer, Summon, and Dismissal updates, pruning that keeps times later than `now`, and a parser that returns `null` for an invalid stored `governor` record
    - The service worker host and the property-test harness both use these functions
    - _Requirements: 1.10, 2.6, 3.1, 3.7, 3.13_

  - [x] 3.3 Write property test for Property 1: Budget
    - **Property 1: Budget**
    - **Validates: Requirements 3.1, 3.7**
    - Write `tests/property/property-01.test.ts`, plus `tests/property/support/governor.ts` with the `DecideInput` and event-sequence generators (tabs, Page_Keys, signal bursts, offers, Summons, Scam_Warnings, setting changes, restarts, clock jumps) and the host harness that properties 2 to 4 and 10 to 12 reuse

  - [x] 3.4 Write property test for Property 2: Typing
    - **Property 2: Typing**
    - **Validates: Requirements 3.4**
    - Write `tests/property/property-02.test.ts`

  - [x] 3.5 Write property test for Property 3: Cooldown
    - **Property 3: Cooldown**
    - **Validates: Requirements 2.6**
    - Write `tests/property/property-03.test.ts`

  - [x] 3.6 Write property test for Property 4: Quiet mode
    - **Property 4: Quiet mode**
    - **Validates: Requirements 3.5**
    - Write `tests/property/property-04.test.ts`

  - [x] 3.7 Write property test for Property 10: Governor determinism
    - **Property 10: Governor determinism**
    - **Validates: Requirements 3.11**
    - Write `tests/property/property-10.test.ts`

  - [ ] 3.8 Write property test for Property 11: Offers follow live Struggle_Confidence
    - **Property 11: Offers follow live Struggle_Confidence**
    - **Validates: Requirements 1.7, 1.8, 1.9, 1.10**
    - Write `tests/property/property-11.test.ts`

  - [ ] 3.9 Write property test for Property 12: Bubble-shown denial and fail-closed reads
    - **Property 12: Bubble-shown denial and fail-closed reads**
    - **Validates: Requirements 3.8, 3.9, 3.13**
    - Write `tests/property/property-12.test.ts`

  - [ ] 3.10 Implement the Interruption_Governor host in the service worker
    - In `src/background/governor-host.ts`, run one decision at a time over the stored `governor` record and settings, passing `null` when a read fails or the stored Offer_Budget or Quiet_Mode is invalid
    - On allow, save the offer time, `resetAt`, and the tab's Speech_Bubble flag before replying; set `resetAt` on a Summon and `dismissedAt` on a Dismissal; return `retryAt` with time-bound denials
    - Unit-test two tabs asking at once for the last place in the Offer_Budget, and recovery after unreadable state
    - _Requirements: 1.9, 1.10, 2.6, 3.1, 3.7, 3.12, 3.13_

  - [ ] 3.11 Add per-tab session state and Visible_Page tracking
    - In `src/background/tabs.ts`, keep each tab's TabRecord in `chrome.storage.session`, derive `activeTyping` from any tab's typing flag, and answer Visible_Page from `tab.active` and the window state
    - Clear a tab's flags when it closes or loads a new document, and re-run `decide()` for each Visible_Page tab when an input changes
    - _Requirements: 3.4, 3.8, 3.9, 6.8_

  - [ ] 3.12 Add the Governor-properties Kiro hook
    - Add the `test:governor` npm script, which runs `property-01` to `property-04` and `property-10` to `property-12` in `tests/property/`
    - Add a hook in `.kiro/hooks/` that runs `npm run test:governor` when a file under `src/governor/` is saved
    - _Requirements: 16.5_

  - [ ] 3.13 Add the git pre-commit property-test hook
    - Install Husky from the `prepare` script and add a `pre-commit` hook that runs `vitest run tests/property`, so a new property file joins the run without a hook change
    - Stop the commit when `git check-ignore --no-index` reports any file under `.kiro/` as ignored
    - _Requirements: 16.2, 16.8, 16.16_

- [ ] 4. Build the Watcher
  - [ ] 4.1 Capture events, Meaningful_Input, and Active_Typing
    - In `src/watcher/events.ts`, add capture-phase `window` listeners that read only `type`, `isTrusted`, and `target`, take the time from `Date.now()`, and ignore untrusted events and events on the Ghost_UI host
    - Classify Meaningful_Input, and report `typing: true` and `typing: false` around TYPING_WINDOW_MS after the latest editable `keydown`
    - _Requirements: 1.6, 3.4, 6.7_

  - [ ] 4.2 Detect Form_Or_Dialog and Hesitation
    - In `src/watcher/hesitation.ts`, detect visible forms with editable fields, open dialogs, and cookie banners (COOKIE_WORDS), re-checking at most once per animation frame
    - Record one Hesitation after `hesitationMs` without Meaningful_Input while a Form_Or_Dialog is open on a Visible_Page, and unit-test 1 ms before and at the threshold
    - _Requirements: 1.1_

  - [ ] 4.3 Detect Rage_Click
    - In `src/watcher/rage-click.ts`, chain presses on the same control with the event source chosen in task 2.2, and record one signal per chain once RAGE_CLICKS presses fall within RAGE_WINDOW_MS
    - Unit-test a chain of five presses that records one signal
    - _Requirements: 1.2_

  - [ ] 4.4 Detect Repeated_Error
    - Add `isFilled()` in `src/watcher/fields.ts`, the only code that reads `value`, `checked`, `selectedIndex`, or `files`, returning only a boolean
    - In `src/watcher/repeated-error.ts`, collect Form_Errors ERROR_SETTLE_MS after each submit and after the next load, fingerprint each from its redacted text or field label, and record one signal per repeat through a fingerprint store interface
    - _Requirements: 1.3, 6.1_

  - [ ] 4.5 Detect Abandoned_Form
    - In `src/watcher/abandoned-form.ts`, start a form on its first trusted `input` or `change`, reset it on `submit`, count idle time only while the Page is a Visible_Page, and record at most one signal per form until its next Meaningful_Input
    - Unit-test idle time that stops while the Page is hidden
    - _Requirements: 1.4_

  - [ ] 4.6 Send Struggle_Signals and Watcher state to the Interruption_Governor host
    - In `src/watcher/index.ts`, give each signal its type, Page_Key, time, and SIGNAL_WEIGHTS weight, and record nothing while a Speech_Bubble is shown, including from timers that fall due then
    - Wire the Watcher into `src/content.ts` with `watch-event` messages, ask again at `retryAt`, and after a lost reply send the current typing, visibility, and Speech_Bubble state
    - In the service worker, keep `signals` per Page_Key in `chrome.storage.session`, pruned at SIGNAL_LIFETIME_MS, and each tab's hashed error fingerprints in its TabRecord
    - _Requirements: 1.3, 1.5, 1.9, 1.11, 3.4, 3.8, 6.7, 6.8_

  - [ ] 4.7 Set up the MCP replay of recorded "stuck" sessions
    - Add `.kiro/settings/mcp.json` for a browser MCP server, and `npm run dev:browser`, which starts Chromium with the dev build and a remote-debugging port
    - Add fixture pages in `tests/fixtures/` modelled on a government form, a shop checkout, and a cookie wall followed by a login, and session files in `tests/sessions/` with timed steps, key presses stored as counts, and the expected signals
    - Add `tests/e2e/sessions.spec.ts`, which replays each session at the minimum Hesitation_Time and Abandon_Time and compares the `signals` in `chrome.storage.session` with the file
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.6, 16.9_

- [ ] 5. Checkpoint - Governor and Watcher working, properties 1 to 4 passing (Nov 15 milestone)
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Build the Page_Outline with redaction
  - [ ] 6.1 Implement `classifyField()`
    - In `src/watcher/classify.ts`, mark a field `'sensitive'` from its type, SENSITIVE_AUTOCOMPLETE, or SENSITIVE_PATTERNS, and `'payment'` from PAYMENT_PATTERNS, matching the name, id, or label; sensitive wins, and a field keeps its kind for the Page's life
    - Unit-test fields found by only one attribute, and a show-password button that changes `type` to `text`
    - _Requirements: 6.1, 6.9_

  - [ ] 6.2 Implement `buildOutline()`
    - In `src/watcher/outline.ts`, walk the DOM once in page order, skipping hidden elements, the Ghost_UI host, `script`, `style`, `template`, and the text inside `textarea`, `select`, and `contenteditable` elements
    - Describe each field by selector, label, type, required state, `isFilled()`, kind, and error state; give every field, button, link, and dialog a selector that matches only that element; keep only link host names; run `redactNumbers()` on every string; cap the outline at OUTLINE_MAX_CHARS by cutting body text first
    - _Requirements: 2.2, 4.1, 6.2, 6.3, 6.11_

  - [ ] 6.3 Write property test for Property 5: Redaction
    - **Property 5: Redaction**
    - **Validates: Requirements 6.1, 6.2, 6.4, 6.11, 8.7**
    - Write `tests/property/property-05.test.ts` for `buildOutline()` and `redactNumbers()`; tasks 7.7, 7.8, and 15.5 add their model request builders to this file

- [ ] 7. Build the Helper
  - [ ] 7.1 Implement `checkPlainLanguage()`
    - In `src/shared/plain-language.ts`, split sentences (handling abbreviations such as "Mr." and quoted labels), count syllables, and pass text at Flesch-Kincaid grade PLAIN_GRADE_MAX or lower, scoring each quoted label, or a given domain, as one one-syllable word
    - Unit-test the grade boundary and the sentence counts
    - _Requirements: 4.3, 5.4_

  - [ ] 7.2 Define the provider interface, answer schemas, prompts, and answer checks
    - In `src/helper/`, add `ModelProvider`, the JSON schemas for SummaryAnswer and StepsAnswer, and the fixed instructions, with the outline passed as delimited JSON data
    - Check each answer against its schema, one Plain_Language sentence per field, and no Microsoft_Mark unless the outline's text holds it
    - _Requirements: 4.3, 4.4, 4.5, 4.9, 5.4, 6.4, 6.8, 15.6_

  - [ ] 7.3 Implement the Local_Fallback provider
    - In `src/helper/local-fallback.ts`, choose the main form, build `purpose`, `wants`, and `extra` from the word lists and field kinds, and build steps in the fixed order (dialog, error fields, empty required fields, submit button) with at most MAX_STEPS steps
    - Keep the templates in `src/helper/text.ts`, and unit-test each template with long labels
    - _Requirements: 4.3, 4.4, 4.5, 4.9, 5.4, 5.11, 7.11, 7.12_

  - [ ] 7.4 Write property test for Property 13: Local_Fallback output limits
    - **Property 13: Local_Fallback output limits**
    - **Validates: Requirements 4.3, 4.4, 4.5, 4.9, 5.4, 5.11**
    - Write `tests/property/property-13.test.ts`

  - [ ] 7.5 Implement selector validation and the step cursor
    - In `src/helper/grounding.ts`, keep only answer steps whose selector is an outline selector, take `fieldKind` from the outline, and treat an answer with no valid step as an error
    - In `src/ui/step-cursor.ts`, keep in plan order only steps whose selector matches exactly one element (an invalid selector counts as no match), and re-check each step just before it is highlighted, skipping one that fails
    - _Requirements: 5.11, 5.12_

  - [ ] 7.6 Write property test for Property 6: Grounded steps
    - **Property 6: Grounded steps**
    - **Validates: Requirements 5.11, 5.12**
    - Write `tests/property/property-06.test.ts`

  - [ ] 7.7 Implement the on-device provider and the On_Device_Status checks
    - Map `LanguageModel.availability()` and the Chrome version to On_Device_Status, and store it as `onDeviceStatus` in `chrome.storage.session` after each check on startup, on install, on the first start after being turned on, and when a download starts or ends
    - Run prompts where task 2.1 showed they work (the service worker, or an offscreen document with the `offscreen` permission and `model-run` messages), cloning a base session per request with the schema as `responseConstraint` and destroying the clone afterwards
    - Add this request builder to `tests/property/property-05.test.ts`
    - _Requirements: 6.4, 7.8, 7.11_

  - [ ] 7.8 Implement the Gemini cloud provider
    - In `src/helper/cloud.ts`, post to `generateContent` with CLOUD_MODEL_ID, the response schema, and the key in the `x-goog-api-key` header, aborting after CLOUD_TIMEOUT_MS; log only the module, the error name or status, and the request id
    - Add a test-build flag that points the provider at a local stub, and a check that the release build holds no stub address
    - Add this request builder to `tests/property/property-05.test.ts`
    - _Requirements: 6.3, 6.4, 7.5, 7.7, 7.14_

  - [ ] 7.9 Implement the provider chain and the Helper router
    - In `src/helper/router.ts`, add `providerChain()` for both Model_Location choices, and a router that moves to the next provider after an error, an abort, or an answer that fails its checks
    - Abort every call at the User's action time plus HELP_TIMEOUT_MS minus FALLBACK_RESERVE_MS, so the Local_Fallback still has time to answer
    - _Requirements: 7.2, 7.3, 7.5, 7.11, 7.14, 7.15_

  - [ ] 7.10 Write property test for Property 18: On_Device_Status mapping and model routing
    - **Property 18: On_Device_Status mapping and model routing**
    - **Validates: Requirements 7.2, 7.3, 7.5, 7.9, 7.11, 7.14, 7.15, 8.20**
    - Write `tests/property/property-18.test.ts` for the status mapping, `providerChain()`, and the router; task 15.5 adds the Scam_Detector coordinator's model choice

  - [ ] 7.11 Wire help requests, Share_Consent, and Safety_Notes
    - Build the Page_Outline at the User's action and send a `help-request` with a request id and reason; in the service worker, record Share_Consent for the tab and Page_Key on accept, Summon, and continue-helping, and clear it on a new Page_Key or a tab close
    - In the content script, keep the HELP_TIMEOUT_MS limit, drop late results by request id, and resend once after a lost reply
    - Add SAFETY_NOTES to the summary for the first Sensitive_Field or Payment_Field and to each step that has a `fieldKind`
    - _Requirements: 2.2, 4.1, 4.6, 4.8, 5.13, 6.5, 6.6, 6.10, 7.15_

- [ ] 8. Build the Ghost_UI
  - [ ] 8.1 Create the Ghost_Sprite_Source and the sprite generator
    - Draw the original ghost-paperclip character in `tools/sprites/ghost-source.svg`, with Spooky_Styling only on the character and no flashing or shaking state
    - Add `npm run sprites`, which generates every Ghost animation state, including still frames for reduced motion, as inline SVG modules bundled into the content script, and a unit test that the committed states equal a fresh run
    - _Requirements: 2.9, 14.7, 14.9, 15.1, 15.2_

  - [ ] 8.2 Add the sprite-regeneration Kiro hook
    - Add a hook in `.kiro/hooks/` that runs `npm run sprites` when `tools/sprites/ghost-source.svg` is saved
    - _Requirements: 16.7_

  - [ ] 8.3 Build the overlay host and its styles
    - In `src/ui/overlay.ts`, append a `popover="manual"` host with a closed shadow root to `document.documentElement`, show it with `showPopover()`, re-attach it if the Page removes it, and when a modal dialog opens or closes or full screen starts or ends, move it into the newest one or back and show it again, as `spikes/dom/FINDINGS.md` describes
    - Use constructed stylesheets with `all: initial`, a `px` font size of BASE_FONT_PX × Text_Size / 100 with `em` inside, BUBBLE_FONT on an opaque background with colors of at least 4.5:1, `overflow-wrap: anywhere`, `pointer-events: none` except on the Ghost and the bubble, and no motion while reduced motion is on
    - _Requirements: 2.8, 8.19, 14.5, 14.6, 14.7, 14.9, 14.10_

  - [ ] 8.4 Render the Speech_Bubble states
    - In `src/ui/bubble.ts`, render each content `BubbleState` with `textContent` only, with the close button, the Next_Step_Button, and the stop button where design.md lists them, and the online-helper label while Model_Location is Cloud_Model
    - Report every open and close of the Speech_Bubble in a `watch-event`, and keep the UI labels in `src/ui/text.ts`
    - _Requirements: 1.11, 2.1, 3.9, 4.6, 7.6, 14.3_

  - [ ] 8.5 Show, accept, and dismiss Unsolicited_Offers
    - Show the offer on an allow decision without moving keyboard focus; accepting switches to the waiting message and sends the `help-request`; the dismiss button and Esc close the offer within 1 second and report a Dismissal
    - Add the capture-phase Esc listener at `document_start`, which never calls `preventDefault()` or `stopPropagation()`, and close the offer on a move to a different Page_Key, including Navigation API URL changes
    - _Requirements: 2.1, 2.3, 2.4, 2.5, 2.9, 2.10, 3.10_

  - [ ] 8.6 Add the Summon paths and the Restricted_Page message
    - In the service worker, turn the toolbar button and the `summon-ghost` command into a `summon` message that names its source, set `resetAt` only when the content script handles the press as a Summon (not for a 14.8 focus-only press), and inject the content script into open tabs on install or turn-on, and into a tab where a Summon found none
    - In the content script, start the page explanation even in Quiet_Mode; the shortcut moves focus into the bubble, a shortcut press while an offer is shown only focuses the offer, and a toolbar Summon replaces a shown offer
    - When a Summon cannot reach a content script because injection is refused or the resent `summon` message still fails, after a toolbar click and a shortcut press alike, call `chrome.action.setPopup({ tabId, popup: 'restricted.html' })` and then `chrome.action.openPopup()`; whether it resolves or throws, clear that tab's popup with `setPopup({ tabId, popup: '' })` so a later click on a normal Page still Summons; if it throws, open `chrome.windows.create({ type: 'popup', url: 'restricted.html' })` instead; never load the message in the restricted tab
    - Add `src/popup/restricted.html` as a Vite entry with the 4.11 message in Plain_Language and an OK button that closes it, using the Ghost_UI text styles and colors at the saved Text_Size, with its text in `src/popup/text.ts` so the task 8.13 checks scan it for Microsoft_Marks; the task 11.1 axe scan covers it
    - Add an example test that a refused injection opens the popup and then clears the tab's popup, that a throwing `openPopup()` opens a window instead and still clears the tab's popup, and that no code calls `chrome.tabs.update` on the restricted tab
    - _Requirements: 3.6, 4.1, 4.2, 4.11, 5.16, 14.8, 14.11_

  - [ ] 8.7 Show the page explanation
    - Show the waiting message within 1 second of the User's action, then the Page_Summary with its Safety_Note and the Next_Step_Button, or the could-not-read notice with a try-again button after a failure or HELP_TIMEOUT_MS
    - The close button and Esc close the bubble and drop any later result for that action; try-again sends a new request id with a fresh Page_Outline
    - _Requirements: 4.1, 4.6, 4.7, 4.8, 4.10, 6.5_

  - [ ] 8.8 Build Show_Me_Mode
    - From the Next_Step_Button outside Show_Me_Mode, show the waiting message, request the steps, and start at the first step from the step cursor, or show the 5.13 message
    - Detect Step_Completion (a trusted `change` or `focusout` after `isFilled()` turns true, or a trusted `click` on a control), move to the next step within 1 second on completion or on the Next_Step_Button, count a Target_Element that vanishes as a skip, and end with the 5.8 message, the stop button, or Esc
    - Show each instruction with its Safety_Note, and first scroll a Target_Element that is not fully in view to the center
    - _Requirements: 5.1, 5.3, 5.6, 5.7, 5.8, 5.9, 5.10, 5.12, 5.13, 5.19, 6.6_

  - [ ] 8.9 Build the Spotlight and the placement rules
    - Draw the Spotlight as a fixed box with `pointer-events: none` and a wide `box-shadow`, recompute it in one animation frame after scrolls, resizes, and `ResizeObserver` changes, and remove it within 1 second when Show_Me_Mode ends
    - Place the Ghost and the bubble at the first position that covers no part of the Target_Element, and cap the bubble so that the Ghost and the bubble cover at most MAX_COVER_FRACTION of the viewport, scrolling inside
    - _Requirements: 2.8, 5.2, 5.5, 5.17, 5.18, 8.12, 14.6_

  - [ ] 8.10 Ask to continue helping on a new Page
    - Keep the `guiding` flag in the tab's TabRecord while Show_Me_Mode or the 5.8 message is shown, end Show_Me_Mode on a new Page_Key, and open `continue-helping` on the new Page with one button that starts the page explanation
    - _Requirements: 5.14, 7.15_

  - [ ] 8.11 Add focus handling and screen-reader announcements
    - Save the `focusin` event's `relatedTarget` when focus enters the overlay, and return focus there when a bubble that holds focus closes
    - Add the `role="status"` region from the start, write each new message into it, and end each offer announcement with "Press <shortcut> to reach it." using `summonShortcut`
    - _Requirements: 3.10, 14.2, 14.3, 14.4, 14.12, 14.13_

  - [ ] 8.12 Build the Voice_Output Speaker
    - In `src/ui/speaker.ts`, speak only with Local_Voices (`speechSynthesis` voices whose `localService` is `true`, or `chrome.tts` voices whose `remote` is `false`), English first, re-read the list on `voiceschanged`, and use `speechSynthesis` or `chrome.tts` (with the `tts` permission) as task 2.1 chose
    - Cancel before each new text, read the shown text from the `BubbleState` without labels, show the stop-speaking button while speaking, stop on close, on `pagehide`, on a hidden Page, or when the setting turns off, and read deferred text once the Page is a Visible_Page
    - _Requirements: 12.1, 12.2, 12.4, 12.5, 12.6, 12.7, 12.11, 12.12_

  - [ ] 8.13 Add the Built_In_Text checks
    - Add `tests/unit/built-in-text.test.ts`, which scans the manifest, `src/shared/constants.ts`, and every `text.ts` for exclamation marks, all-capital words other than Brand_List names and OK, ID, and PIN, and every Microsoft_Mark, and checks the fixed sentences with `checkPlainLanguage()`
    - _Requirements: 2.9, 4.3, 8.11, 15.3, 15.5_

  - [ ] 8.14 Write property test for Property 7: No actions
    - **Property 7: No actions**
    - **Validates: Requirements 5.15, 5.16**
    - Write `tests/property/property-07.test.ts` over the Watcher and the Ghost_UI; task 17.4 adds the Message_Preview choices

  - [ ] 8.15 Write the end-to-end test of the help flow on one site
    - In `tests/e2e/help-flow.spec.ts`, on the government form fixture, hesitate until the offer shows, accept it, check the Page_Summary, and follow Show_Me_Mode through every step to the 5.8 message, with the Local_Fallback answering in Chromium
    - _Requirements: 1.1, 1.9, 2.1, 2.5, 4.6, 5.1, 5.6, 5.8_

- [ ] 9. Checkpoint - Helper and Ghost_UI working end to end on one site (Nov 22 milestone)
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Build the Caregiver_Panel
  - [ ] 10.1 Implement `validateSetting()`
    - In `src/shared/settings.ts`, trim text input and accept exactly the values in Requirement 13 criterion 6, returning a message that names the setting and its allowed range or format
    - _Requirements: 3.3, 13.5, 13.6_

  - [ ] 10.2 Write property test for Property 17: Settings validation keeps the old value
    - **Property 17: Settings validation keeps the old value**
    - **Validates: Requirements 3.3, 7.2, 13.5, 13.6, 13.7**
    - Write `tests/property/property-17.test.ts`

  - [ ] 10.3 Build the panel page and its setting controls
    - In `src/panel/`, build the "Kindly Ghost settings" page with each setting's current value and a native labelled control in the design's sections, a text-size sample, and an API key field that shows only whether a key is saved
    - Save each accepted change with one `chrome.storage.local.set`, show a rejected value's message next to its control with `aria-describedby` and `aria-invalid="true"`, and show the voice-unavailable message when the task 8.12 voice filter finds no Local_Voice
    - _Requirements: 7.7, 12.3, 13.1, 13.5, 14.2, 14.3_

  - [ ] 10.4 Apply changed settings in every tab
    - In the service worker's `chrome.storage.onChanged` listener, push `settings-changed` without the API key or contacts to every tab, ignoring tabs without the content script, and re-run `decide()` for each Visible_Page tab
    - In the content script, apply the change within 2 seconds: Quiet_Mode turning on closes a shown Unsolicited_Offer, Voice_Output turning off stops speech, new times restart the Watcher's timers, and Text_Size and the online-helper label update
    - _Requirements: 3.14, 13.4_

  - [ ] 10.5 Build the AI location section and the model download
    - Show two radio buttons with the 7.1 labels, and an On_Device_Status line refreshed within 2 seconds when the panel opens and after each download event
    - Show the download button only for "needs a download", calling `LanguageModel.create()` with a `downloadprogress` monitor from its click handler; show the did-not-finish message when `create()` rejects or the status drops back from "downloading", and the 7.13 text for "cannot run"
    - _Requirements: 7.1, 7.8, 7.9, 7.10, 7.13, 7.17_

  - [ ] 10.6 Add the Cloud_Model confirmation dialog
    - Choosing Cloud_Model opens a modal `<dialog>` with CLOUD_CONSENT_TEXT; Confirm saves Cloud_Model only with a valid saved or entered key, and otherwise keeps On_Device_Model and asks for the key; Cancel and Esc keep On_Device_Model
    - _Requirements: 7.4, 7.16_

- [ ] 11. Check the accessibility of the Ghost_UI and the Caregiver_Panel
  - [ ] 11.1 Build the axe scan
    - Add a test build that opens the Ghost_UI's shadow root, and a check that the release build's host has a `null` `shadowRoot`
    - In `tests/e2e/axe.spec.ts`, scan every `BubbleState`, the Spotlight, every Caregiver_Panel section, and the `restricted.html` popup page with `@axe-core/playwright` and the WCAG 2.2 A and AA tags, at Text_Size 100% and 200%, with reduced motion on, and on a host Page fixture with hostile styles; fix every violation found
    - Add the `test:axe` npm script
    - _Requirements: 14.1, 14.5, 14.6, 14.7, 14.10, 16.12_

  - [ ] 11.2 Add the Ghost_UI axe-scan Kiro hook
    - Add a hook in `.kiro/hooks/` that runs `npm run test:axe` when a file under `src/ui/` is saved, created, or deleted
    - _Requirements: 16.6_

  - [ ] 11.3 Write the keyboard-only end-to-end test
    - In `tests/e2e/keyboard.spec.ts`, go through the offer, the Page_Summary, Show_Me_Mode, and the Caregiver_Panel using only Tab, Shift+Tab, Enter, Space, Esc, and the Summon shortcut, checking the focus order, the absence of focus traps, focus return on close, and the live-region text
    - _Requirements: 14.2, 14.4, 14.8, 14.11, 14.12, 14.13, 16.12_

- [ ] 12. Test the three real-world flows end to end
  - [ ] 12.1 Write the government form flow test
    - In `tests/e2e/flows/government-form.spec.ts`, play a User who gets stuck, accepts the Unsolicited_Offer, fixes a repeated Form_Error, and follows Show_Me_Mode, stopping before any real submission
    - _Requirements: 1.1, 1.3, 2.5, 4.5, 5.6, 16.10_

  - [ ] 12.2 Write the online shop checkout flow test
    - In `tests/e2e/flows/checkout.spec.ts`, follow the checkout to the payment step, check the Safety_Notes for card fields and Payment_Fields, and stop before paying; if hosted card boxes in iframes hide fields, add frame Watchers that report field descriptions only
    - _Requirements: 4.5, 6.5, 6.6, 16.10_

  - [ ] 12.3 Write the cookie wall and login flow test
    - In `tests/e2e/flows/cookie-login.spec.ts`, check that the first step targets the cookie banner's decline button and that the password field gets a Safety_Note, then stop before signing in
    - Add a `LIVE=1` option to the three flow tests that runs them once against the live sites
    - _Requirements: 4.5, 5.1, 6.6, 16.10_

  - [ ] 12.4 Write the time-limit and Cloud_Model fallback tests
    - In `tests/e2e/timing.spec.ts`, measure the time limits that properties skip, such as 1.9, 2.3, 4.7, 5.6, 5.7, 5.18, and 13.4, and run the Cloud_Model stub answering, failing, and staying silent past CLOUD_TIMEOUT_MS
    - _Requirements: 1.9, 2.3, 4.7, 5.6, 5.7, 5.18, 7.14, 13.4_

- [ ] 13. Checkpoint - settings, accessibility pass, and the three demo flows (Nov 29 milestone)
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 14. Build the lookalike-site check
  - [ ] 14.1 Generate the PUBLIC_SUFFIXES and CONFUSABLES snapshots
    - Add a script in `tools/` that writes trimmed snapshots of the Public Suffix List (the ICANN section plus free-hosting entries such as github.io) and of the Unicode confusables for Latin letters and digits into `src/scam/data/`, and copies their MPL 2.0 and Unicode License notices into the package
    - _Requirements: 8.1, 8.5_

  - [ ] 14.2 Add the Brand_List
    - Write `src/scam/brands.ts` with the design's brands and real registrable domains, and unit-test that each domain is registrable, lowercase, and listed once
    - _Requirements: 8.1, 8.2, 8.5, 8.11_

  - [ ] 14.3 Implement `skeleton()` and `lookalikeBrand()`
    - In `src/scam/lookalike.ts`, check Real_Brand_Domains and LOOKALIKE_ALLOW first, skip IP addresses and single-label hosts, then apply the three match rules to skeletons in Brand_List order, using only the host name and no network request
    - _Requirements: 8.1, 8.2, 8.5_

  - [ ] 14.4 Write property test for Property 8: No false alarm on real brands
    - **Property 8: No false alarm on real brands**
    - **Validates: Requirements 8.1, 8.2**
    - Write `tests/property/property-08.test.ts`

  - [ ] 14.5 Generate LOOKALIKE_ALLOW from a top-sites list
    - Add a script in `tools/` that runs `lookalikeBrand()` over a top-sites list, writes the reviewed real sites that it flags to `src/scam/data/lookalike-allow.ts`, and reports Brand_List gaps such as missing country sites
    - _Requirements: 8.2_

- [ ] 15. Show Scam_Warnings and detect tech-support scams
  - [ ] 15.1 Show Scam_Warning cards in the Ghost_UI
    - Add the warning region above the content region, with one card per Scam_Warning, newest first, each with a dismiss button; show cards without moving focus, in Calm_Style, and in front of full-screen content, and keep them until they are closed or the tab moves to a new Page_Key
    - Run the lookalike-site check at `document_start` and show its warning as soon as the host can attach, at the latest at `DOMContentLoaded`; announce cards in a `role="alert"` region with the shortcut, and let a shortcut press focus the newest card
    - Read each new card's text aloud with the task 8.12 Speaker; a bubble that holds only warning cards still shows the stop-speaking button while speaking and the online-helper label while Model_Location is Cloud_Model
    - Add the warning card to the axe scan and the keyboard-only test
    - _Requirements: 7.6, 8.1, 8.11, 8.12, 8.13, 8.14, 8.16, 8.18, 8.19, 12.1, 12.4, 14.4, 14.8_

  - [ ] 15.2 Write property test for Property 14: Scam_Warning wording
    - **Property 14: Scam_Warning wording**
    - **Validates: Requirements 4.12, 8.9, 8.10, 8.11**
    - Write `tests/property/property-14.test.ts` over WARNING_TEXT, ADVICE_SENTENCE, and every Stretch_Warning module that the task 15.4 registry bundles

  - [ ] 15.3 Add the Scam_Warning hold-back
    - On a close, send a `warning-event`; in the service worker, save `closedWarnings` in `chrome.storage.local`, relay the close to the other tabs, prune old entries, and return the types closed within WARNING_HOLDBACK_MS in each `page-start` reply
    - Add `canShow()` with the Interruption_Governor's clock rule, and unit-test 1 ms before and at WARNING_HOLDBACK_MS
    - _Requirements: 8.15_

  - [ ] 15.4 Detect Tech_Support_Scam_Patterns
    - Add the `ScamRule` registry, which re-runs each rule on its events and bundles only the `src/scam/stretch/` modules that a build-time flag names, none by default, so a new module needs no edit to a shared list
    - Collect the facts at most once per SCAM_RECHECK_MS (TECH_SUPPORT_PHRASES, PHONE_PATTERN in the same dialog or in view, full screen on an element that is not a `video`, a countdown, and a `beforeunload` trap reported by a MAIN-world content script as a `CustomEvent` with no data), and show the tech-support warning at SCAM_CLEAR_SCORE within 2 seconds
    - Unit-test the score band edges at 2, 3, 5, and 6 points, and warnings shown while Quiet_Mode is on
    - _Requirements: 3.7, 8.3, 8.4, 8.6, 8.16_

  - [ ] 15.5 Decide Ambiguous_Cases with the `scam-check` coordinator
    - Send at most one `scam-check` per warning type per Page load, with the Page_Outline; in the service worker, add the verdict schema and ask the Cloud_Model only for Cloud_Model with Share_Consent, otherwise the On_Device_Model when it is "ready", and otherwise answer "no answer" at once
    - In the content script, wait AMBIGUOUS_TIMEOUT_MS, show the warning on confirm and none on reject, decide with AMBIGUOUS_FALLBACK_SCORE when there is no answer, and ignore late verdicts
    - Add the verdict request builder to `property-05.test.ts` and the coordinator's model choice to `property-18.test.ts`
    - _Requirements: 6.4, 7.5, 8.6, 8.7, 8.8, 8.17, 8.20_

  - [ ] 15.6 Apply shown Scam_Warnings to the Helper
    - Send `shownWarning` in each `help-request` after a lookalike-site or tech-support warning on the Page, and replace `wants` with ADVICE_SENTENCE, without `extra`
    - Show ADVICE_SENTENCE in place of Show_Me_Mode on the Next_Step_Button, and end Show_Me_Mode when such a warning appears
    - _Requirements: 4.12, 5.20, 5.21_

- [ ] 16. Build the Warning_History
  - [ ] 16.1 Record Warning_History entries
    - When a Scam_Warning shows, send a `warning-event` with a random `id`, the time, `location.hostname`, the type, and the shown text; in the service worker, add it with `appendEntry()` through one promise queue, ignoring ids already in the list and dropping the oldest entries past WARNING_HISTORY_MAX
    - _Requirements: 10.1, 10.2, 10.4, 10.5_

  - [ ] 16.2 Write property test for Property 16: Warning_History stores only the host name
    - **Property 16: Warning_History stores only the host name**
    - **Validates: Requirements 10.1, 10.4, 10.5**
    - Write `tests/property/property-16.test.ts`

  - [ ] 16.3 Show the Warning_History in the Caregiver_Panel
    - List the entries newest first, each with `Intl.DateTimeFormat` to the minute, the domain as plain text, WARNING_TYPE_LABELS, and the text, or show the empty message; add the view to the axe scan
    - _Requirements: 10.3, 10.6, 10.7_

- [ ] 17. Build "Ask someone I trust"
  - [ ] 17.1 Build the Caregiver_Message
    - In `src/ui/caregiver-message.ts`, build the `MessageInput` from a fresh Page_Outline's domain, `kindWord()` for each editable field (the `classifyField()` groups, never a value), and the card's Scam_Warning if there is one
    - Write `caregiverMessage()` with the three sentences from design.md, CONCERN_SENTENCE as a likelihood, and "Is it OK to go on?" at the end
    - _Requirements: 9.8, 9.9, 9.10, 9.11, 9.14_

  - [ ] 17.2 Write property test for Property 15: Caregiver_Message limits and domain only
    - **Property 15: Caregiver_Message limits and domain only**
    - **Validates: Requirements 9.8, 9.9, 9.10, 9.11, 9.14**
    - Write `tests/property/property-15.test.ts`

  - [ ] 17.3 Build the send links and Copy
    - Add `mailtoUrl()` with EMAIL_SUBJECT and `%20`-encoded text (RFC 6068), and `smsUrl()` with the phone number's digits and leading "+" (RFC 5724), used as real `<a href>` links
    - Copy with `navigator.clipboard.writeText()`, fall back to `execCommand('copy')` on a hidden `textarea` in the shadow root, and report whether either worked
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.12, 9.15_

  - [ ] 17.4 Build the Message_Preview and the Ask_Someone_Button
    - Show the Ask_Someone_Button on each warning card and in Summon bubbles; on activation, get the contacts with a `contacts` message and show the whole message, Copy, and one link per saved contact detail, labelled with the Caregiver's name
    - Show the missing-contact message, the copy confirmation or the copy-failed message, and after a send choice keep the preview open with the press-Send note
    - Add the Message_Preview choices to `property-07.test.ts`, and the preview to the axe scan and the keyboard-only test
    - _Requirements: 9.1, 9.2, 9.5, 9.6, 9.7, 9.13, 9.15_

  - [ ] 17.5 Write property test for Property 9: Caregiver summaries are redacted
    - **Property 9: Caregiver summaries are redacted**
    - **Validates: Requirements 9.3, 9.4, 9.5, 9.8**
    - Write `tests/property/property-09.test.ts`

- [ ] 18. Test the scam safety nets on hosted scam pages
  - [ ] 18.1 Build the hosted scam pages and the local test server
    - Add a fake tech-support page (virus alert, phone number, countdown, full screen, and a `beforeunload` trap) and a phishing login page in `tests/scam-pages/`, served by a local server and never published
    - Map lookalike hosts such as `paypa1.com`, and one real brand host, to that server with `--host-resolver-rules`
    - _Requirements: 16.11_

  - [ ] 18.2 Write the scam safety net end-to-end tests
    - In `tests/e2e/scam.spec.ts`, check the lookalike-site warning within 1 second of `DOMContentLoaded`, the tech-support warning within 2 seconds, zero warnings on the real brand host, one Warning_History entry per warning, and the Ask_Someone_Button preview
    - _Requirements: 8.1, 8.2, 8.3, 9.1, 9.2, 10.1, 16.11_

- [ ] 19. Add the optional stretch features
  - [ ]* 19.1 Add the insecure-page Stretch_Warning
    - In `src/scam/stretch/insecure-page.ts`, export a `ScamRule`, with its WARNING_TEXT and WARNING_TYPE_LABELS entries, that fires for an editable Sensitive_Field on an `http:` Page
    - _Requirements: 11.1, 11.9, 11.10_

  - [ ]* 19.2 Add the scam-payment Stretch_Warning
    - In `src/scam/stretch/scam-payment.ts`, detect requests to pay with gift cards, cryptocurrency, or a transfer to an individual, and name the payment method in the warning
    - _Requirements: 11.2, 11.9, 11.10_

  - [ ]* 19.3 Add the unexpected-download Stretch_Warning
    - Add `downloads` under `optional_permissions`, a Caregiver_Panel button that requests it, and a service worker relay that only reads `chrome.downloads` events
    - In `src/scam/stretch/unexpected-download.ts`, define the Unexpected_Download rules and ask whether the User meant to download the file
    - _Requirements: 11.6, 11.9, 11.10, 11.11_

  - [ ]* 19.4 Add the remote-access Stretch_Warning
    - In `src/scam/stretch/remote-access.ts`, define the Remote_Access_Software list (at least AnyDesk and TeamViewer), detect install requests and installer downloads through the relay from task 19.3, and include "Only do this if you called them first."
    - _Requirements: 11.3, 11.9, 11.10, 11.11_

  - [ ]* 19.5 Add the one-time-code Stretch_Warning
    - In `src/scam/stretch/one-time-code.ts`, define when a Login_Flow ends, and show "Your bank will never ask you for this code." when a Page outside a Login_Flow asks for a one-time code, a PIN, or password-reset details
    - _Requirements: 11.4, 11.9, 11.10_

  - [ ]* 19.6 Add the pressure-language Stretch_Warning
    - In `src/scam/stretch/pressure-language.ts`, define the Pressure_Language phrases (at least "act now", "account suspended", and "you've won", in any letter case), skip text that only reports such a phrase, and show the fixed 11.5 text
    - _Requirements: 11.5, 11.9, 11.10_

  - [ ]* 19.7 Add the email-link Stretch_Warning
    - In `src/scam/stretch/email-link.ts`, define how a link from an email or a text message is recognized, and suggest a bookmark when such a link opens a Login_Page
    - _Requirements: 11.7, 11.9, 11.10_

  - [ ]* 19.8 Add the checkout-check Stretch_Warning
    - In `src/scam/stretch/checkout-check.ts`, warn on a total above LARGE_PAYMENT_LIMIT or a subscription control that is on without the User turning it on, stating the total and the repeating amount and period, or that the Page does not show them
    - _Requirements: 11.8, 11.9, 11.10_

  - [ ]* 19.9 Add the Voice_Input stretch feature
    - Add a Voice_Input setting that asks for microphone access only after the User turns it on, recognize speech only on the User's computer, and close a shown Unsolicited_Offer as a Dismissal when the User says "no"
    - _Requirements: 2.7, 12.9, 12.10_

- [ ] 20. Prepare the delivery materials
  - [ ] 20.1 Draft the README
    - Write `README.md` with what Kindly Ghost does, how to build and load it, the settings, the privacy defaults, and the test commands, using "Kindly Ghost" as the only product and project name and no Microsoft_Mark
    - _Requirements: 15.4, 15.7, 16.13_

  - [ ] 20.2 Draft the Kiro write-up
    - Write `docs/kiro-writeup.md` on how specs, steering, hooks, property-based tests, MCP, and Kiro Crew (if used) built the extension, using "Kindly Ghost" as the only product and project name and no Microsoft_Mark
    - Add `tests/unit/project-story.test.ts`, which checks that `README.md` and the write-up name the product and the project only as "Kindly Ghost" and contain no Microsoft_Mark
    - _Requirements: 15.4, 15.7, 16.13_

  - [ ] 20.3 Run the pre-release code checks
    - Check Google's current Gemini API terms and CLOUD_MODEL_ID; if the unpaid tier still lets Google use requests to improve its products, make CLOUD_CONSENT_TEXT recommend a key from a paid project, and update CLOUD_MODEL_ID if Google no longer offers it
    - Build the release package and check that it holds no stub address, a closed shadow root, no microphone permission, and the Public Suffix List and Unicode license notices
    - _Requirements: 7.4, 7.5, 12.8, 15.3_

- [ ] 21. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional: only the Requirement 11 Stretch_Warnings (19.1 to 19.8) and Voice_Input (19.9). Every property test and unit test is required.
- Each property has one file, `tests/property/property-NN.test.ts`, named after its number in design.md. Properties 5, 7, and 18 gain cases in later tasks (7.7, 7.8, 15.5, and 17.4) as the code they cover is built.
- Each Stretch_Warning sub-task includes its unit tests, and joins Property 14, the hold-back, and the Warning_History through the build flag.
- Checkpoints 5, 9, and 13 match the Nov 15, Nov 22, and Nov 29 milestones in the source document.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.3"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.4", "2.1", "2.2"] },
    { "id": 3, "tasks": ["1.5", "3.1", "3.2", "4.1"] },
    { "id": 4, "tasks": ["3.3", "3.10", "4.2", "4.3", "4.4", "4.5"] },
    { "id": 5, "tasks": ["3.4", "3.5", "3.6", "3.7", "3.8", "3.9", "3.11", "3.13"] },
    { "id": 6, "tasks": ["3.12", "4.6"] },
    { "id": 7, "tasks": ["4.7"] },
    { "id": 8, "tasks": ["6.1", "7.1", "8.1"] },
    { "id": 9, "tasks": ["6.2", "7.2", "8.2", "8.3"] },
    { "id": 10, "tasks": ["6.3", "7.3", "7.5", "8.4"] },
    { "id": 11, "tasks": ["7.4", "7.6", "7.7"] },
    { "id": 12, "tasks": ["7.8"] },
    { "id": 13, "tasks": ["7.9"] },
    { "id": 14, "tasks": ["7.10", "7.11"] },
    { "id": 15, "tasks": ["8.5"] },
    { "id": 16, "tasks": ["8.6"] },
    { "id": 17, "tasks": ["8.7"] },
    { "id": 18, "tasks": ["8.8"] },
    { "id": 19, "tasks": ["8.9", "8.10", "8.11"] },
    { "id": 20, "tasks": ["8.12"] },
    { "id": 21, "tasks": ["8.13", "8.14", "8.15"] },
    { "id": 22, "tasks": ["10.1", "10.4"] },
    { "id": 23, "tasks": ["10.2", "10.3"] },
    { "id": 24, "tasks": ["10.5"] },
    { "id": 25, "tasks": ["10.6"] },
    { "id": 26, "tasks": ["11.1", "11.3", "12.1", "12.2", "12.4"] },
    { "id": 27, "tasks": ["11.2", "12.3"] },
    { "id": 28, "tasks": ["14.1", "14.2", "17.1", "17.3"] },
    { "id": 29, "tasks": ["14.3", "17.2"] },
    { "id": 30, "tasks": ["14.4", "14.5", "15.1"] },
    { "id": 31, "tasks": ["15.3"] },
    { "id": 32, "tasks": ["15.4"] },
    { "id": 33, "tasks": ["15.2", "15.5"] },
    { "id": 34, "tasks": ["15.6"] },
    { "id": 35, "tasks": ["16.1"] },
    { "id": 36, "tasks": ["16.2", "16.3", "18.1"] },
    { "id": 37, "tasks": ["17.4"] },
    { "id": 38, "tasks": ["17.5", "18.2"] },
    { "id": 39, "tasks": ["19.1", "19.2", "19.3", "19.6", "19.7", "19.8"] },
    { "id": 40, "tasks": ["19.4", "19.5"] },
    { "id": 41, "tasks": ["19.9"] },
    { "id": 42, "tasks": ["20.1", "20.3"] },
    { "id": 43, "tasks": ["20.2"] }
  ]
}
```

## Manual checklist

- Request the free Kiro credits by December 1, 2026, 12:00 PM PT, if not done already.
- Do the screen-reader pass with NVDA on Windows or VoiceOver on macOS, using the checklist in `.kiro/steering/accessibility.md` (14.4, 14.12, 14.13, 16.12).
- Record the demo video, shorter than 3 minutes, following the demo story in the source document (16.13).
- Publish the blog post and the social posts if the team enters the bonus prizes (16.14).
- Submit the entry in the Kiroween 2026 Resurrection category before December 4, 2026, 2:00 PM PT (16.15, 16.17).
