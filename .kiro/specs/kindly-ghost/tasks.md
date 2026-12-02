# Implementation Plan: Kindly Ghost

## Overview

This plan builds the "Kindly Ghost" Chrome extension (Manifest V3) in TypeScript with Vite, Vitest, fast-check, Playwright, and axe-core, as design.md describes. The remaining work was cut to about 15 tasks so that the result is a good hackathon demo of what the source document asks for, not a production product. The order is: finish the Page_Outline, the Helper (Local_Fallback and the on-device model), the Ghost_UI, the Caregiver_Panel, accessibility, the scam safety nets, "Ask someone I trust", the demo flows, and delivery. Each property test is one short file, `tests/property/property-NN.test.ts`, written in the task that builds the code it tests.

Deferred: this plan no longer covers Share_Consent (Requirement 7 criterion 17), the Warning_History (Requirement 10), the Scam_Warning hold-back (8.15), model-decided Ambiguous_Cases (8.6 to 8.8, 8.17, 8.20), shown warnings changing the Helper (4.12, 5.20, 5.21), continue-helping on a new Page (5.14), the Stretch_Warnings (Requirement 11), properties 13 to 18, and the timing and live-site tests. Section 21 brings back the Cloud_Model (Requirement 7 criteria 1, 4 to 7, 9, 10, 13, and 16) as an online Gemini choice. Section 23 brings back Voice_Input (2.7, 12.9, 12.10) as an opt-in that uses Gemini. Section 27 brings back some of the Stretch_Warnings (Requirement 11), and French and other languages stay deferred.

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

- [x] 2. Spike the design's open points
  - [x] 2.2 Probe pointerdown on disabled buttons and the overlay under a modal dialog
    - With Playwright pages in `spikes/dom/`, check whether trusted `pointerdown` events fire on a disabled `<button>`, and choose the Rage_Click event source from the result
    - Check whether a `popover="manual"` overlay host stays operable while the Page shows a modal `<dialog>`, whether moving the host into the open dialog fixes it, and whether re-showing it on `fullscreenchange` keeps it in front
    - Record each result and the chosen option in `spikes/dom/FINDINGS.md`
    - _Requirements: 1.2, 2.8, 8.12, 8.19_

- [x] 3. Build the Interruption_Governor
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

  - [x] 3.8 Write property test for Property 11: Offers follow live Struggle_Confidence
    - **Property 11: Offers follow live Struggle_Confidence**
    - **Validates: Requirements 1.7, 1.8, 1.9, 1.10**
    - Write `tests/property/property-11.test.ts`

  - [x] 3.9 Write property test for Property 12: Bubble-shown denial and fail-closed reads
    - **Property 12: Bubble-shown denial and fail-closed reads**
    - **Validates: Requirements 3.8, 3.9, 3.13**
    - Write `tests/property/property-12.test.ts`

  - [x] 3.10 Implement the Interruption_Governor host in the service worker
    - In `src/background/governor-host.ts`, run one decision at a time over the stored `governor` record and settings, passing `null` when a read fails or the stored Offer_Budget or Quiet_Mode is invalid
    - On allow, save the offer time, `resetAt`, and the tab's Speech_Bubble flag before replying; set `resetAt` on a Summon and `dismissedAt` on a Dismissal; return `retryAt` with time-bound denials
    - Unit-test two tabs asking at once for the last place in the Offer_Budget, and recovery after unreadable state
    - _Requirements: 1.9, 1.10, 2.6, 3.1, 3.7, 3.12, 3.13_

  - [x] 3.11 Add per-tab session state and Visible_Page tracking
    - In `src/background/tabs.ts`, keep each tab's TabRecord in `chrome.storage.session`, derive `activeTyping` from any tab's typing flag, and answer Visible_Page from `tab.active` and the window state
    - Clear a tab's flags when it closes or loads a new document, and re-run `decide()` for each Visible_Page tab when an input changes
    - _Requirements: 3.4, 3.8, 3.9, 6.8_

  - [x] 3.12 Add the Governor-properties Kiro hook
    - Add the `test:governor` npm script, which runs `property-01` to `property-04` and `property-10` to `property-12` in `tests/property/`
    - Add a hook in `.kiro/hooks/` that runs `npm run test:governor` when a file under `src/governor/` is saved
    - _Requirements: 16.5_

  - [x] 3.13 Add the git pre-commit property-test hook
    - Run `tools/install-git-hooks.mjs` from the `prepare` script. It writes `.git/hooks/pre-commit`, which calls `tools/pre-commit.sh`, never changes Git config, and leaves a `pre-commit` file that it did not write unchanged
    - Git runs that file when `core.hooksPath` is not set, and Code Defender's `pre-commit` hook runs it when `core.hooksPath` points at Code Defender, so Code Defender's hooks stay on. Do not use Husky, which always sets `core.hooksPath`
    - In `tools/pre-commit.sh`, run `vitest run tests/property`, so a new property file joins the run without a hook change
    - Stop the commit when `git check-ignore --no-index` reports any file under `.kiro/` as ignored
    - _Requirements: 16.2, 16.8, 16.16_

- [x] 4. Build the Watcher
  - [x] 4.1 Capture events, Meaningful_Input, and Active_Typing
    - In `src/watcher/events.ts`, add capture-phase `window` listeners that read only `type`, `isTrusted`, and `target`, take the time from `Date.now()`, and ignore untrusted events and events on the Ghost_UI host
    - Classify Meaningful_Input, and report `typing: true` and `typing: false` around TYPING_WINDOW_MS after the latest editable `keydown`
    - _Requirements: 1.6, 3.4, 6.7_

  - [x] 4.2 Detect Form_Or_Dialog and Hesitation
    - In `src/watcher/hesitation.ts`, detect visible forms with editable fields, open dialogs, and cookie banners (COOKIE_WORDS), re-checking at most once per animation frame
    - Record one Hesitation after `hesitationMs` without Meaningful_Input while a Form_Or_Dialog is open on a Visible_Page, and unit-test 1 ms before and at the threshold
    - _Requirements: 1.1_

  - [x] 4.3 Detect Rage_Click
    - In `src/watcher/rage-click.ts`, chain presses on the same control with the event source chosen in task 2.2, and record one signal per chain once RAGE_CLICKS presses fall within RAGE_WINDOW_MS
    - Unit-test a chain of five presses that records one signal
    - _Requirements: 1.2_

  - [x] 4.4 Detect Repeated_Error
    - Add `isFilled()` in `src/watcher/fields.ts`, the only code that reads `value`, `checked`, `selectedIndex`, or `files`, returning only a boolean
    - In `src/watcher/repeated-error.ts`, collect Form_Errors ERROR_SETTLE_MS after each submit and after the next load, fingerprint each from its redacted text or field label, and record one signal per repeat through a fingerprint store interface
    - _Requirements: 1.3, 6.1_

  - [x] 4.5 Detect Abandoned_Form
    - In `src/watcher/abandoned-form.ts`, start a form on its first trusted `input` or `change`, reset it on `submit`, count idle time only while the Page is a Visible_Page, and record at most one signal per form until its next Meaningful_Input
    - Unit-test idle time that stops while the Page is hidden
    - _Requirements: 1.4_

  - [x] 4.6 Send Struggle_Signals and Watcher state to the Interruption_Governor host
    - In `src/watcher/index.ts`, give each signal its type, Page_Key, time, and SIGNAL_WEIGHTS weight, and record nothing while a Speech_Bubble is shown, including from timers that fall due then
    - Wire the Watcher into `src/content.ts` with `watch-event` messages, ask again at `retryAt`, and after a lost reply send the current typing, visibility, and Speech_Bubble state
    - In the service worker, keep `signals` per Page_Key in `chrome.storage.session`, pruned at SIGNAL_LIFETIME_MS, and each tab's hashed error fingerprints in its TabRecord
    - _Requirements: 1.3, 1.5, 1.9, 1.11, 3.4, 3.8, 6.7, 6.8_

  - [x] 4.7 Set up the MCP replay of recorded "stuck" sessions
    - Add `.kiro/settings/mcp.json` for a browser MCP server, and `npm run dev:browser`, which starts Chromium with the dev build and a remote-debugging port
    - Add fixture pages in `tests/fixtures/` modelled on a government form, a shop checkout, and a cookie wall followed by a login, and session files in `tests/sessions/` with timed steps, key presses stored as counts, and the expected signals
    - Add `tests/e2e/sessions.spec.ts`, which replays each session at the minimum Hesitation_Time and Abandon_Time and compares the `signals` in `chrome.storage.session` with the file
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.6, 16.9_

- [x] 5. Checkpoint - Governor and Watcher working, properties 1 to 4 passing (Nov 15 milestone)
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Build the Page_Outline with redaction
  - [x] 6.1 Implement `classifyField()`
    - In `src/watcher/classify.ts`, mark a field `'sensitive'` from its type, SENSITIVE_AUTOCOMPLETE, or SENSITIVE_PATTERNS, and `'payment'` from PAYMENT_PATTERNS, matching the name, id, or label; sensitive wins, and a field keeps its kind for the Page's life
    - Unit-test fields found by only one attribute, and a show-password button that changes `type` to `text`
    - _Requirements: 6.1, 6.9_

  - [x] 6.2 Implement `buildOutline()`
    - In `src/watcher/outline.ts`, walk the DOM once in page order, skipping hidden elements, the Ghost_UI host, `script`, `style`, `template`, and the text inside `textarea`, `select`, and `contenteditable` elements
    - Describe each field by selector, label, type, required state, `isFilled()`, kind, and error state; give every field, button, link, and dialog a selector that matches only that element; keep only link host names; run `redactNumbers()` on every string; cap the outline at OUTLINE_MAX_CHARS by cutting body text first
    - _Requirements: 2.2, 4.1, 6.2, 6.3, 6.11_

  - [x] 6.3 Trim and finish the property test for Property 5: Redaction
    - **Property 5: Redaction**
    - **Validates: Requirements 6.1, 6.2, 6.4, 6.11**
    - Review the 35 KB `tests/property/property-05.test.ts` left by a stalled attempt and cut it to one file of about 200 lines over `buildOutline()` and `redactNumbers()`, with `{ numRuns: 20 }` for the jsdom page cases
    - Run it and fix the test or the code if it fails
    - Limits: read only the design.md sections named here ("Watcher", "Property 5: Redaction"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 6.1, 6.2, 6.4, 6.11_

- [x] 7. Build the Helper
  - [x] 7.1 Implement `checkPlainLanguage()`
    - In `src/shared/plain-language.ts`, split sentences (handling abbreviations such as "Mr." and quoted labels), count syllables, and pass text at Flesch-Kincaid grade PLAIN_GRADE_MAX or lower, scoring each quoted label, or a given domain, as one one-syllable word
    - Unit-test the grade boundary and the sentence counts
    - _Requirements: 4.3, 5.4_

  - [x] 7.2 Define the provider interface, answer schemas, prompts, and answer checks
    - In `src/helper/`, add `ModelProvider`, the JSON schemas for SummaryAnswer and StepsAnswer, and the fixed instructions, with the outline passed as delimited JSON data
    - Check each answer against its schema, one Plain_Language sentence per field, and no Microsoft_Mark unless the outline's text holds it
    - _Requirements: 4.3, 4.4, 4.5, 4.9, 5.4, 6.4, 6.8, 15.6_

  - [x] 7.3 Build the Local_Fallback, selector grounding, and the step cursor, with Property 6
    - In `src/helper/local-fallback.ts`, build the summary and up to MAX_STEPS steps in the fixed order (dialog, error fields, empty required fields, submit button), with templates in `src/helper/text.ts`
    - In `src/helper/grounding.ts` and `src/ui/step-cursor.ts`, keep only steps whose selector is in the outline and matches exactly one element, re-checked just before each highlight
    - Write `tests/property/property-06.test.ts` for **Property 6: Grounded steps**, at most about 200 lines, with `{ numRuns: 20 }`
    - Limits: read only the design.md sections named here ("Local_Fallback", "Helper", "Property 6: Grounded steps"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 4.3, 4.4, 4.5, 5.4, 5.11, 5.12, 7.11, 7.12_

  - [x] 7.4 Add the on-device provider and the provider chain
    - Use `LanguageModel` when its status is "ready", run from an offscreen document by default (a quick check may show the service worker works), with the answer schema as `responseConstraint`
    - Otherwise use the Local_Fallback; abort the model call before HELP_TIMEOUT_MS minus FALLBACK_RESERVE_MS so the Local_Fallback still answers in time
    - No Cloud_Model and no Property 18; mock `LanguageModel` in unit tests
    - Limits: read only the design.md sections named here ("Key Decisions" 1 and 2, "Helper"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 6.4, 7.8, 7.11, 7.14, 7.15_

  - [x] 7.5 Wire help requests and Safety_Notes
    - Build the Page_Outline when the User acts and send a `help-request` with a request id; drop late answers by request id and keep the HELP_TIMEOUT_MS limit
    - Add SAFETY_NOTES to the summary for the first Sensitive_Field or Payment_Field, and to each step that has a `fieldKind`
    - Limits: read only the design.md sections named here ("Helper", "Main flows"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 2.2, 4.1, 4.6, 4.8, 5.13, 6.5, 6.6, 6.10_

- [x] 8. Build the Ghost_UI
  - [x] 8.1 Create the Ghost_Sprite_Source and the sprite generator
    - Draw the original ghost-paperclip character in `tools/sprites/ghost-source.svg`, with Spooky_Styling only on the character and no flashing or shaking state
    - Add `npm run sprites`, which generates every Ghost animation state, including still frames for reduced motion, as inline SVG modules bundled into the content script, and a unit test that the committed states equal a fresh run
    - _Requirements: 2.9, 14.7, 14.9, 15.1, 15.2_

  - [x] 8.2 Add the sprite-regeneration Kiro hook
    - Add a hook in `.kiro/hooks/` that runs `npm run sprites` when `tools/sprites/ghost-source.svg` is saved
    - _Requirements: 16.7_

  - [x] 8.3 Build the overlay host and its styles
    - In `src/ui/overlay.ts`, append a `popover="manual"` host with a closed shadow root to `document.documentElement`, show it with `showPopover()`, re-attach it if the Page removes it, and when a modal dialog opens or closes or full screen starts or ends, move it into the newest one or back and show it again, as `spikes/dom/FINDINGS.md` describes
    - Use constructed stylesheets with `all: initial`, a `px` font size of BASE_FONT_PX × Text_Size / 100 with `em` inside, BUBBLE_FONT on an opaque background with colors of at least 4.5:1, `overflow-wrap: anywhere`, `pointer-events: none` except on the Ghost and the bubble, and no motion while reduced motion is on
    - _Requirements: 2.8, 8.19, 14.5, 14.6, 14.7, 14.9, 14.10_

  - [x] 8.4 Build the Speech_Bubble, Unsolicited_Offers, and Summon
    - In `src/ui/bubble.ts`, render each `BubbleState` with `textContent` only, labels in `src/ui/text.ts`, and report each open and close in a `watch-event`
    - Show the offer on an allow decision without moving focus; accept sends the `help-request`; the dismiss button and Esc close it and report a Dismissal
    - Summon from the toolbar button and the `summon-ghost` shortcut, even in Quiet_Mode; on a Restricted_Page, open a simple `restricted.html` popup with the 4.11 message
    - Limits: read only the design.md sections named here ("Ghost_UI", "Messages between contexts"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 1.11, 2.1, 2.3, 2.4, 2.5, 3.6, 3.10, 4.2, 4.11, 14.8_

  - [x] 8.5 Build the page explanation, Show_Me_Mode, and the Spotlight
    - Show the waiting message, then the Page_Summary with its Safety_Note and the Next_Step_Button, or the could-not-read notice with try-again
    - Walk the steps one at a time, moving on at Step_Completion or the Next_Step_Button, and end with the 5.8 message, the stop button, or Esc
    - Draw the Spotlight with `pointer-events: none`, scroll the Target_Element into view, and place the Ghost so it covers no part of the Target_Element
    - Limits: read only the design.md sections named here ("Ghost_UI"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 4.1, 4.6, 4.7, 4.10, 5.1, 5.2, 5.3, 5.6, 5.8, 5.12, 5.17, 6.6_

  - [x] 8.6 Add focus return, the live region, and Voice_Output
    - Save where focus came from when it enters the overlay and return it there when the bubble closes
    - Write each new message into a `role="status"` region, ending offer announcements with the Summon shortcut
    - Read shown text aloud with `speechSynthesis` using only voices whose `localService` is `true`; cancel before new text and stop on close or when the setting turns off
    - Limits: read only the design.md sections named here ("Ghost_UI", "Voice_Output"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 12.1, 12.2, 12.4, 12.5, 14.2, 14.3, 14.4, 14.12_

  - [x] 8.7 Add the Built_In_Text checks and Property 7
    - Add `tests/unit/built-in-text.test.ts`, which scans the manifest, `src/shared/constants.ts`, and every `text.ts` for exclamation marks, all-capital words, and Microsoft_Marks, and checks fixed sentences with `checkPlainLanguage()`
    - Remove CLOUD_CONSENT_TEXT from `src/shared/constants.ts`, since there is no Cloud_Model now, or fix it so it passes
    - Write `tests/property/property-07.test.ts` for **Property 7: No actions**, at most about 200 lines, with `{ numRuns: 20 }`
    - Limits: read only the design.md sections named here ("Property 7: No actions", "Example and unit tests"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 2.9, 4.3, 5.15, 5.16, 8.11, 15.3, 15.5_

- [x] 9. Build the Caregiver_Panel
  - [x] 9.1 Build the settings page with `validateSetting()`
    - Add `validateSetting()` in `src/shared/settings.ts` for Offer_Budget, Hesitation_Time, Quiet_Mode, Voice_Output, Text_Size, and the Caregiver's name, email address, and phone number
    - In `src/panel/`, build one "Kindly Ghost settings" page with a labelled control per setting, saving accepted values and showing a rejected value's message next to its control
    - Push `settings-changed` to open tabs, which apply Quiet_Mode, Voice_Output, Text_Size, and new times
    - Limits: read only the design.md sections named here ("Caregiver_Panel", "Tunable values"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 3.3, 3.14, 13.1, 13.4, 13.5, 13.6_

- [x] 10. Check accessibility
  - [x] 10.1 Add the axe scan, its Kiro hook, and a keyboard-only check
    - In `tests/e2e/axe.spec.ts`, scan the bubble states and the Caregiver_Panel with `@axe-core/playwright` and the WCAG 2.2 A and AA tags (test build with an open shadow root), and fix what it finds; add `npm run test:axe`
    - Add a hook in `.kiro/hooks/` that runs `npm run test:axe` when a file under `src/ui/` changes
    - In `tests/e2e/keyboard.spec.ts`, go through the offer, the summary, and Show_Me_Mode with the keyboard only
    - Limits: read only the design.md sections named here ("Accessibility checks", "Kiro hooks"); add a few focused unit tests, no new Playwright tests unless this task names them (this task names the two above); keep each test file short.
    - _Requirements: 14.1, 14.2, 14.5, 14.6, 16.6, 16.12_

- [x] 11. Build the scam safety nets
  - [x] 11.1 Build the lookalike-site check and the Scam_Warning card, with Property 8
    - Add a small Brand_List in `src/scam/brands.ts`, a small hand-written confusables map, and simple suffix handling in `src/scam/lookalike.ts` (no generated snapshots, no top-sites script)
    - Show the Scam_Warning card at page load, in Calm_Style with likelihood wording, a dismiss button, and no focus move
    - Write `tests/property/property-08.test.ts` for **Property 8: No false alarm on real brands**, at most about 200 lines
    - Limits: read only the design.md sections named here ("Scam_Detector", "Brand_List", "Property 8: No false alarm on real brands"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 8.1, 8.2, 8.5, 8.9, 8.10, 8.11, 8.12_

  - [x] 11.2 Detect tech-support scams with fixed pattern rules
    - Score a few fixed signals (TECH_SUPPORT_PHRASES, a phone number nearby, full screen, a countdown) and show the tech-support warning at SCAM_CLEAR_SCORE
    - Warnings show even in Quiet_Mode; unit-test the score edges
    - Limits: read only the design.md sections named here ("Scam_Detector"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 8.3, 8.4, 8.16_

- [x] 12. Build "Ask someone I trust"
  - [x] 12.1 Build the Caregiver_Message, send links, Copy, and the preview, with Property 9
    - In `src/ui/caregiver-message.ts`, build the message from the domain, field kinds (never values), and the shown Scam_Warning, ending with "Is it OK to go on?"
    - Add `mailto:` and `sms:` links, Copy with `navigator.clipboard.writeText()`, and the Message_Preview from the warning card and Summon bubbles, with the missing-contact message
    - Write `tests/property/property-09.test.ts` for **Property 9: Caregiver summaries are redacted**, at most about 200 lines, with `{ numRuns: 20 }`
    - Limits: read only the design.md sections named here ("Key Decisions" 5, "Ask someone I trust", "Property 9: Caregiver summaries are redacted"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.11_

- [x] 13. Test the demo flows end to end
  - [x] 13.1 Write one Playwright file for the demo flows
    - In `tests/e2e/demo-flows.spec.ts`, on local fixture pages, cover the government form (offer, summary, Show_Me_Mode), the shop checkout Safety_Notes, and the cookie wall and login
    - Add a lookalike page mapped with `--host-resolver-rules` and a fake tech-support page in `tests/scam-pages/`, check each warning and the Ask_Someone_Button preview, and check no warning on a real brand host
    - No live sites and no timing tests
    - Limits: read only the design.md sections named here ("End-to-end tests"); add a few focused unit tests, no new Playwright tests unless this task names them (this task names the one file above); keep each test file short.
    - _Requirements: 1.1, 2.1, 4.5, 5.1, 6.6, 8.1, 8.2, 8.3, 9.2, 16.10, 16.11_

- [x] 14. Prepare the delivery materials
  - [x] 14.1 Write the README and the Kiro write-up, and run the release check
    - Write `README.md` and `docs/kiro-writeup.md` (specs, steering, hooks, property tests, MCP), with "Kindly Ghost" as the only name and no Microsoft_Mark, plus `tests/unit/project-story.test.ts` to check both
    - Check the release build for a closed shadow root and no microphone permission
    - Limits: read only the design.md sections named here ("Release checklist", "Development Tooling"); add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.
    - _Requirements: 12.8, 15.4, 15.7, 16.13_

- [x] 15. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 16. Follow-up fixes from manual testing
  - [x] 16.1 Warn about lookalike addresses on pages that don't load
    - In the service worker, when a top-frame navigation goes to a host where `lookalikeBrand()` (`src/scam/lookalike.ts`) finds a brand and no content script answers the existing `ping` (for example, Chrome's "This site can't be reached" page), show the Scam_Warning in the Restricted_Page popup (`setPopup` + `openPopup()`, falling back to a small window, then clearing the popup), once per tab and host
    - Use no new permission: `chrome.tabs.onUpdated` with the URL from the `<all_urls>` host permission
    - Put the text in `src/popup/text.ts`; it names the brand, uses likelihood wording, and says to check the spelling or type the real address yourself
    - The Ghost never navigates the tab
    - _Requirements: 8.1, 8.9, 8.10, 8.11, 5.16_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 16.2 Complete the look-alike character map
    - Extend CONFUSABLES in `src/scam/lookalike.ts` with every lowercase Cyrillic and Greek letter that Unicode's confusables data (UTS #39 `confusables.txt`) maps to a single Latin letter or digit, including Cyrillic "м" (U+043C) to "m"; cite the source in a comment
    - Unit-test "amazon.com" with each of its letters swapped for each look-alike in turn
    - Check that Property 8 still passes
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 16.3 Serve the scam pages in the dev browser
    - Make `npm run dev:browser` (`tools/dev-browser.ts`) map `paypa1.com` and a fake tech-support host to the local server with `--host-resolver-rules`
    - Serve `tests/scam-pages/` and print their addresses
    - _Requirements: 16.11_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 16.4 Make one Hesitation enough for an Unsolicited_Offer
    - Change the Hesitation weight in SIGNAL_WEIGHTS (`src/shared/constants.ts`) from 1 to 2, so one Hesitation crosses CONFIDENCE_THRESHOLD
    - Update the design.md "Tunable values" row and the sentences that say one Hesitation alone stays at or below the threshold, plus any tests that assume it
    - Run `npm run test:governor` and the session replay test
    - _Requirements: 1.1, 1.5, 1.7, 1.8_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 17. Strengthen the lookalike-site check
  - [x] 17.1 Catch brand names used as subdomains
    - In `lookalikeBrand()` (`src/scam/lookalike.ts`), also warn when a label before the registrable domain has a brand's skeleton, or a brand domain appears before an unrelated registrable domain, such as `paypal.com.secure-login.net`, `amazon.account-verify.xyz`, and `www-paypal-com.example.net`
    - Keep real brand subdomains unflagged, and keep Property 8 passing
    - Update the design.md "Scam_Detector" section briefly to match
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 17.2 Allow more typos with few false alarms
    - Allow one edit for brand labels shorter than LOOKALIKE_MIN_LABEL (such as `appel.com`) and two edits for long labels, unless the label is a common real site or word; check this against a short built-in list of common real sites, and against task 17.5's top-sites run
    - Unit-test the new catches and the near-miss real sites that must stay quiet
    - Update the design.md "Scam_Detector" section briefly to match
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 17.3 Warn on login pages that use a brand's name on another address
    - In the content script, when the `<title>` or the main heading names a Brand_List brand as a whole word, the Page has a visible password field, and the host is neither that brand's nor trusted, show a Scam_Warning in likelihood wording, such as "This page uses the PayPal name, but the address might not be PayPal's. Close it and type the address yourself."
    - Unit-test false alarms that must stay quiet: a shop checkout with a "Pay with PayPal" button, a news article about Amazon with a site login, and the brand's own site
    - Update the design.md "Scam_Detector" section briefly to match
    - _Requirements: 8.1, 8.9, 8.10, 8.11_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 17.4 Let the Caregiver add trusted websites
    - Add a "Trusted websites" list to the settings page (`src/panel/`), saved in `chrome.storage.local`, with `validateSetting()` checks (a host name, with no path and no scheme); a trusted host and its subdomains get no lookalike or brand-name warning, on loaded pages and on pages that don't load
    - Add no "trust this site" button to the warning card, because scammers coach people to press buttons
    - Update the design.md "Scam_Detector" section briefly to match
    - _Requirements: 8.2, 13.1, 13.5, 13.6_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 17.5 Measure the check on real scam and real site addresses
    - Add `tools/check-real-addresses.ts` (`npm run check:addresses`); it downloads the OpenPhish community feed (https://openphish.com/feed.txt) and the Tranco top-sites list (https://tranco-list.eu/), runs `lookalikeBrand()` on host names only, never opens any phishing page, and prints how many phishing hosts were caught (overall and for hosts naming a Brand_List brand) and how many top sites were falsely flagged
    - Save no phishing addresses in the repository; add reviewed false alarms to LOOKALIKE_ALLOW, and record the numbers in `docs/kiro-writeup.md`
    - Update the design.md "Scam_Detector" section briefly to match
    - _Requirements: 8.1, 8.2, 16.11_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 18. Build the list of most-scammed brands
  - [x] 18.1 Replace the Brand_List with the most-scammed brands and all their real websites
    - Rebuild `src/scam/brands.ts` from current brand-phishing reports: Check Point's quarterly Brand Phishing Report (Q3 2026: Microsoft, Apple, Google, LinkedIn, Amazon, and the rest of its top 10) and Guardio's Q2 2026 list (Steam, Netflix, WhatsApp). Add brands that target older adults: USPS, UPS, FedEx, DHL, Royal Mail, IRS, HMRC, Medicare, Social Security (ssa.gov), PayPal, Chase, Bank of America, Wells Fargo, Barclays, HSBC, Lloyds, and Facebook. Cite each source in a comment.
    - List every brand's own registrable domains, including country sites (for example, amazon.de, amazon.co.jp, and apple.com.cn) and the main sign-in domains (for example, microsoftonline.com, live.com, and appleid.apple.com under apple.com). Check each domain against the brand's own site or a reliable public source.
    - Remove the roughly 125 one-by-one brand-owned entries that task 17.5 added to LOOKALIKE_ALLOW, since the list now covers them. Keep real non-brand sites there.
    - Re-run `npm run check:addresses`, keep Property 8 passing, and update the numbers in `docs/kiro-writeup.md`.
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 18.2 Match lookalikes against brand names only, not every real website
    - Split each Brand in `src/scam/brands.ts` into `domains` (its real websites, which never get a warning) and `names` (the labels the lookalike rules match, for example "microsoft" but not "live", "office", or "outlook"). Everyday words alone are never names.
    - Change `lookalikeBrand()` in `src/scam/lookalike.ts` so that all three match rules and the subdomain rules use `names` only.
    - Change Property 8 in design.md and in `tests/property/property-08.test.ts`. Its first half stays as it is (no Brand_List domain ever gets a warning). Its second half applies only to hosts made from a brand's `names`.
    - Re-run `npm run check:addresses`, list the remaining false alarms in the report, and update `docs/kiro-writeup.md`.
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 18.3 Add confirmed brand technical addresses and longer names for Chase, Lloyds, and Steam
    - Add to each brand's `domains` in `src/scam/brands.ts` only the technical addresses that the brand owns, as confirmed on the brand's own documentation or another reliable public source. Candidates: netflix.net, s-microsoft.com, bing.net, office365.us, sharepoint.us, apple-dns.cn, dropbox-dns.com, amazon-dss.com. Leave unconfirmed ones flagged and note them in a comment. Keep googll.store, oneidrive.org, bing-pe.com, and facebook-hardware.com flagged.
    - Give Chase, Lloyds, and Steam longer `names` that aren't everyday words (for example chasebank, chaseonline, lloydsbank, steamcommunity, steampowered), so that `chasebank-secure.com` and `lloydsbank.help` warn while ordinary words stay quiet.
    - Unit-test both changes, keep Property 8 passing, re-run `npm run check:addresses`, and update `docs/kiro-writeup.md`.
    - _Requirements: 8.1, 8.2, 8.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 19. Follow-up fixes from the second round of testing
  - [x] 19.1 Hide the text-message link on Windows
    - In the Message_Preview (`src/ui/caregiver-message.ts`), leave out "Send by text message" when the computer runs Windows (`navigator.userAgentData?.platform`, falling back to `navigator.platform` or the user agent), because Windows has no reliable app for `sms:` links. Keep "Send by email" and "Copy the message".
    - If the only saved contact detail is a phone number, the preview still shows Copy and a short note that the User can text the message from their phone.
    - Unit-test Windows, Mac, and unknown platforms.
    - _Requirements: 9.3, 9.4, 9.5, 9.7_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 19.2 Point to Chrome's own autofill on name, address, phone, and email steps
    - When a Guidance_Step's Target_Element is a name, postal address, phone, or email field (from its `autocomplete` value, type, or label), add one short sentence to the step: "Click in the box. Chrome may offer your saved details. Pick them if they are right."
    - Never on Sensitive_Fields or Payment_Fields, which keep their Safety_Note, and never while a Scam_Warning is shown on the Page.
    - The Ghost still never sets a field's value. Property 7 must keep passing. Put the text in `src/ui/text.ts` or `src/helper/text.ts`, so the Built_In_Text test scans it.
    - Unit-test the field kinds that get the hint and those that don't.
    - _Requirements: 5.4, 5.15, 5.16, 6.6_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 20. Stop offers and form summaries on pages people are reading
  - [x] 20.1 Count only real forms that are on screen, and restart the pause on scrolling
    - In `src/watcher/hesitation.ts` (`isFormOrDialogOpen()`), leave out search boxes (`type="search"`, inside `role="search"` or a form whose only text box is named or labeled search, query, or q). Count a form only when it has at least two visible boxes to fill in, or a password box. Dialogs and cookie banners still count.
    - Count a Hesitation only while a qualifying form or dialog is at least partly in the viewport.
    - A trusted `scroll` or `wheel` event restarts the Hesitation timer, without counting as Meaningful_Input for any other rule. Note this change to Requirement 1 criterion 1 in design.md's "Watcher" section.
    - Unit-test an article with a search bar (no Hesitation), a real form below the fold (none until scrolled into view), a real form on screen (Hesitation at the threshold), and scrolling that restarts the timer. Keep the session replays passing.
    - _Requirements: 1.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 20.2 Describe pages without a real form as pages to read
    - In `src/helper/local-fallback.ts`, choose the main form with the same rule as 20.1, ignoring search forms. When there is no real form and no dialog, the summary says the page is for reading and that the User can call the Ghost for help, and Show_Me_Mode gives the 5.13 no-step message.
    - Unit-test an article with a search bar, and keep Property 6 passing.
    - _Requirements: 4.3, 4.4, 4.5, 5.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 21. Let the User choose the AI: Gemini online or the AI on this computer
  - [x] 21.1 Add the Gemini cloud provider
    - In `src/helper/cloud.ts`, add a `ModelProvider` that posts to the Gemini API `generateContent` endpoint with CLOUD_MODEL_ID (`gemini-3.8-flash`, the current GA Flash model in [Google's Gemini API docs](https://ai.google.dev/gemini-api/docs/generate-content/latest-model); recheck the model list before coding), the answer schema as the response schema, the key in the `x-goog-api-key` header (never in the URL), and an abort after CLOUD_TIMEOUT_MS. Log only the module, the error name or status, and the request id, never the key or page text.
    - The provider runs in the service worker only. It reads the key from `chrome.storage.local` and never sends the key to tabs.
    - Put `https://generativelanguage.googleapis.com` back in the manifest's `connect-src`, and update `tests/unit/manifest.test.ts`.
    - Add a test-build flag that points the provider at a local stub, and a check that the release build holds no stub address. Add the cloud request builder to `tests/property/property-05.test.ts` (Property 5: the request holds only the fixed instructions and the outline).
    - _Requirements: 6.3, 6.4, 7.4, 7.5, 7.7, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 21.2 Add the AI choice, the API key, and the on-device download to the settings page
    - Add an "AI helper" section with two radio buttons, "AI on this computer" and "Online AI (Gemini)", saved as Model_Location.
    - Choosing online opens a modal `<dialog>` with CLOUD_CONSENT_TEXT in Plain_Language. The text says the page outline (never what you type) goes to Google, and that Google may use requests from unpaid keys to improve its products. Confirm saves the choice only when a key is saved or entered. Cancel and Esc keep the AI on this computer.
    - Add an API key box that shows only whether a key is saved, with Save and Remove buttons and a link to Google AI Studio to get a key.
    - Add an On_Device_Status line ("ready", "needs a download", "downloading", "can't run on this computer"), with a download button that calls `LanguageModel.create()` with a `downloadprogress` monitor from the click and shows progress.
    - _Requirements: 7.1, 7.4, 7.7, 7.8, 7.9, 7.10, 7.13, 7.16, 13.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 21.3 Route help through the chosen AI, with fallbacks and a label
    - Add `providerChain()` in `src/helper/chain.ts`: Gemini online (with a key), then the on-device AI (when ready), then the Local_Fallback; or the on-device AI, then the Local_Fallback. Move to the next provider on an error, an abort, or an answer that fails its checks, keeping the HELP_TIMEOUT_MS limit so the Local_Fallback always answers in time.
    - Return which provider answered, and show a small label under each answer: "Answered by the AI on this computer", "Answered by Gemini online", or "Answered with simple rules". Put the text in `src/ui/text.ts`.
    - Unit-test the chain orders and fallbacks with stubbed providers.
    - _Requirements: 7.2, 7.3, 7.5, 7.6, 7.11, 7.14, 7.15_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 21.4 Add a "Test the helper" button
    - On the settings page, add a button that runs a built-in sample page outline (a short sign-up form with a cookie banner) through the chosen chain and shows the summary, the helper that answered, and the time taken.
    - Add a second button that tries each helper on its own, so the User can compare.
    - Add a Playwright test that stubs the Gemini endpoint with `context.route` and checks the Gemini answer and the label, then makes the stub fail and checks the fallback label.
    - _Requirements: 7.5, 7.11, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the one above); keep each test file short.

  - [x] 21.5 Make the answers smarter
    - Improve the fixed instructions in `src/helper/text.ts`. The AI judges what the page is for from headings, buttons, and dialogs; ignores search boxes and chat or help widgets unless they are the main content; says when a page is for reading; and says plainly when it isn't sure instead of guessing. Keep the plain-language and length rules and the answer checks.
    - Add the outline's `search` flag and a widget hint (a fixed-position box whose buttons say chat, ask, help, or assistant) to the Page_Outline.
    - In `src/helper/local-fallback.ts`, call a dialog a cookie banner only when its own text mentions cookies and it has an accept, reject, or settings button. Never describe chat or help widgets as cookie banners, and leave them out of steps. When the page doesn't fit a rule, say "I'm not sure what this page wants. You can read it, or ask someone."
    - Unit-test a page with an "Ask Hiring Assistant" chat widget: no cookie wording, and no step on the widget.
    - _Requirements: 4.3, 4.4, 4.5, 4.9, 5.4, 6.4_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 22. Fixes from testing in real Chrome

  - [x] 22.1 Put the Ghost back into open tabs instead of calling them restricted
    - In `summonTab()` (`src/background/summon.ts`), when `chrome.tabs.sendMessage` fails, inject the content script into the tab's top frame with `chrome.scripting.executeScript`, using the file names from the built manifest's `content_scripts` (`chrome.runtime.getManifest()`). Then resend the `summon` message once. Call `showRestricted()` only when injection throws or the resent message still fails.
    - On `runtime.onInstalled` (install and update), inject the content script into every open `http:` and `https:` tab, ignoring failures.
    - Make the content script safe to run twice in the same page (a guard flag), so an injected copy and a stale copy don't both draw a Ghost.
    - Unit-test: a tab with no content script gets injected and summoned; a `chrome://` tab where injection throws gets the restricted popup and its popup cleared; the onInstalled injection skips non-web tabs; a second run of the content script does nothing.
    - _Requirements: 3.6, 4.1, 4.2, 4.11_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.2 Accept every Gemini key format in the key message and tests
    - Change the key message in `src/panel/text.ts`. It says "letters and numbers", but keys can include ".", "-", and "_". Keep it in plain language.
    - Add unit tests: a 54-character key starting with "AQ." and a 39-character "AIza" key are accepted; keys with spaces inside or under 30 characters are rejected.
    - _Requirements: 7.7, 13.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.3 Show why Gemini failed, and check it against the real API
    - In `src/helper/cloud.ts`, keep the existing log rule (module, error name or HTTP status, request id), but return a short reason from the provider to the service worker: the HTTP status and Google's `error.status` and `error.message` fields when the reply is JSON (never the key, never page text). The "Try just Gemini online" result and the "Answered by" line show it in plain words, for example "Gemini didn't answer (error 400: <reason>). I used simple rules."
    - Add `tools/check-gemini.ts` and `npm run check:gemini`. It reads the key from the `GEMINI_API_KEY` environment variable only (never from a file or an argument), sends one tiny request in each candidate format (the `generationConfig.responseFormat.text` form now used, the `responseMimeType` with `responseJsonSchema` form, and `responseMimeType` with `responseSchema`), and prints the HTTP status, Google's error status and message, and the first 200 characters of the reply text. It never prints the key. Use the current model id from `src/shared/constants.ts`.
    - Check Google's current REST docs for `generateContent` structured output and keep the format that works. Never run the script yourself, since there is no key in the environment; the user runs it. Make `src/helper/cloud.ts` use the format the docs and the script's logic show is right, and say in the final report which one you chose and why.
    - _Requirements: 7.5, 7.7, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.4 Make the AI choice stick and keep Gemini answers
    - The user chose "Gemini, the online AI from Google" in the settings, but the page showed "AI on this computer" selected afterwards. Find why `modelLocation: 'cloud'` was not saved or was overwritten (look at `src/panel/ai.ts` confirm, `persist()`, the dialog paths, and any stale `current` settings or a second save that resets it), fix it, and add a Playwright test in `tests/e2e/helper-choice.spec.ts` that saves a key, chooses Gemini, confirms, reloads the settings page, and checks that Gemini is still selected.
    - Check the answer checks do not throw away good Gemini answers: when `runChain()` rejects a Gemini answer (schema, reading grade, sentence count, quote marks), record which check failed in the reason from 22.3, and relax any check that is stricter than the plain-language rules require. Do not weaken Property 7 or the privacy rules.
    - _Requirements: 7.1, 7.2, 7.4, 4.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.5 Retry and use a backup model when Gemini is busy
    - In `src/helper/cloud.ts`, treat HTTP 429, 500, 502, 503, and 504 as temporary. Retry once after a short wait, then try a backup model from a CLOUD_BACKUP_MODEL_IDS list in `src/shared/constants.ts` (current stable Flash models from Google's model list, for example `gemini-3.6-flash`, then `gemini-3.5-flash-lite`), all inside the CLOUD_TIMEOUT_MS and deadline limits, so the Local_Fallback still answers in time.
    - Do not retry 400, 401, or 403, which are not temporary.
    - When Gemini is busy, the reason text says so in plain words: "Gemini is busy right now." Show which model answered in the test result.
    - `tools/check-gemini.ts` also tries the backup models.
    - Unit-test: a 503 then a 200 on retry; a 503 twice then a 200 from the backup model; a 400 with no retry; the time limits.
    - _Requirements: 7.5, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.6 Ask the AI to simplify, and keep answers that are only slightly too hard
    - In the answer checks (`src/helper/answers.ts`) and `runChain()` (`src/helper/chain.ts`), when an AI answer fails only the reading-grade check, ask the same provider once to rewrite it ("Your answer scored grade X. Rewrite it with shorter sentences and everyday words. Keep the same meaning and the same JSON shape."), inside the same time limits.
    - If the rewrite still scores above PLAIN_GRADE_MAX but at or below a new AI_GRADE_TOLERANCE (grade 10), show it with the rest of the checks passing. Above that, or on any schema, privacy, Microsoft_Mark, quote-mark, sentence-count, or missing-step failure, reject it as now.
    - The limit stays at grade 7 for fixed Built_In_Text and for the Local_Fallback.
    - Quoted page labels and domains keep counting as one short word. Add Property 13-style unit checks that a short, ordinary AI summary with one long word passes.
    - The test result and the "Answered by" line say when an answer was simplified or kept above the limit, in plain words. Update design.md's Helper section.
    - _Requirements: 4.3, 4.4, 5.4, 7.11_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.7 Give Gemini enough time, and say "too slow" instead of "check the key"
    - `tools/check-gemini.ts` prints the time each call took in ms, and the size of the request body, for the sample outline and for a large outline (near OUTLINE_MAX_CHARS).
    - Lower the thinking effort to the lowest level the model supports (`minimal` if listed in Google's thinking docs for the model, otherwise `low`), and raise CLOUD_TIMEOUT_MS and HELP_TIMEOUT_MS so one normal Gemini call has about 15 to 20 seconds, keeping the Local_Fallback reserve. Give the first try most of the time (about 70%), since a retry is rare.
    - Show "One moment…" with a gentle second line after 8 seconds ("Still working on it."). The Ghost never shows a blank wait.
    - The timeout reason says "Gemini took too long. It may be busy. You can try again." and never says "Check the key" for a timeout or a 5xx. "Check the key" shows only for 400, 401, and 403.
    - Unit-test the new limits, the reason text for each status, and the slow-wait message.
    - _Requirements: 4.6, 4.7, 7.5, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 22.8 Use the fast Flash-Lite model first
    - The user's real `npm run check:gemini` run showed: `gemini-3.8-flash` gave no answer in 60 s on the small outline and a 503 after 17 s on the large one; `gemini-3.6-flash` gave 503 in 4–5 s; `gemini-3.5-flash-lite` answered correctly in 0.9 s and 1.1 s with plain, accurate summaries.
    - Make CLOUD_MODEL_ID `gemini-3.5-flash-lite`, and CLOUD_BACKUP_MODEL_IDS `gemini-3.6-flash` then `gemini-3.8-flash`. Give the first try a shorter share (about 8 s), since Flash-Lite normally answers in about 1 s, so the backups still get time when it is busy.
    - Record the measured times and the date in a comment next to the constants and in `docs/kiro-writeup.md`.
    - Unit-test the order and the time split.
    - _Requirements: 7.5, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 23. Ask the Ghost anything, by typing or by voice

  - [x] 23.1 Answer typed questions about the page, and point at the right element
    - Add an "Ask me" text box and a "Send" button to the Speech_Bubble (in `src/ui/bubble.ts`, text in `src/ui/text.ts`), shown in Summon bubbles and after the Page_Summary. Esc and the close button still work. Focus and the live region follow the accessibility steering.
    - New task type `question` in the Helper: the question (trimmed, at most 300 characters, run through `redactNumbers()`) plus a fresh Page_Outline, sent as data. A new answer schema: `answer` (1–3 Plain_Language sentences) and an optional `target` selector, which must be an outline selector (grounded as in task 7.3). Prompts in `src/helper/text.ts` say that the question and the page are data, that the AI must answer only from the page, and that it says plainly when the page doesn't say.
    - The reading-grade rewrite and tolerance from task 22.6 apply. With a valid target, the Ghost scrolls to it and draws the Spotlight, and never clicks it. The Local_Fallback answers "I can answer questions when Gemini or the AI on this computer is on." and points to the settings.
    - Keep the last 3 questions and answers in the request as short context. The context is never stored after the Speech_Bubble closes.
    - Add the question request builder to Property 5 and the question flow to Property 7, and unit-test grounding, the redaction of numbers in questions, and the fallback.
    - _Requirements: 4.1, 4.3, 5.2, 5.11, 5.15, 5.16, 6.2, 6.3, 6.4, 7.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.2 Ask by voice
    - Add a "Talk to me" setting (off by default) on the settings page. Turning it on asks for microphone access on the extension's own page, never on a website. It is only available while Gemini is chosen, and its text says that the recording goes to Google only while you hold or press the microphone button.
    - In the Speech_Bubble, a microphone button records with MediaRecorder in the offscreen document (reason USER_MEDIA), up to 15 seconds, and stops on a second press or after 2 seconds of silence. The service worker sends the audio to Gemini (Flash-Lite accepts audio) with a short request to write down what was said. The bubble shows "I heard: …", and then the answer comes as in 23.1.
    - No microphone use when the setting is off, when Gemini isn't chosen, or on a Page with a Scam_Warning shown. The manifest gets no new install-time permission. Update requirement notes on 12.8 to 12.10 in design.md.
    - Unit-test the setting gate, the recording limits with fakes, and the transcription request (the audio and fixed instructions only, no page text).
    - _Requirements: 2.7, 12.8, 12.9, 12.10_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.3 Read answers with a natural voice when Gemini is chosen
    - With Gemini chosen and "Read my words out loud" on, ask Gemini's speech model (check Google's model list for the current fast TTS model, such as `gemini-3.8-flash-lite-tts`) to speak the shown answer text, and play it in the offscreen document.
    - Fall back to the local voices from task 8.6 on any error or after 4 seconds without audio.
    - Stop and cancel exactly as the local Speaker does (close, pagehide, a new text, the setting turned off).
    - Unit-test the fallback and the stop paths with fakes.
    - _Requirements: 12.1, 12.2, 12.4, 12.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.4 Check questions on real sites with the real Gemini
    - Add `tools/check-real-sites.ts` (`npm run check:real-sites`). It reads `GEMINI_API_KEY` from the environment only, and opens each URL from a `--sites` list file (default `tools/real-sites.txt`, which holds a few ordinary, safe sites the user chooses, never phishing pages) in Playwright Chromium.
    - For each site, build the Page_Outline with the extension's own `buildOutline()` and ask a fixed set of questions ("What is this page for?", "Where do I sign in?", "How do I search?", "Where do I pay?", "Is there anything I must fill in?").
    - Print each answer, the target's label, the reading grade, any rewrite, and the time. Never print the key.
    - Add a Playwright test with the Gemini stub that types a question in the bubble and checks the answer, the Spotlight on the target, and that no click happens.
    - _Requirements: 16.10_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.5 Fix what the real-site check found
    - Prompts: the answer must address the question asked; name the matching control by its quoted label and set `target`; describe what the page is for only when asked. Never reuse the reading-page sentence for other questions.
    - Outline: put dialogs, forms and fields, buttons, and links (header and navigation first) before headings and body text. Give icon-only buttons and links their `aria-label`, `title`, or image `alt` as the label. Use a larger cap for Gemini (about 24,000 characters) and keep the current cap for the on-device AI. Keep Property 5 passing.
    - Tidy answers: a capital letter at the start of each sentence.
    - Busy handling: on 429, wait for Google's `Retry-After` or RetryInfo delay when it fits the time left, otherwise go to the next model; `check-real-sites` spaces its calls about 4 seconds apart.
    - `tools/real-sites.txt` gets expected targets per site and question (for example BBC search → a search control, Booking sign in → "Sign in", Amazon sign in → the account sign-in link, gov.uk → "Start now"), and `check-real-sites` prints a score (answered, answered the question asked, right target).
    - _Requirements: 4.1, 4.3, 4.5, 5.11, 6.2, 7.5, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.6 Polish answers from the second real-site run
    - Find icon-only search controls: a button or link whose icon, class, id, `aria-controls`, or form role says search (for example a magnifier `svg` with no text) gets the label "Search" in the outline, so BBC's search control can be named.
    - Give the "look at the top right" hint only when the outline shows a header or navigation area that could hold the item; otherwise say only that the page doesn't show it.
    - The reading-grade rewrite must keep the meaning: the rewrite prompt repeats the original answer and forbids new facts; reject a rewrite that names a different purpose or a different target than the original, and keep the original within the tolerance instead.
    - For pay questions on pages with only a donation or support link, say there is nothing to pay and name the link as optional.
    - Re-run `npm run check:real-sites` expectations: add BBC search (`/search/i`), and expect no "top right" hint on gov.uk sign-in.
    - _Requirements: 4.3, 5.11, 6.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.7 Stop made-up answers and lost targets
    - Add an `evidence` field to the question answer schema: a short quote (at most 12 words) copied from the Page_Outline that supports the answer, or an empty string when the answer is "I can't find that on this page." The answer check rejects an answer with a factual claim and no evidence, or whose evidence is not found in the outline (ignoring case and spaces). Rejected answers go to the next provider and then the "I can't find that on this page" fallback.
    - When an answer quotes a label that matches exactly one control label in the outline, set the `target` from that control, even if the model left `target` empty.
    - No rewrite for purpose answers: when the grade is within AI_GRADE_TOLERANCE, keep the original; rewrite only answers above it, and reject rewrites that lose a quoted label or key noun from the original.
    - Look at BBC's real search markup (open https://www.bbc.co.uk/news in Playwright and print the search control's outer HTML, nothing else) and make the outline find it.
    - Add the gov.uk payment case ("Where do I pay?" on the passport page must not claim card payment) and the Booking sign-in target case to `tools/real-sites.txt` expectations.
    - _Requirements: 4.3, 5.11, 6.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.8 Make the evidence check fair, and never show an error for a rejected answer
    - `tools/check-real-sites.ts` prints the evidence text of every answer rejected by the evidence check, and the nearest matching outline text, so the cause is visible.
    - Match evidence more fairly: ignore case, punctuation, quotation marks, ellipses, and extra spaces, and accept a quote that comes from any outline text (title, headings, button and link labels, field labels, body text).
    - When the evidence check rejects an answer, retry the same provider once with the reason ("Copy the quote exactly from the page outline, or leave it empty and say you can't find it."), inside the time limits. If the retry also fails the check, the Ghost shows "I can't find that on this page." and never shows an error for a rejected answer.
    - Fix the `real-sites.txt` line parser so patterns may contain `|` (for example split on a tab or `" | "` with spaces only, or put the pattern last), and make BBC search accept `/search|menu/i`.
    - Unit-test the fairer match, the retry, and the plain fallback sentence.
    - _Requirements: 4.3, 5.11, 6.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.9 Fix the four problems from the third evidence run
    - Evidence length: a quote of more than 12 words that really appears in the outline is accepted. Shorten it to its first 12 words before checking, instead of rejecting it. The BBC title case (18 words, found in the outline) must pass.
    - Evidence wording: the instructions say that a quote is words copied from the page, never field names or keys of the outline (such as `required`, `label`, `type`). For "Is there anything I must fill in?", the evidence is a field label from the outline, or the quote is empty and the answer says nothing needs filling in. Reject evidence that looks like JSON (quotes, colons, braces), and retry as in 23.8.
    - Reading grade: if a question answer passes every other check, but its grade is above AI_GRADE_TOLERANCE after the rewrite, keep it when the grade is at most 13, with the "Gemini's words are a bit hard, but I kept them." note, and show "I can't find that on this page." only above 13. A reading-grade rejection never shows as an error.
    - Slow or busy Gemini: when every Gemini try times out or is busy for a question, the bubble says "Gemini is slow right now. You can ask again." (plain, no error codes), and the Local_Fallback sentence about turning an AI on shows only when no AI is chosen. The evidence retry is skipped when less than 6 seconds of the time remain.
    - Unit-test each case, including the 18-word title quote, JSON-looking evidence, a grade-11 answer being kept, and the slow-Gemini sentence.
    - _Requirements: 4.3, 4.6, 5.11, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 23.10 Make a busy Gemini cost seconds, not the whole time limit
    - Hedged requests in `src/helper/cloud-run.ts`: start the first model; if it hasn't answered after CLOUD_HEDGE_MS (about 2 s), start the next model in parallel (and a third after another CLOUD_HEDGE_MS), take the first answer that passes the checks, and abort the rest. A 429 or 5xx from one model starts the next one at once. Keep the limit of 3 requests in flight, and the CLOUD_TIMEOUT_MS total.
    - Extend CLOUD_BACKUP_MODEL_IDS with other current stable Flash and Flash-Lite models from https://aistudio.google.com/docs/models (for example `gemini-3.1-flash-lite`), after checking each id against the page, with the date in a comment.
    - A short-lived answer cache in the service worker (in memory, up to 20 entries, 10 minutes, keyed by Page_Key plus the normalized question or task, cleared on tab close): a repeated question gets the same answer at once. Never store field values (the outline has none) and never use the cache across Page_Keys. Document it in design.md's Helper section.
    - When no Gemini model answers, a question shows "Gemini is busy right now. Ask again in a minute." with the question kept in the box, and does not show the simple-rules template as if it were an answer. The Page_Summary and Show_Me_Mode steps keep using the simple rules as before, with the "Answered with simple rules" label.
    - Unit-test: a slow first model with a fast second (the second answers first and the first is aborted), all busy (the busy sentence), the cache hit and its limits, and that no more than 3 requests run at once. `tools/check-gemini.ts` prints each model's result when tried together.
    - _Requirements: 7.5, 7.14_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 24. Fixes from the first real use on lemonde.fr

  - [x] 24.1 Play the Gemini voice from the offscreen document, and read each text once
    - Chrome's autoplay rule blocks Web Audio in a page until the User clicks it, and the Alt+Shift+H shortcut isn't a page click, so after a shortcut the natural voice is blocked and the local voice reads; after a click the natural voice works. Move playback of the Gemini audio into the offscreen document (add the `AUDIO_PLAYBACK` reason to `ensureOffscreen()`), with the content script asking the service worker to play and stop.
    - Read each text once: wait for the natural voice (up to the existing 4 s) before falling back to the local voice, and never start the local voice if the natural one is about to play. Stop and cancel exactly as today (close, pagehide, new text, setting off, stop button, Esc).
    - The voice never reads status notes: the "Answered by" line, "Gemini is busy…" reasons, and the slow or busy sentence for a failed AI are shown, not spoken.
    - Unit-test: the shortcut path plays through the offscreen document; no double reading; the notes are skipped; the fallback on error.
    - _Requirements: 12.1, 12.2, 12.4, 12.5_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.2 Don't describe a banner or box that the User can't see
    - On https://www.lemonde.fr/ the summary talked about a box in front of the page when nothing was visible. Probe the real page (Playwright, headless, print only the markup of dialog-like and consent elements, their size, position, opacity, `visibility`, `aria-hidden`, `inert`, and whether they are in the viewport; no clicks) with `tools/probe-markup.ts`, find why a hidden consent element counted, and fix the visibility test in the outline and the Local_Fallback's cookie and dialog rules. A dialog or banner counts only when it is rendered, at least partly in the viewport, not fully transparent, not `aria-hidden`, not `inert`, and not zero-sized.
    - Gemini is told, in the outline, which dialogs are visible, and the Local_Fallback says nothing about a box that isn't visible.
    - Add a fixture that models the Le Monde case and unit-test it. Add Le Monde to `tools/real-sites.txt` with an expectation that "What is this page for?" doesn't mention cookies when no banner is visible.
    - _Requirements: 4.3, 5.11, 6.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.3 Make the AI on this computer testable, and say exactly what is missing
    - The user's Chrome shows no model status at `chrome://on-device-internals`. On the settings page's AI helper section, show a diagnosis: the Chrome version, whether `LanguageModel` exists, the `availability()` result, the free-disk and hardware needs from Chrome's Prompt API documentation (https://developer.chrome.com/docs/ai/prompt-api), and one next step in plain words: update Chrome, turn on the flags (`chrome://flags/#optimization-guide-on-device-model` and `chrome://flags/#prompt-api-for-gemini-nano`, then restart Chrome) when `LanguageModel` is missing, press "Download the AI", or "can't run on this computer" with the reason.
    - Check Chrome's current documentation for the Prompt API in extensions (Chrome 138 and later) and whether the offscreen document or the service worker can use it; make the on-device provider work in whichever context the real Chrome allows, and keep the other as a fallback.
    - Make "Try just the AI on this computer" run a real prompt when the model is ready and report the time and the answer.
    - Unit-test each diagnosis message with fakes.
    - _Requirements: 7.1, 7.8, 7.9, 7.10, 7.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.4 Make the Gemini voice play after the keyboard shortcut, with a button that shows why it fails
    - After 24.1 the user hears only the computer's robotic voice, so the Gemini voice fails or is too slow in the offscreen document. Add a "Try the voice" button in the settings page (next to "Read my words out loud") that asks Gemini for a short sentence, plays it through the same offscreen path, and shows each step's result in plain words: the speech request (status and time), the offscreen document (created or not, the reasons), the playback (started, ended, or the browser's error name and message), and the sound level seen.
    - Play the audio with an `<audio>` element from a WAV Blob (keep Google's WAV header instead of stripping it) in the offscreen document, which is the playback path Chrome documents for `AUDIO_PLAYBACK`, and call `play()` after a `canplay`. Keep Web Audio only as a fallback, with `AudioContext.resume()`.
    - The speaker reports why the natural voice failed to a debug field the settings page can read (last failure reason and time), and the local voice is used only after that.
    - Keep the 4 second wait, but start the speech request as soon as the answer text is known, and show the answer text first, so a slow voice never delays the text.
    - Unit-test the steps' reporting and the WAV Blob path with fakes.
    - _Requirements: 12.1, 12.2, 12.4_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.5 Say the truth about "unavailable", and try the local AI the way people get it working
    - `availability()` returning `unavailable` doesn't tell why, so the settings page must not claim a disk or graphics cause. Call `availability()` both with and without the expected input and output languages (en), show both results under "Details", and use the one that is not `unavailable` if they differ (pass the same options to `create()` and `prompt()` in the provider).
    - For `unavailable`, show plain steps: "Chrome says it can't run the AI here. That may be wrong for your computer." Then: turn on the two flags (`chrome://flags/#optimization-guide-on-device-model` set to "Enabled BypassPerfRequirement", and `chrome://flags/#prompt-api-for-gemini-nano` set to "Enabled"), restart Chrome, open `chrome://components`, press "Check for update" on "Optimization Guide On Device Model", and press "Check again" here. Check the names and the steps against Chrome's current docs and the Chrome built-in AI debugging page, and update `docs/on-device-ai.md`.
    - Copy buttons for the two flag addresses (clipboard) and a "Check again" button; the page still says the hardware needs, but as "Chrome's stated needs", not as the cause.
    - Unit-test the messages for both outcomes.
    - _Requirements: 7.1, 7.8, 7.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.6 Use Gemini's voice for everything when Gemini is chosen, and never fall back to the robotic voice unless asked
    - The user still hears the computer's robotic voice. Today only answers and summaries use the natural voice (`answer` flag in `src/ui/natural-speaker.ts`); every other text (the waiting message, the offer, notices) and every failure goes to the local voice. Change the rule: with Gemini chosen and "Read my words out loud" on, every spoken text uses Gemini's voice, except the waiting message and "Still working on it.", which are not spoken at all.
    - Keep generated audio for fixed sentences (the offer, notices) in memory in the service worker (up to 30 clips) so they play at once after the first time, and ask for the first clip while the text is shown.
    - New setting "If Gemini's voice can't play, use the computer's voice" (`localVoiceFallback`, default off, in the settings page next to "Read my words out loud"). With it off, a failed natural voice means silence, the text stays on screen, and the failure reason is recorded for the "Try the voice" result. With it on, the local voice reads once, as now. Without Gemini chosen, the local voice works as before.
    - Unit-test the new rules and the clip cache.
    - _Requirements: 12.1, 12.2, 12.4, 12.5, 13.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.7 Explain the Chrome flag steps in plain words
    - The settings page text "Copy the first flag … and set it to Enabled BypassPerfRequirement" confused the user ("do I enable an address bar?"). Rewrite the steps for a person who has never seen `chrome://flags`: say what a flag is in one sentence ("a hidden Chrome setting"); then numbered steps: "Click 'Copy it'. Open a new tab. Click the address bar at the top of Chrome, paste, and press Enter. A page of settings opens. The setting we want is at the top. On its right is a menu that says 'Default'. Choose 'Enabled BypassPerfRequirement'. Do the same for the second address and choose 'Enabled'. Click the blue 'Relaunch' button at the bottom."
    - Keep every sentence at grade 7 or lower, with the menu names in quotes. Show the steps in a `<details>` section named "Show me how", open when the status is "unavailable".
    - Update `docs/on-device-ai.md` and the Built_In_Text checks, and unit-test the steps.
    - _Requirements: 7.13, 13.1, 14.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.8 Make the sound page answer the service worker, and always show "Try the voice"
    - The user's real "Try the voice" result: Google answered HTTP 200 in 1,887 ms with 201 KB of audio, and the offscreen document opened with the reasons WORKERS, USER_MEDIA, BLOBS, AUDIO_PLAYBACK, but `play-audio` got no reply ("the sound page did not answer"). In `src/offscreen/index.ts`, `fromServiceWorker()` requires `sender.url` to equal the service worker's URL; for a message from a service worker Chrome may leave `url` out or set it differently, so the message is ignored. The same check guards `record-start` and `record-stop`.
    - Accept messages from any extension context without a tab (`sender.id === chrome.runtime.id` and no `sender.tab`, with `sender.origin` or `sender.url`, when present, on the extension's own origin), for `play-audio`, `stop-audio`, `record-start`, and `record-stop`.
    - Add a ready handshake: the offscreen document sends `offscreen-ready` once its listener is registered, and the service worker waits for it (up to 2 s) after creating the document; and retry a send once after 300 ms on a "Receiving end does not exist" error. Record Chrome's exact error text (`chrome.runtime.lastError` or the rejection message) in the voice trace, so "Try the voice" shows it.
    - Show the "Try the voice" button always, disabled with a short plain note when Gemini isn't chosen or no key is saved.
    - Unit-test the new sender rule (service worker sender without `url` accepted; content-script sender refused), the handshake and retry, and the error text in the trace.
    - _Requirements: 12.1, 12.2, 2.7, 12.9_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.9 Let the User ask a question during the steps, and go back to the steps
    - The user, on a webmail page in Show_Me_Mode, wanted to ask "Can I create an account here?" but the step bubble showed only "Ask someone I trust". In `src/ui/bubble.ts`, the `step` case has no `askBox()`. Add the "Ask me" box (and the microphone button when allowed) to every step, keeping "Next step", "Stop", and the close button.
    - Asking during the steps pauses Show_Me_Mode: the answer shows (with its own Spotlight target if it has one), plus a "Back to the steps" button that returns to the same step, with the step's Spotlight drawn again. Esc and close still end everything.
    - The question history from task 23.1 carries across the steps until the bubble closes.
    - Unit-test: the box shows on a step; asking pauses the steps; "Back to the steps" returns to the same step and Spotlight; close ends both. Keep Property 7 and the Built_In_Text test passing, and follow the accessibility steering (focus returns to the step's "Next step" button after "Back to the steps").
    - _Requirements: 5.1, 5.3, 5.9, 4.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.10 Show both kinds of help on every bubble, with clear labels
    - The user saw either "Ask me" or "Ask someone I trust", depending on the bubble. Every bubble that offers help (summary, step, answer, notice, Summon) shows both, side by side: the question box labelled "Ask the Ghost" (with "Send" and the microphone when allowed) and the "Ask someone I trust" button.
    - Rename "Back to the steps" to name the step it returns to: "Back to: <the step's instruction, shortened to about 8 words>" (for example "Back to: Type your email address"), with the full instruction as its accessible description.
    - Update the Built_In_Text checks, the keyboard order (question box, Send, Ask someone I trust, then the step buttons), and the unit tests.
    - _Requirements: 9.1, 9.2, 4.1, 5.3, 14.2, 14.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 24.11 Don't move on when the page shows an error for the step's box
    - The user typed an email address in a sign-up page; the page then said "not available", but the Ghost moved on to the password step. Step_Completion must wait ERROR_SETTLE_MS after the `change` or `focusout`, and stay on the step when the Target_Element or its form now shows a Form_Error (the outline's error rule: `aria-invalid="true"`, an error element linked by `aria-describedby`, or a Form_Error next to the field).
    - When it stays, the bubble quotes the page's error ("The page says: "<error text>"") and gives one plain next step. With Gemini or the on-device AI on, ask it to explain the error in one or two Plain_Language sentences (a question with the error text and the outline, through the existing question flow, with evidence); without an AI, use a short fixed hint ("Change what you typed, then try again.").
    - When the error goes away (the field is changed and the error is gone after ERROR_SETTLE_MS), the step completes as usual.
    - Unit-test: no move on with an error; the quote and hint; the AI explanation request; moving on once the error is gone. Keep Property 7 passing (the Ghost never types or clicks).
    - _Requirements: 1.3, 5.6, 5.7, 4.5, 6.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 25. Record a video of every feature

  - [x] 25.1 Record the feature tour with Playwright and ffmpeg
    - Add `tools/record-demo.ts` (`npm run record:demo`): it builds the extension, starts the fixture and scam-page servers, opens Playwright Chromium with the extension and `recordVideo` at 1280×720, plays scripted scenes on the local fixture pages, and joins the clips with ffmpeg into `demo/kindly-ghost-demo.mp4` (with `demo/` in `.gitignore`).
    - Scenes, each opened by a short title card (a local HTML page in calm colors, 3 s): the government form (an offer after two empty submits, accept, the Page_Summary, Show_Me_Mode with the Spotlight, a page error that the Ghost quotes, "Ask the Ghost" during a step with the Spotlight on the answer, "Back to: …", the end message); the cookie wall and login (the decline-cookies step and the password Safety_Note); the checkout (the card Safety_Note); the anti-nag rules (Esc dismisses the offer, then no new offer during the cooldown, then Quiet mode); the lookalike site `paypa1.com` (the warning card, then "Ask someone I trust" and its preview); the fake tech-support page (the warning); the real brand host (no warning); and the settings page (AI helper, "Try the helper", trusted websites, contacts).
    - Gemini: use the real Gemini API when `GEMINI_API_KEY` is set in the environment (saved into the test profile only, never logged), and otherwise the local Gemini stub with fixed answers. A title card says which one was used. Summon through the service worker, since Playwright can't press Chrome's own shortcut.
    - Slow the actions down so a viewer can follow (pauses of 1.5 to 3 s, typing at a human pace), and highlight the mouse position with a small dot injected into the page as `aria-hidden` and outside the Ghost_UI. The video has no sound, which a title card says.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 26. Fix the bubble layout and finish the demo video

  - [x] 26.1 Keep the step text visible in the bubble
    - Stills from the recorded demo show the bubble's first line half hidden at the top (checkout card step) and its "Send" and "Ask someone I trust" buttons cut at the bottom ("Ask the Ghost" step). The bubble scrolls inside a height cap (MAX_COVER_FRACTION) and the added question box and two help buttons take much of it.
    - Pin the main text (the step instruction or answer, its note and "Answered by" line) at the top of the bubble so it never scrolls out of view; only the lower part (question box, help buttons, step buttons) scrolls if needed. Scroll the bubble to the top when new content shows.
    - Make the lower part smaller: put the question box, "Send", the microphone, and "Ask someone I trust" in a compact row or two rows, and keep the step buttons ("Next step", "Stop", close) in one row. Never use `overflow: hidden` on text. At Text_Size 200% and a 320 px window the bubble still scrolls inside with the main text first.
    - Add a Playwright check at 1280×720, with the checkout and government-form fixtures and a long step, that the first text line and the last button are both fully inside the viewport and the bubble's main text is not clipped. Update the axe scan if it breaks. Keep the keyboard order from task 24.10.
    - _Requirements: 14.6, 14.2, 8.12_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the one check above); keep each test file short.

  - [x] 26.2 Rework the video scenes: under 3 minutes, clear captions, a real-brand page that makes sense
    - Cut the video to about 2 minutes 40 seconds: shorter pauses (1 to 2 s), 2-second title cards, and merge "Cookie wall and login" with "Checkout" into one scene on one fixture each, keeping the decline-cookies step, the password Safety_Note, and the card Safety_Note visible for long enough to read.
    - Add on-screen captions at the bottom of every scene (an `aria-hidden` bar outside the Ghost_UI, white text on dark, one plain sentence, matching the narration script from 26.3).
    - Replace the "real PayPal" scene's page with a neutral, believable login page (a new fixture `tests/scam-pages/real-brand-login.html` that carries no scam wording: "Log in to PayPal", email and password, a "Log In" button), served under `www.paypal.com`, and show the Ghost staying quiet on it for about 3 seconds, with the caption "A real address. No warning."
    - Make sure each scene's last still shows its key result: the cookie decline step and the password note; the card note; the error quote; the answer with the Spotlight on the postcode box; the warning card. Save a still at the end of each scene's key moment, and check each by eye.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 26.3 Record with live Gemini and a narration in Gemini's voice
    - Add `--live` to `npm run record:demo`: with `GEMINI_API_KEY` set, use the real Gemini for the answers (as the extension does, through its own settings), and record each scene's real answer. Never log or save the key, and never put it in the repository or in the video.
    - Add a narration script (`demo/narration.json`, one or two short plain sentences per scene, grade 7 or lower, under 25 words each). With the key, generate each scene's narration with the same Gemini speech model and voice as the extension (`gemini-3.8-flash-lite-tts`, "Sulafat", from `src/shared/constants.ts`), cache the WAV files in `demo/narration/` so a re-run doesn't call the API again, and mix them into the scene at the right times with ffmpeg. If a narration is longer than its scene, hold the last frame (ffmpeg `tpad`) so no sentence is cut. Without a key, produce the silent video with the captions, and still write the script and an SRT file.
    - The final video stays under 3 minutes in both modes (the narration may lengthen scenes a little; keep the total under 2 minutes 55 seconds, and report the length).
    - Print the length, file size, and a still per scene. Don't call the API for anything except the live answers and the narration.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 26.4 Let the bubble grow before it scrolls, and make the recording's stand-in answer summaries and steps
    - Stills from the reworked demo show half-cut lines in the Page_Summary (the Safety_Note line behind the "Ask the Ghost" label), the page-error explanation (a hidden line), and the "Ask someone I trust" preview ("Copy the message" cut, send links not visible). The bubble covers about 16% of a 1280×720 viewport while MAX_COVER_FRACTION allows 50%, so its height cap is far tighter than needed.
    - Compute the bubble's maximum height from the cover limit: (MAX_COVER_FRACTION × viewport area − the Ghost's area) ÷ the bubble's width, bounded to 90% of the viewport height. The main part takes the room it needs. Only above that cap does the bubble scroll (the lower part first), with a visible scrollbar so it's clear there is more, and no scroll area ever ends in the middle of a line at rest (scroll to the top when content changes).
    - The Message_Preview shows all of the message, "Copy the message", and the send links without cutting, in the same layout.
    - Extend `tests/e2e/bubble-layout.spec.ts` with the summary, an answer with an error explanation, and the message preview, at 1280×720 and at 1024×600: no line of text or button is partly clipped (each is fully inside its scroll area's visible region, or its scroll area shows a scrollbar and starts at the top).
    - In the recording tool's stub mode, the Gemini stub also answers the Page_Summary and Guidance_Steps tasks with plain, accurate answers for the government form, sign-up, checkout, and cookie-and-login fixtures (written as a Gemini answer would be, passing the answer checks with evidence), so the first scene doesn't show the simple-rules text. Re-record and check the stills by eye.
    - _Requirements: 14.6, 8.12, 9.2, 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

- [x] 27. Everyday usability and new kinds of help

  - [x] 27.1 Add a small Ghost button in the page corner
    - Add the setting `cornerGhost` (`'bottom-right'`, `'bottom-left'`, or `'off'`, default `'bottom-right'`) to settings and TabSettings (a flag), with a labelled radio group on the settings page ("Ghost button on the page").
    - In the overlay, add a real `<button>` of about 3em with a still Ghost sprite (no animation, no glow) and the accessible name "Ask the Ghost for help". Fix it in the chosen corner with a 16 px margin, and set `pointer-events: auto` only on the button. It never takes focus by itself, is the last Tab stop of the overlay, and scales with Text_Size.
    - A click does what a toolbar Summon does (source `button`, resets the Governor like a Summon) and moves focus into the bubble. Hide the button while a bubble, an offer, or a warning card is shown, in full screen, and when printing. It stays shown in Quiet_Mode, since the User asked for it.
    - Unit-test the visibility rules, the Summon on click, and the setting; add the button to the axe scan and the keyboard test.
    - _Requirements: 3.6, 2.8, 14.2, 14.3, 14.7_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the axe scan and keyboard test above); keep each test file short.

  - [x] 27.2 Split the settings page into Simple and Advanced
    - Simple, always shown: Text size, "Read my words out loud" (and "Talk to me"), "Who to ask for help", Quiet mode, "Ghost button on the page", and "Websites you trust".
    - Advanced, in a closed `<details>` named "More settings": Offers each hour, the two waits, the AI helper section (choice, key, on-device diagnosis and flags, test buttons), "Try the voice", and "If Gemini's voice can't play, use the computer's voice".
    - Keep every element id and test working, or update the tests. Keep plain headings on the sections.
    - Make the axe scan cover both parts with the details open.
    - _Requirements: 13.1, 14.2, 14.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.3 Add a first-run welcome
    - On first install (not on update), open the settings page in a new tab with a welcome panel on top, shown one step at a time with "Step 2 of 5", "Next", "Back", and "Skip". The steps: (1) the Ghost introduces itself; (2) choose Text size, with a live sample; (3) "Read my words out loud" with a "Hear a sample" button; (4) "Who should I ask for help?" (name, email, phone); (5) "Pick my helper": Gemini online (a key box and the link to get a key) or simple rules only.
    - Each step saves through `validateSetting()`. A final "Try me" step says to open a website and click the Ghost in the corner.
    - Store `welcomeDone`, and add a "Show the welcome again" link on the settings page. Add no new permission.
    - Write the text at grade 7 or lower in `src/panel/text.ts`, and keep it friendly to the keyboard and screen readers.
    - Unit-test each step, skipping, saving, and not reopening on update.
    - _Requirements: 13.1, 13.5, 14.2, 7.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.4 Add an "Is this safe?" check
    - Add a button "Is this safe?" beside the question box on help bubbles, and a second entry in the corner Ghost's bubble. Add a new HelpTask `safety` with the schema `{ verdict, summary, signs: [{ sign, evidence }] }`: the verdict is one of looks-ok, be-careful, looks-like-a-scam, or not-sure; up to 3 signs; the summary has at most 3 sentences and 40 words; every `evidence` quote must be found in the Page_Outline, as in task 23.7.
    - The prompt gives the model the host, the lookalike-check result, the tech-support score, and the list of warning signs (urgent deadlines; payment by gift card, crypto, or transfer; requests for passwords, codes, or PINs; unexpected fees or prizes; a name that doesn't match the address; remote-access software). Use a larger main-text excerpt (up to 4,000 characters) for this task, so an open email's text is included.
    - Follow the Scam_Warning wording rules: likelihood words only ("might", "looks like"), never "This is a scam", and always what to do next, with the "Ask someone I trust" button beside the answer. The Ghost never blocks or acts.
    - Without an AI, answer from the existing detectors only and say plainly: "I found no known warning signs, but that doesn't mean it's safe."
    - Add a fake webmail page with a scam message to `tests/scam-pages/scam-email.html`. Add the request builder to Property 5, and the wording rule to a unit test.
    - _Requirements: 8.9, 8.10, 6.4, 7.5, 9.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the one fake page above); keep each test file short.

  - [x] 27.5 Add "Ask the Ghost about this" for selected text
    - Add a context-menu item on selected text (permission `contextMenus`; update the manifest test and the README privacy notes) and a keyboard command `explain-selection` (Alt+Shift+E).
    - Both open the bubble with the selected text (at most 1,500 characters, through `redactNumbers()`) as quoted data, and ask "What does this mean?".
    - Add a `selection` field to the question request, with the same evidence rule. The answer explains in plain words (at most 3 sentences).
    - Send only the selection and the page's Page_Outline to Gemini, and only when the User chooses this, with Gemini on. Without an AI, the bubble says that an AI is needed.
    - Unit-test the menu and command wiring with fakes, the redaction, and the request builder (Property 5).
    - _Requirements: 4.1, 6.2, 6.4, 14.2_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.6 Add a "My details" copy card
    - Add a "My details (kept on this computer)" section in Simple settings: full name, street address, town or city, postcode, phone, and email. Store them only in `chrome.storage.local`, never in TabSettings, the Page_Outline, any model request, or any message except a reply to a request from the User's own step. Validate lengths, and reuse the phone and email rules.
    - On a step whose Target_Element matches a saved detail (by `autocomplete` token, `type`, or label as whole words), show "Your postcode: SW1A 1AA" in the bubble with a "Copy it" button and the message "Copied it." The Ghost never types or sets a value.
    - Card, ID, password, and one-time-code fields never match.
    - Add a privacy test (Property 5): set markers in every detail and check that none appears in any outline, help request, question request, or cloud request builder. Property 7 stays passing.
    - _Requirements: 6.1, 5.15, 5.16, 13.1_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.7 Give the Ghost moods, and a clearer microphone button
    - Wire the sprite states: `think` while waiting, `wave` when an offer first shows and on a Summon, `point-*` during steps, `happy` at the end of Show_Me_Mode and when a page error is fixed, and `careful` with a Scam_Warning.
    - Show still frames with reduced motion. Motion stops within 5 seconds, with no flashing or shaking.
    - Make the microphone button at least 44 px, with an inline SVG icon (`aria-hidden`) and the visible label "Talk to the Ghost". The listening state says "I'm listening" and shows a stop button.
    - Unit-test the state mapping and reduced motion; add the button to the axe scan.
    - _Requirements: 2.9, 14.7, 14.9, 2.7_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the axe scan above); keep each test file short.

  - [x] 27.8 Add three rule-based scam warnings
    - Add three `ScamRule` modules in `src/scam/stretch/`: a request to pay with gift cards, cryptocurrency, or a transfer to a person (naming the method); a request to read out or send a one-time code or PIN to someone ("Your bank will never ask you for this code."); and pressure language ("act now", "account suspended", "you've won") that counts only together with a payment or password request.
    - Each shows a Scam_Warning card with likelihood wording, at most 3 sentences and 25 words, naming what looks unsafe and what to do, even in Quiet_Mode.
    - Write a property test for the wording of every warning text (likelihood words, the limits, an action sentence, no all-capital words, no exclamation marks). Add fixtures for a normal checkout and a bank login that must stay quiet, and a gift-card scam page that must warn.
    - Feed the rules' results into "Is this safe?" (task 27.4).
    - _Requirements: 11.2, 11.4, 11.5, 11.9, 8.9, 8.10_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.9 Update the README and the Kiro write-up
    - `README.md` and `docs/kiro-writeup.md` still say "no cloud model". Describe what is built now: the Gemini online and on-device choice (and the privacy trade-off of a free key), voice questions and the natural voice, "Is this safe?", "Ask the Ghost about this", "My details", the corner button, the welcome, and the scam checks.
    - Describe the real-address and real-site checks with their numbers, and the commands `npm run record:demo`, `check:addresses`, `check:real-sites`, and `check:gemini`. Note the Chrome version and hardware limits of the on-device AI honestly.
    - Add the Kiro story: the spec cut from 123 tasks to a plan, steering, hooks, property tests, the MCP replay, and what the real-site runs found.
    - Keep "Kindly Ghost" as the only name and no Microsoft_Mark, and keep the project-story test passing.
    - _Requirements: 15.4, 15.7, 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 27.10 Add the new features to the demo video
    - In `tools/record-demo.ts` and `demo/narration.json`, add short scenes: the corner button opening the Ghost; "Is this safe?" on the fake webmail scam message (the verdict and the signs); "My details" on the government form (Copy it, with the viewer pasting by their own hand); and "Ask the Ghost about this" on selected text. The Ghost's moods are visible throughout.
    - Keep the video under 2 minutes 55 seconds with narration. Shorten the earlier scenes' pauses and drop the settings scene's slow scroll if needed.
    - Update the stub mode's recorded answers for the new tasks, run the stand-in recording, and check a still from each new scene by eye.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 28. Intro and real-website scenes for the demo video

  - [x] 28.1 Add an intro about the project, "Real website" and "Test page" labels, and re-time the video
    - Add three intro slides at the start (local HTML slides in `tools/`, calm dark-blue style like the title cards, the Ghost sprite shown, large plain text, each with a caption and a narration entry): (1) the problem: Margaret is 72 and a website form has her stuck; websites get harder, and scams look more real; (2) what it is: Kindly Ghost is a Chrome extension; it notices when you are stuck, offers help once and calmly, explains the page in plain words, and points at what to do; it never clicks or types for you; (3) the promises: strict limits on interruptions (a few offers an hour, a pause after "no", quiet while you type, Quiet mode), warnings about fake sites, "Ask someone I trust", and the choice of Gemini online or the AI on your own computer.
    - Narration is plain and truthful, with no statistics, no brand names of old software helpers (say "an old software helper"), no exclamation marks, grade 7 or lower, under 25 words per entry. Add a short closing slide at the end: "Built with Kiro and Gemini" and the project name.
    - Add a small label to every scene's caption area: "Test page" for local fixtures and "Real website: <host>" for real sites.
    - Re-time so the narrated video stays at or under 2 minutes 55 seconds (175 s) with the new intro and closing slide and room for the real-website scenes of task 28.2 (about 30 s): set a time budget per scene in `tools/record-demo.ts` (a table the tool prints), cut pauses to 1 to 2 s, merge "A fake tech-support alert" and "The real PayPal" into one 8 s "Warnings" scene, make "No nagging", "My details", and "Ask the Ghost about this" about 8 s each, and keep each key moment on screen at least 3 s. Don't drop a feature. Print the budget and the final lengths.
    - Unit-test the budget (the table sums to at most the limit, with the real-website scenes included), the label text, and the slides' narration (grade, length, no exclamation marks, no brand names of old helpers).
    - _Requirements: 16.13, 15.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 28.2 Add real-website scenes
    - Add a `--real-sites` option (also on with `--live`) to `npm run record:demo` that records three short scenes on ordinary public sites in Playwright Chromium, with the extension: gov.uk passport page (`https://www.gov.uk/apply-renew-passport`): the Ghost's summary, then "Where do I start?" with the Spotlight on "Start now"; bbc.co.uk/news: "Where do I sign in?" with the Spotlight on "Sign In"; amazon.co.uk: "How do I search?" with the Spotlight on the search box, then "Is this safe?" with a calm verdict (any verdict is recorded; the key-moment check only needs a verdict to show). About 10 s each, the "Real website: <host>" label, a caption and a narration entry each.
    - Never click anything on these sites except what a person would (the pointer moves to the Ghost's own buttons); never type into their forms; never sign in; never log anything from them. Before each scene, in a separate unrecorded tab of the same browser context, deal with the consent banner as a person would ("Reject all" or the site's equivalent, tolerant of its absence), so the recorded scene isn't covered.
    - Allow 30 s for the page and 25 s for Gemini's answer; retry a scene up to 2 times with a fresh page, as the live mode does; if a real site is unreachable or blocks the browser, skip that scene with a clear printed warning and keep the rest.
    - Without a key, `--real-sites` records the scenes with a plain stand-in that answers "I can't find that on this page." for every question so the flow and timing can be checked; the output says so in a title card and the printed report. The user re-runs with `--live` for real answers.
    - Check a still from each real-website scene by eye; list any scene that failed or was skipped.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 29. Make the demo video fail loudly

  - [x] 29.1 Stop the video from going out silent or too long
    - Files: `tools/record-demo.ts`, `tools/demo-narration.ts`, and the demo section of `README.md`.
    - Evidence: a real run of `npm run record:demo -- --live --narrate --real-sites` made `demo/kindly-ghost-demo.mp4` of 197.1 s. The limit is 175 s, and requirement 16.13 says under 180 s. The speech cache holds audio only for scenes 0 to 10, 12, and 13. The scenes "A fake PayPal", "Settings", the three real-website scenes, and "Closing" got no narration and no caption, so the last 42 s are silent. `makeNarration()` only logs "No narration for ..." and carries on, so the video looked fine but had no sound for those scenes.
    - Missing audio stops the run: with `--narrate`, if any scene that has a line in `demo/narration.json` gets no audio, print one plain summary that lists the scene names and the reason (for example "Gemini speech: HTTP 429, try again later; the audio made so far is kept, so run the same command again to finish"). Do not write or overwrite `demo/kindly-ghost-demo.mp4` or the `.srt` file, and exit with a non-zero code. A new flag `--allow-silent` keeps the old behaviour: the video is written, and the warning is printed at the end of the run, not in the middle.
    - Retry speech more patiently: after the 3 retries, wait, then try each scene that still lacks audio one more time at the end of the run. A 429 whose message mentions a daily or per-day quota gives the plain message "Gemini's speech limit for today is used up. Run the same command again later; nothing already made is lost." Audio already in the cache is kept and reused.
    - Report the length at the end of every run: print the total length, and print each scene's start time and whether it has audio. If the total is over 175 s with `--narrate`, or over 180 s in any mode, print a warning. With `--narrate`, a total over 175 s also exits non-zero without overwriting the final video, unless the new flag `--allow-long` is given. `--allow-long` is separate from `--allow-silent`; each flag lifts only its own check.
    - Keep the key private: never print or store the API key, and use the existing `out` logger for all new messages.
    - Add a pure function in `tools/demo-narration.ts` that takes the scenes (name, whether it has a narration line, whether it has audio), the total length, and the flags, and returns which scenes lack audio, the reason text, and whether the run should stop. Unit-test it with fakes: all scenes have audio; one scene lacks audio; a scene without a narration line is not counted; `--allow-silent`; a daily-quota 429; a total of 175 s, 175.1 s, and 180.1 s, with and without `--allow-long`. Do not call the real Gemini API in any test; use a fake speech function for the retry and end-of-run retry.
    - Investigate, read only first, then fix if found: a still-slide scene may hold its last frame longer than its budget when the narration is long. Check `planScenes()` in `tools/demo-narration.ts` so that a slide's hold never exceeds its narration length plus 1 s, and add a unit test for a long narration, a short narration, and a scene with no narration.
    - Update the demo section of `README.md` with one short line on `--narrate`, `--allow-silent`, and `--allow-long`, and what each does when speech or length goes wrong.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

- [x] 30. Demo video: title slide, more real websites, and sound that always works

  - [x] 30.1 Open with a title slide and show more real websites
    - Files: `tools/record-demo.ts`, `tools/demo-slides.ts`, `tools/demo-real-sites.ts`, `tools/demo-budget.ts`, the narration source in `tools/demo-narration.ts` (which writes `demo/narration.json`), and the demo section of `README.md`.
    - Title slide: the video opens with a first slide that shows only the app name "Kindly Ghost", the Ghost sprite, and one short plain line, "A calm helper for the web". It stays on screen for about 4 s. Its narration is one sentence: "This is Kindly Ghost, a calm helper for the web." The slide "Margaret is 72" becomes the second slide. The title slide is also the poster and first frame of the video. All slide text passes the plain-language rules: grade 7 or lower, no exclamation marks, no all-capital words except OK, ID, and PIN, and no Microsoft marks.
    - More real websites: show at least 6 real websites in total. Today there are three: the gov.uk passport page, bbc.co.uk/news, and amazon.co.uk. Add, for example, nhs.uk (a "find a GP" page), royalmail.com (a "track a parcel" page), ageuk.org.uk, and one bank-style or shop page that is safe to open without signing in. Pick pages that load without a login and are not behind bot checks. Say in a code comment next to the list of sites that a site may change, so a scene may need a new address or a new target later. Keep the list of sites in `tools/demo-real-sites.ts`.
    - Each real-site scene keeps the rules of task 28.2: the script never clicks the site's links or buttons (the pointer moves only to the Ghost's own buttons), never types in the site's forms, never signs in, and never logs anything from the site. A site that cannot load is skipped with a plain printed warning, and the rest of the video is still made. Give each scene one narration line and one caption, with the "Real website: <host>" label.
    - Time budget: keep the whole narrated video at or under 175 s (the `checkRun` limit). Put the budget table in `tools/demo-budget.ts`, shorten the test-page scenes, and shorten each real-site scene to about 7 s. Merge or drop the weakest test-page scene if the table still does not fit. Do not drop a feature that no other scene shows. Print the table and the final lengths.
    - Unit tests (pure, no recording): the budget table adds up to at most 170 s, with the title slide and all real-site scenes included, so the plan is guarded without recording. Also test that the title slide is first, that "Margaret is 72" is second, that there are at least 6 real-site scenes, and that every new slide text and narration line passes `checkPlainLanguage()` and `findMicrosoftMarks()`.
    - Update the demo section of `README.md` to list the real sites and to say that a site may change.
    - _Requirements: 16.13, 15.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

  - [x] 30.2 Give the video sound without depending on Gemini's speech limit
    - Files: `tools/record-demo.ts`, `tools/demo-narration.ts`, and the demo section of `README.md`.
    - Evidence: the last file `demo/kindly-ghost-demo.mp4`, made with `--fake-narration`, has only a very quiet test tone (mean -34 dB, max -28.6 dB), so it sounds like no sound at all. A real `--narrate` run stopped without writing a video because some scenes got no Gemini speech (the speech limit). The user needs a finished video with a real voice.
    - Add a flag `--mac-voice`. It uses the macOS `say` command, and only when `process.platform` is `darwin`; on any other system it prints a plain message and exits. It makes audio for every scene that has no cached Gemini speech. With `--narrate --mac-voice`, the cached Gemini WAV files are used where they exist and macOS audio fills the gaps. With `--mac-voice` alone, every scene uses macOS audio.
    - Voice choice: run `say -v '?'` and pick an installed voice named Samantha, Ava, Allison, Serena, or Daniel, in that order. Premium and enhanced versions come first when listed. If none is installed, use the default voice. Convert each result to WAV, 24 kHz, mono, with ffmpeg, and cache it in `demo/narration-mac/`. Print which voice was used. Say in the demo section of `README.md` that this voice sounds less natural than Gemini's voice and can be replaced later by running again with `--narrate`.
    - Loudness: normalise every narration track in the final mix with the ffmpeg `loudnorm` filter, to about -16 LUFS with a true peak of -1.5 dB, so speech is clearly audible. Make the `--fake-narration` tone louder, about -20 dB mean, and name it clearly in the printed report as "test tone, not a voice".
    - Check the sound at the end of the run: print the mean volume of the final audio (ffmpeg `volumedetect`), and print a plain warning if it is below -30 dB mean.
    - Keep the key private: never print or store the API key, and use the existing `out` logger for all new messages. Do not call the real Gemini API in any test.
    - Unit tests with fakes, for the pure parts only: the voice choice from a `say -v '?'` listing (the name order, premium and enhanced first, the default when none is listed, a non-darwin platform), and which scenes need audio (cached Gemini audio kept, gaps filled, a scene without a narration line not counted, `--mac-voice` alone covers every scene). Also test the quiet-sound warning threshold at -30 dB. Use a fake `say` and a fake ffmpeg runner.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

- [x] 31. Review the Mac-voice demo video

  - [x] 31.1 Record the full video with real websites, watch it by eye, and fix what looks wrong
    - Files: `tools/demo-real-sites.ts` (only if a real-site scene needs a fix), other files under `tools/` only if a check below fails because of them, and the demo section of `README.md`.
    - Record: run `npm run record:demo -- --mac-voice --real-sites`. Use no Gemini key, no `--narrate`, and no `--live`. Do not call Gemini. Do not commit.
    - Check the result by looking at it, not by trusting the logs. Report each check with its number:
      - (a) Length: `ffprobe` shows at most 175 s, and under 180 s.
      - (b) Frames: use ffmpeg to make a contact sheet of one frame every 5 s plus the first frame, and view it with the image viewer. The first frame is the "Kindly Ghost" title slide. Each of the six real-website scenes shows its real site with the label "Real website: <host>" and the Ghost bubble. No scene is a frozen or blank frame for more than 6 s.
      - (c) Audio: ffmpeg `volumedetect` gives a mean above -30 dB. `silencedetect` with `noise=-40dB:d=3` finds no silence longer than 3 s. The narration of each scene starts inside its own scene: compare the `.srt` start times with the scene starts.
      - (d) Cookie banners (NHS, Nationwide) and pop-ups (Amazon location) do not cover the key part of a real-site scene. When one does, fix it in `tools/demo-real-sites.ts` without clicking anything that is not a cookie reject button, or choose a better page. The rules of task 28.2 and task 30.1 still hold: never click the site's links or buttons, never type in its forms, never sign in.
      - (e) Captions are not cut off and do not overlap the bubble.
    - Fix every problem found and record again until (a) to (e) all hold, with at most 3 recordings. If a check still fails after the third recording, stop and report which check fails and why.
    - Better voice later: do not build a `--voice-provider` option now. Add one sentence to the demo section of `README.md` that says a better voice can be added later.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 32. Make the demo video calmer

  - [x] 32.1 Natural speed and pauses after each feature
    - Files: `tools/demo-budget.ts`, `tools/record-demo.ts`, `tools/demo-narration.ts`, `tools/demo-real-sites.ts`, `tools/demo-slides.ts` (only if a slide line must be shortened), the narration source in `tools/demo-narration.ts` (which writes `demo/narration.json`), and the demo section of `README.md`.
    - Evidence: the user watched the 161.7 s Mac-voice video and says it feels like 1.5x speed, with no small pause after a feature is shown. Cause: `tools/demo-budget.ts` has `MAX_SPEEDUP` 20, so waits and typing in the test-page scenes are sped up heavily, and each scene ends the moment its narration ends. The video must still stay at or under 175 s (requirement 16.13, under 180 s), so the time must be won by cutting scenes, not by speeding up.
    - Cap the speed-up: set `MAX_SPEEDUP` to 2, so no stretch of footage plays faster than 2x. Key moments (the bubble appearing, the Spotlight, a warning) play at 1x.
    - Pause after each feature: after the key moment of every scene, hold 1.2 s before the next scene (the last frame, or live footage at 1x). Keep 0.4 s of calm between the end of the narration and the end of the scene. Add a pure function in `tools/demo-budget.ts` that returns each scene's budget as (intro or title time) + (time to the key moment at 2x or slower) + narration length + 1.2 s pause. The slide-hold limit from task 29.1 (narration plus 1 s) becomes narration plus 1.6 s; update `planScenes()` and its unit test to match.
    - Fit 175 s by cutting scenes in this order, only as far as the plan needs: "Always there", "Settings", "No nagging", "Ask the Ghost about this". If the plan still does not fit, reduce the real websites from 6 to 4: keep gov.uk, nhs.uk, amazon.co.uk, and bbc.co.uk. The other two stay in `tools/demo-real-sites.ts` and are used only with the new flag `--more-sites`. Never cut the title slide, "Margaret is 72", "What it is", "A fake PayPal", "Warnings", "Is this safe?", or "Closing". When only a few seconds are needed, shorten a narration line instead of dropping it. All new or changed text must pass `checkPlainLanguage()` and `findMicrosoftMarks()`.
    - Full tour flag: a new flag `--full` records every scene and all six real websites at the same calm pacing, with no 175 s limit. The `checkRun` length stop does not apply, and the run prints the note "full tour, not for the submission". `--full` includes `--real-sites` and `--more-sites`. It writes `demo/kindly-ghost-demo-full.mp4` (and its own `.srt`), so it never overwrites the submission cut `demo/kindly-ghost-demo.mp4`.
    - Add a short "Final recording" section to `README.md` with the exact command for the later final video: `npm run record:demo -- --live --narrate --real-sites`. This gives Gemini answers and a Gemini voice. `GEMINI_API_KEY` is set in that command only and is never saved in a file. Say that the free speech limit may stop the run, and that the saved audio is kept, so the same command can be run again to finish. Add one sentence that an ElevenLabs voice may be added later. Do not build ElevenLabs now. Also list `--full` and `--more-sites` in the demo section.
    - Unit tests (pure, no recording, no Gemini): the budget table adds up to at most 170 s; no scene is shorter than its narration plus 1.6 s; the speed-up is never above 2 in any scene; key-moment stretches use a speed-up of 1; the never-cut scenes are all present; the default plan has 4 real-site scenes, and `--more-sites` and `--full` give 6; `--full` skips the length stop and writes to the `-full` file name; every changed narration line and slide text passes `checkPlainLanguage()` and `findMicrosoftMarks()`.
    - Record and check by looking at it: run `npm run record:demo -- --mac-voice --real-sites`. Use no Gemini key, no `--narrate`, and no `--live`. Do not call Gemini. Do not commit. Use at most 3 recordings. Check with frame sheets (one frame every 5 s plus the first frame, viewed with the image viewer), `ffprobe`, `volumedetect`, and `silencedetect`, and report each check with its number:
      - (a) Length: at most 175 s.
      - (b) Speed: the fastest played stretch is at most 2x. Print the maximum speed-up per scene in the end-of-run report and quote it.
      - (c) Pause: every scene shows a pause of about 1 s after its key moment (the frame sheet and the scene times agree).
      - (d) Narration: each narration line starts and ends inside its own scene (compare the `.srt` times with the scene times). The mean volume is above -30 dB.
      - (e) Nothing is frozen for over 6 s, and no scene is blank.
    - Fix every problem found and record again until (a) to (e) all hold. If a check still fails after the third recording, stop and report which check fails and why.
    - _Requirements: 16.13, 15.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 33. A calmer story and the Gemini voice

  - [x] 33.1 Slow story-style opening and a line before each scene's action
    - Files: `tools/demo-slides.ts`, `tools/demo-narration.ts`, `tools/demo-budget.ts`, `tools/record-demo.ts`.
    - Evidence: the user calls the 165 s Mac-voice video awful. "This is Kindly Ghost" is followed at once by "Margaret is seventy-two", and the Mac voice sounds bad. Task 32.1 also found long quiet stretches (11 s in "Careful with passwords and cards").
    - Opening storyboard, timed from the start of the video:
      - 0 to 5 s: the title slide "Kindly Ghost", with the Ghost floating in (CSS ease-in only: no flashing and no shaking). About 1 s of silence first, then the spoken line "This is Kindly Ghost."
      - 5 to 9 s: the same slide. A second line appears under the name: "A calm helper for people who find the web hard." It is spoken.
      - 9 to 11 s: a soft 0.8 s cross-fade (ffmpeg `xfade` or `fade`) and then silence.
      - 11 to 20 s: the "Margaret" slide, spoken slowly with a pause between the sentences: "Meet Margaret. She is seventy-two." Then a pause, then "Today, a website form has her stuck."
      - Then "What it is" and the promises as before. Each slide is held until 1.2 s after its narration ends.
    - Two narration parts per demo scene: each scene's narration in `tools/demo-narration.ts` (and `demo/narration.json`) gets `before` and `after`. `before` is a short line said over the title card or the first second of the scene, before the action, for example "Margaret presses Continue on an empty form." `after` is said after the key moment, for example "The Ghost offers help once, calmly." The mixer places `before` at the scene start plus 0.5 s and `after` at the key moment. Each scene is at least long enough for both parts plus the 1.2 s pause. This fills the long quiet stretches found in task 32.1.
    - Plain language: every new or changed slide line and narration part passes `checkPlainLanguage()` (grade 7 or lower) and `findMicrosoftMarks()`, with no exclamation marks and no all-capital words except OK, ID, and PIN.
    - Length: keep the submission cut at or under 175 s. If the plan does not fit, trim scene footage first, then drop the weakest remaining scene: "My details" first, then one real site. Never cut the scenes that task 32.1 says are never cut. Update the budget in `tools/demo-budget.ts` and its unit test so the sum is at most 170 s.
    - Unit tests (pure, no recording, no Gemini): the opening timings match the storyboard above; every scene has a `before` and an `after` part; the mixer start times are scene start plus 0.5 s for `before` and the key moment for `after`; each scene is at least as long as both parts plus 1.2 s; the budget sums to at most 170 s; every changed line passes `checkPlainLanguage()` and `findMicrosoftMarks()`.
    - _Requirements: 16.13, 15.3_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them; keep each test file short.

  - [x] 33.2 Calm Gemini voice with few speech requests
    - Files: `tools/demo-narration.ts`, `tools/record-demo.ts`, and the "Final recording" section of `README.md`.
    - Evidence: the user chose Gemini's voice for the final video. The free tier has a daily speech limit, so the run must make as few requests as it can.
    - Calm delivery: the speech request text starts with a short style instruction, for example "Read this slowly, in a warm and calm voice, with a short pause between sentences:". Keep the voice Sulafat. Keep the style text in the form that Gemini documents for text-to-speech style prompts, so that the model does not read it aloud. Add a unit test of the request body that checks the style text, the voice name, and the narration text.
    - One request per scene, not per part: send `before` and `after` together in one request, separated by a long pause cue. Then split the WAV at its longest silence near the middle. Detect the silence with ffmpeg `silencedetect`, and put the parsing in a pure function with a unit test (a clear middle silence, several silences, no silence, a silence far from the middle). If no clear split is found, ask for the two parts separately. Cache by text as today, so a re-run makes no new request for audio already made.
    - Say how many requests will be made: before any request, print how many speech requests this run will make (the scenes that are not in the cache) and this note: "If Gemini's daily speech limit stops the run, run the same command again later; the audio already made is kept."
    - `--mac-voice` stays as a test option only. The "Final recording" section of `README.md` says that the final video uses `--narrate`.
    - Check without Gemini: verify only with `--mac-voice` or `--fake-narration`. Make no Gemini call and use no key. Run `npm run record:demo -- --mac-voice --real-sites` once, and check with frame sheets (one frame every 5 s plus the first frame, viewed with the image viewer), `ffprobe`, `volumedetect`, and `silencedetect`. Report each check with its number:
      - (a) Opening: the opening matches the storyboard timing in task 33.1, within 1 s.
      - (b) Lines: every scene has a `before` line and an `after` line, and both are inside the scene.
      - (c) Silence: no silence is longer than 4 s, except the planned silences in the opening.
      - (d) Length: at most 175 s.
    - Keep the key private: never print or store any key, and use the existing `out` logger for all new messages. Do not commit.
    - Unit tests with fakes, for the pure parts only: the request body, the silence parsing and split choice, the request count and the printed note for a cache with some scenes present, and the fallback to two requests when no split is found. Do not call the real Gemini API in any test.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 34. ElevenLabs voice for the demo video

  - [x] 34.1 Add an --elevenlabs voice option to the recorder
    - Files: `tools/demo-narration.ts` (or a new small `tools/demo-elevenlabs.ts`), `tools/record-demo.ts`, and the "Final recording" section of `README.md`.
    - Flag: add `--elevenlabs`. It works with the other flags (for example `--real-sites` and `--live`). It does not work with `--narrate`, `--mac-voice`, or `--fake-narration`. If it is combined with one of these, print a plain message that says so and stop before any request.
    - Key: the key comes from the `ELEVENLABS_API_KEY` environment variable. Only the recorder reads it. It is sent only in the `xi-api-key` header to `https://api.elevenlabs.io`. Never print it, never write it to a file, and scrub it from every log line and error message in the same way as the Gemini key (use the existing `out` logger and its scrub). When the key is missing, print a plain message that says how to set it in the terminal: `read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY`.
    - Check the current API first: read the official ElevenLabs docs (web search and fetch are allowed for this check) and confirm each item below before writing code. Note anything that differs in a code comment.
      - The text-to-speech endpoint `POST /v1/text-to-speech/{voice_id}`.
      - An output format that gives raw or WAV audio, mono, at 24 kHz or 44.1 kHz. For example `output_format=pcm_24000` wrapped into a WAV, or mp3 converted with ffmpeg.
      - A current model id that suits calm narration, for example `eleven_multilingual_v2` or the newest equivalent.
      - `voice_settings` with stability about 0.6, similarity_boost about 0.75, style 0, and speed about 0.9, for a slow and calm delivery.
      - Whether `previous_text` and `next_text` are supported.
    - Voice: put the voice id in a constant. The optional `ELEVENLABS_VOICE_ID` variable overrides it. The default is a calm, warm, clear female English premade voice that free-plan API keys can use (check this in the docs). Say in a code comment which voice it is and why.
    - One request per part: send the `before` line and the `after` line of each scene as separate requests, so no WAV splitting is needed. Pass `previous_text` and `next_text` so the two parts sound continuous, if the API supports them.
    - Cache: store each part in `demo/narration-elevenlabs/`, keyed by the text, the voice id, the model, and the voice settings. Never put the key in the cache key. A re-run makes no new request for audio already made.
    - Say what will be sent: before any request, print how many requests this run will make (parts not in the cache) and their character count. ElevenLabs bills by characters, and the free plan has about 10,000 a month. Print a warning if the count is above 3,000 characters.
    - Errors: a 401 prints the plain message "ElevenLabs did not accept the key". A 429 or a quota error prints "ElevenLabs limit reached, nothing already made is lost, run the same command again". Retry a 429 or 503 up to 3 times, in the same way as `requestSpeech`.
    - Missing audio: a part with no audio stops the run through the same `checkRun` as `--narrate`, so no video is written and the exit code is not zero. `--allow-silent` and `--allow-long` work as before. The mix, the `loudnorm` step, and the timing are shared with the other voices.
    - README: in the "Final recording" section, give the exact commands. First `read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY`, then `npm run record:demo -- --elevenlabs --real-sites`. Add that `--live` needs `GEMINI_API_KEY` too and can be combined with `--elevenlabs`, to get Gemini answers in the Ghost's bubbles with an ElevenLabs voice.
    - Check without ElevenLabs or Gemini: verify the flag path only with fakes. Make no real request, in tests or during this task, because no key is available. Do not commit.
    - Unit tests with fakes only (no real request): the request URL, headers, body, and voice settings; the key never appears in logs or errors; the cache key; the character count and the warning above 3,000 characters; the flag conflicts; and the 401 and 429 messages.
    - Plain language: every new message passes `checkPlainLanguage()` and `findMicrosoftMarks()`, with no exclamation marks and no all-capital words except OK, ID, and PIN.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

- [x] 35. Fix the ElevenLabs 400 and the length of live runs

  - [x] 35.1 Show the real ElevenLabs error and add a one-request voice check
    - Files: `tools/demo-elevenlabs.ts`, `tools/record-demo.ts`, and the demo section of `README.md`.
    - Evidence: in the user's real run `GEMINI_API_KEY=… ELEVENLABS_API_KEY=… npm run record:demo -- --live --elevenlabs --real-sites`, every ElevenLabs request failed with the message "The ElevenLabs speech request failed with HTTP 400." and no reason. So 16 scenes had no audio and nothing was written.
    - Show the reason: for any reply that is not OK, read the JSON body and print `detail.status` and `detail.message`, or for validation errors `detail[].msg` and `detail[].loc`. Print them after the plain message. Cut each value to 200 characters, and scrub both keys (the ElevenLabs key and the Gemini key) from it. Never print the request headers.
    - Find the cause in the docs: re-read the official ElevenLabs text-to-speech docs (web search and fetch are allowed for this check). Find what in our request can give a 400. Check `output_format=pcm_24000` as a query parameter, the model `eleven_multilingual_v2`, the `voice_settings` ranges (stability, similarity_boost, style, speed), `previous_text` and `next_text`, and any option that a free-plan key may not use. For example, pcm output formats may need a paid plan, and `mp3_44100_128` is the free default. Note what you find in a code comment.
    - Make the request safe: when a 400 reply's detail names `output_format`, `speed`, `previous_text`, `next_text`, or `voice_settings`, retry once without the offending option. For a pcm failure, ask for `mp3_44100_128` and convert it to a 24 kHz mono WAV with ffmpeg. Print one plain line that says what was dropped. The cache key must reflect the final request that worked, and the rest of the request stays as it is.
    - New flag `--check-voice`: it works with `--elevenlabs` and makes exactly one small request with the text "Hello, this is a test.", using the same voice and settings. It writes `demo/voice-check.wav` and prints the plain result. On success it prints "ElevenLabs voice works" and the audio length. On failure it prints the HTTP status, `detail.status`, and `detail.message`. It does no recording and writes no video.
    - Keep the keys private: never print or store either key, and use the existing `out` logger for all new messages. Do not call ElevenLabs or Gemini during this task.
    - Unit tests with fakes only (no real request): the extraction of the error detail, both the `detail.status` and `detail.message` form and the `detail[]` form; the cutting to 200 characters; the scrubbing of both keys; the retry without the offending option, one test for each of `output_format`, `speed`, `previous_text`, `next_text`, and `voice_settings`; the ffmpeg command for the mp3 fallback to 24 kHz mono WAV; the `--check-voice` output for success and for failure, with exactly one request; and the cache key for the original and the retried request.
    - Update the demo section of `README.md` with one short line on `--check-voice` and the exact command: `npm run record:demo -- --elevenlabs --check-voice`.
    - Plain language: every new message passes `checkPlainLanguage()` and `findMicrosoftMarks()`, with no exclamation marks and no all-capital words except OK, ID, and PIN.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

  - [x] 35.2 Keep --live recordings under the length limit
    - Files: `tools/demo-budget.ts`, `tools/record-demo.ts`, and the demo section of `README.md`.
    - Evidence: the same real run would have made a video of 242.5 s, and the limit is 175 s. With `--live`, the scenes wait for real Gemini answers. The longest are "Careful with passwords and cards" at 34.5 s, "My details" at 28.1 s, and "Stuck on a form" at 26.9 s. The wait shows the spinner text "I'm reading this page. It takes a few seconds.", which is dull footage.
    - Dull stretch: when `--live` is on, mark the waiting stretch of every live scene as a dull stretch. It may play at up to 8x, or be cut to a 0.4 s cross-dissolve. The answer appearing and the 1.2 s pause stay at 1x. The 2x cap from task 32.1 stays for stand-in runs and for every other stretch.
    - Narration: in a live scene, place the narration at the moment the answer shows, so it never talks over the spinner.
    - Report: print for each scene its raw length, its final length, and its fastest speed-up. When a live run would be over 175 s, print the three longest scenes and this plain advice: "Run again without --live for the real-websites scenes, or use --allow-long". Write nothing in that case, as in task 29.1.
    - README: say that a `--live` run with the final voice is the last step, and that the stand-in recording is for checking.
    - Unit test (pure, no recording): a fake scene with a 20 s wait gets a final length of at most the wait divided by 8, plus the answer time and the pause time. Also test that the 2x cap still holds without `--live`, that the narration of a live scene starts at the answer moment, and the report for a live run over 175 s (the three longest scenes and the advice line).
    - Record and check once: run `npm run record:demo -- --mac-voice --real-sites` (no `--live`, no key). Do not call Gemini or ElevenLabs. Do not commit. Check that the result still passes the earlier checks, and report each with its number:
      - (a) Length: at most 175 s.
      - (b) Speed: no stretch above 2x.
      - (c) Opening: the opening timing still matches the storyboard in task 33.1, within 1 s.
    - Plain language: every new message passes `checkPlainLanguage()` and `findMicrosoftMarks()`, with no exclamation marks and no all-capital words except OK, ID, and PIN.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 36. Fit the live video under the limit

  - [x] 36.1 Cut "My details" from the default video
    - Files: `tools/demo-budget.ts`, `tools/record-demo.ts`, `tests/unit/demo-budget.test.ts`, and the demo section of `README.md` (the cut list).
    - Evidence: the user's real run `npm run record:demo -- --live --elevenlabs --real-sites` made a video of 184.8 s (140.1 s for the tour and 44.7 s for the real sites), over the 175 s limit. The three longest scenes are "Careful with passwords and cards" (24.7 s), "Real website: gov.uk" (17.7 s), and "Stuck on a form" (17.4 s).
    - Fix: the default plan drops the scene "My details". The scene stays in the `--full` plan. Keep these scenes in the default plan: the title, "Margaret is 72", "What it is", "The promises", "A fake PayPal", "Warnings", "Is this safe?", "Closing", and all four real sites (gov.uk, bbc.co.uk, amazon.co.uk, and nhs.uk).
    - Plan and budget: update the scene list in `tools/record-demo.ts` and the scene budget in `tools/demo-budget.ts` so both agree. No other scene is removed, reordered, or renamed.
    - Budget test: in `tests/unit/demo-budget.test.ts`, check that the default plan has no "My details" scene, that the `--full` plan still has it, and that the sum of the default plan's scene lengths is at most 160 s, so live pacing has room under the 175 s limit.
    - If the sum is still over 160 s: shorten the "Real website: gov.uk" scene to 12 s and "Careful with passwords and cards" to 16 s. Do this by trimming the footage of each scene. Do not speed the footage above 2x outside the live waits, because the 2x cap from task 32.1 and the dull-stretch rule from task 35.2 stay as they are. Add a test for each new length.
    - README: in the demo section, update the cut list so it says that "My details" is left out of the default video and is in the `--full` video.
    - No recording: make no recording, no Gemini call, and no ElevenLabs call, and use no key. Do not commit.
    - Run `npm test` (the known failure in `tests/unit/mcp-replay.test.ts` is ignored), `npm run lint`, and `npm run typecheck`, and report the results.
    - Plain language: every new message passes `checkPlainLanguage()` and `findMicrosoftMarks()`, with no exclamation marks and no all-capital words except OK, ID, and PIN.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests; keep each test file short.

- [x] 37. Approve a connected video storyboard

  - [x] 37.1 Create an editable HTML storyboard before changing the video
    - Purpose: the current video feels like separate slides. Before any more recording or recorder changes, create and review one complete presentation story. The story must link the narration to the visible action.
    - Deliver only `demo/storyboard.html` and, only if useful, one small sibling data file under `demo/`. Do not change `tools/record-demo.ts`, its budget, narration, live recordings, test files, `README.md`, or any other file. Do not make a video in this task. The user must approve the storyboard before a later task changes the demo.
    - Make one self-contained HTML file that opens by double-clicking it in a browser. It must need no server, build, browser storage, network access, or external files. Choose HTML rather than PowerPoint.
    - Put one clearly marked, easy-to-edit source-of-truth storyboard data block near the top of the HTML file. Keep every scene's timing, text, site details, and cues in that block so later video tools can read it. Render the timeline, cards, and review table from that data. Let a non-technical user edit all story text in clearly marked boxes on the cards and in the table, then use a plainly named button to download an updated HTML copy. Keep edits in the page only, not in localStorage. Use `textContent` for user-edited text.
    - Start the file with a plain "How to review this" note. Say that the user may change words directly, download a copy, and leave short comments in each scene's notes. Include a table of every editable narration and caption string as another way to edit the story.
    - Write the through-line near the start. Make one calm, continuous story rather than a feature list: a true introduction and promise; Margaret's real need; help on real websites; an "Ask the Ghost" moment; a short, safe contrast on a controlled test scam page; how the user stays in charge; and a warm close. A stronger connected order is allowed only when the file explains the story link between scenes.
    - Make a proposed cut of 150 to 170 seconds, with a visual timeline and one clean 16:9 preview card per scene. Use simple Kindly Ghost colors, no flashing or shaking, and placeholder thumbnail rectangles rather than copied website content. The artifact must be useful without network access.
    - Reserve 0 to about 11 seconds for a real introduction to Kindly Ghost and its promise. After a visual transition, introduce Margaret naturally in the story. Do not use "Margaret is 72" as a headline. Keep title text as "Kindly Ghost" only.
    - Use mainly real, public, no-login pages. List every intended page with its exact address and why it moves the story forward. Target at least these four unless a page is no longer suitable: GOV.UK passport guidance at `https://www.gov.uk/apply-renew-passport`; NHS Find a GP at `https://www.nhs.uk/service-search/find-a-gp`; BBC at `https://www.bbc.co.uk/`; and Age UK information and advice at `https://www.ageuk.org.uk/information-advice/`. Do not list Amazon or Nationwide by default. Mark each matching card "Real website" and show its address.
    - Use test pages only when a real page cannot safely and repeatedly show the capability: a form error, a sensitive-field reminder, and a scam warning. Mark each of those cards "Test page". The scam scene must be a short controlled contrast, not the story's main event.
    - Give every scene card all of the following: exact start and end time with duration; story purpose and transition from the prior scene; website type and address or "Test page"; whether the site is real; exact visible action; exact spoken words; exact on-screen caption; proof that narration and action match; the transition to the next scene; and a short editable review note.
    - Add precise cue times for every spoken sentence and visible beat. A spoken action must happen with its visible action or no more than 0.5 seconds before it. Allow 1.2 seconds after each outcome for the viewer to take it in. Put bridge sentences during transitions, not over a key interaction. State the matching cue or proof on every card so narration drift can be reviewed.
    - Use calm, ordinary English at grade 7 or lower. All user-facing words must pass the existing plain-language and Microsoft-mark checks. Use no exclamation marks, no alarm-like effects, and no copied live site content.
    - Check the finished artifact only with a tiny focused static checker when the repository already has a suitable tool that runs without starting a browser. Otherwise open the local HTML file and inspect it by hand. Do not add Playwright tests. Do not call Gemini, ElevenLabs, or any external website. Do not use keys. Do not commit.
    - Report the proposed total length; the number and names of real-site and test-page scenes; the source-of-truth editing location; and the exact storyboard choices that need user approval. Approval must cover the full story, site and test-page choices, spoken words, captions, timing and action cues, and transitions before a later task changes video tooling, recordings, narration, or the video.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests only if this task needs them; no new Playwright tests; keep each test file short.

- [x] 38. Simplify the storyboard review

  - [x] 38.1 Show a screenshot, the words, and feedback boxes for each scene
    - Scope: Modify only `demo/storyboard.html` and, only if necessary, create local screenshot copies beneath `demo/storyboard-images/`. Do not modify the recorder, narration, budget, README, tests, or video files. Do not record a new video, browse the web, call any model or voice service, or use keys.
    - Replace the detailed timeline, timing proof, scene-purpose columns, edit-data panel, transition notes, approval list, and extra tables with a short offline storyboard review board. Keep only a short heading or instruction and one compact card per proposed scene.
    - In visual order, every scene card contains exactly these review items: (1) a clear 16:9 actual screenshot of the intended page, (2) a short page label with `Real website` plus host or `Test page`, (3) one editable field headed `Words to hear`, (4) one editable field headed `Words on screen`, (5) one empty textarea headed `Your note about the image`, and (6) one empty textarea headed `Your note about the words`. A card may show a simple scene number and name, but no timing, cue, technical, transition, approval, or implementation text.
    - Use the existing locally captured stills in `demo/frames/` as the screenshots. Include the title image plus these four real-site images: GOV.UK, NHS, BBC, and Amazon. Include only two labelled test-page images: the existing form-error page and the existing lookalike warning page. Build seven cards: one title, four real websites, and two test pages. Do not load real sites or copy their content. If a local still is missing, show a clear local placeholder that says the screenshot is still needed instead of opening a site.
    - Keep this connected order: title, GOV.UK, test form error, NHS, BBC, Amazon, test scam warning. The user may edit the wording. The card order is the only story structure visible in this review version.
    - Let the browser user type directly in all four editable fields on every card. Add a clearly labelled `Download my notes` button that downloads a plain `.txt` file with the scene name, final `Words to hear`, final `Words on screen`, image feedback, and word feedback for every card. Add a clearly labelled `Reset my notes` button that asks for confirmation, then clears only the two feedback boxes. Do not use localStorage, network access, third-party libraries, or any key.
    - Render all editable user text safely with `textContent`, not `innerHTML`. Give screenshots meaningful alt text. Make the file work without a web server when a browser user double-clicks it. New visible text follows the project plain-language rules: grade 7 or lower, no exclamation marks, and no forbidden marks.
    - Open and inspect the local HTML by hand. Report the exact local screenshot paths used, confirm the board has seven cards with four real websites and two test pages, and confirm the download includes both edited words and notes. Do not commit.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests only if this task needs them; no new Playwright tests; keep each test file short.

- [x] 39. Make the storyboard a simple screenshot deck

  - [x] 39.1 Replace the review board with one screenshot, text, and comment per slide
    - Scope: modify only `demo/storyboard.html`. Do not modify the recorder, narration, budget, README, tests, existing video files, or task files beyond this task. Do not record a video, browse the web, call a service, or use any key.
    - This task supersedes task 38.1's visual design. Replace the current board completely. Do not keep the detailed heading, card grid, four fields, tags, timing, technical information, data panels, source panel, tables, scene labels, reset button, or large instruction blocks.
    - Make one self-contained offline HTML slide deck that opens by double-clicking `demo/storyboard.html`. Embed as base64 data URLs inside the HTML the exact seven local PNG stills from `demo/frames/`: `00-title-slide.png`, `11-real-website-gov-uk-answer.png`, `04-stuck-on-a-form-summary.png`, `14-real-website-nhs-uk-answer.png`, `12-real-website-bbc-co-uk-answer.png`, `13-real-website-amazon-co-uk-answer.png`, and `08-a-fake-paypal-lookalike-warning.png`. The source PNGs stay unchanged. Each slide must show the matching full screenshot in the listed still. Do not use broken external or relative image links.
    - Show one slide at a time. Each slide contains, in this order: a small `Slide N of 7` label; one large 16:9 screenshot; one editable textbox headed `Text`; and one empty textarea headed `Your feedback`. The user writes one comment about either the screenshot or the text in that one box. Show no other visible element per slide except Back, Next, and Download feedback controls.
    - A title or scene name may be a small unobtrusive overlay only when needed for orientation. Do not show website type labels, addresses, technical labels, or extra copy. Keep this order: title, GOV.UK, test form error, NHS, BBC, Amazon, test scam warning.
    - Start `Text` with the proposed narration for the scene and let the browser user change it directly. Start `Your feedback` blank. Back and Next retain every edited text and feedback value. Download feedback creates one plain `.txt` file with the slide number, edited text, and feedback for all seven slides. Do not add a reset button, confirmation dialog, localStorage, network call, library, or external asset reference.
    - Use accessible labels, visible keyboard focus, semantic buttons, `textContent` for user-controlled rendering, and alt text on each embedded screenshot. New fixed text follows the plain-language and Microsoft-mark rules. Make the deck work at browser widths down to 320 px.
    - Open the HTML locally and inspect all seven slides by eye. Verify every screenshot is visible with network disabled and no relative PNG load, the deck has only the requested controls and fields, navigation preserves edits, and the downloaded feedback contains every changed Text and feedback value. Do not commit.
    - Report the final file size, confirm the seven embedded images, and give the exact path the user should open.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests only if this task needs them; no new Playwright tests; keep each test file short.

- [x] 40. Make the storyboard narrative first

  - [x] 40.1 Give each screenshot a full, connected piece of script
    - Scope: modify only `demo/storyboard.html`. Preserve the seven embedded screenshot images, offline use, Back and Next buttons, feedback download, responsive design, and no-network guarantee. Do not modify video, recorder, narration, budget, README, tests, task files except this task, keys, or any external site or service.
    - This task supersedes the writing and layout in task 39.1. The short image descriptions are not the story. Make the editable script the main part of every slide. Put a large editable field headed `What the video says` before the screenshot. Put the screenshot below the field, with no caption that repeats the script.
    - Keep the current order and screenshots: title, GOV.UK, controlled form error, NHS, BBC, Amazon, and controlled scam warning. Write one warm, connected story about Margaret using the web. The title slide has two or three short sentences that set up the problem and promise before Margaret appears. Each other slide has two to four short sentences, about 35 to 65 words, with a clear human reason, an action, and a calm outcome.
    - Follow this story arc: ordinary online tasks can feel hard; Margaret tries a real GOV.UK task; a page error is explained; she asks for help on a real NHS page; she understands a hard part of a real BBC page; she pauses before sharing information on a real shop page; and she sees a suspicious address handled safely. End the scam slide with a calm choice Margaret makes for herself. The Ghost points and explains while Margaret chooses every action.
    - Remove the minimal `Text` wording, visible scene technical labels, and descriptions that only name the screenshot. Do not show a second feedback field, timing, implementation notes, site labels, addresses, or extra instructions. At the top, show only one short sentence.
    - Keep one blank `Your feedback` field below the screenshot. Its prompt says that the user can comment on the words or picture. Keep every script field editable in the browser. The feedback download must export the edited `What the video says` text and feedback for all seven slides, with matching labels. Use `textContent` for user-controlled rendering and keep accessible labels and visible keyboard focus.
    - Keep all fixed and scripted text within the project plain-language rules: grade 7 or lower, no exclamation marks, and no forbidden marks. Use the existing plain-language and mark checkers only when they can check the HTML without unrelated work. Do not add tests unless strictly needed.
    - Open the local HTML and review all seven slides by hand. Confirm that the script is the first content after navigation, every screenshot supports the story, and the download includes edited script text and feedback. Do not commit. In the task report, list all seven rewritten scripts and ask the user to review each script beside its screenshot and the complete seven-slide story before any video changes.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests only if this task needs them; no new Playwright tests; keep each test file short.

- [x] 41. Record the story-first demo video

  - [x] 41.1 Turn storyboard version 2 into the recorder's plan
    - Source: `demo/storyboard-v2.html` and the user's answers of 2026-11-28: blur other companies' logos, name the old helper once in the narration, a length near 165 s is fine (cut the nhs.uk scene first if a live run is too long), and take over the demo files of the earlier session.
    - Story order (`tools/demo-budget.ts`): the slides "Title" (who it is for, with the Ghost on the first frame and a World Health Organization fact), "Then and now" (the old helper named once, and the Ghost's limits), and "Meet Margaret" (her four jobs); then gov.uk, our own copy of a council form, nhs.uk, and amazon.co.uk, each with a card that names her job; then "A fake PayPal", where an email leads to the lookalike page; then the slides "How it works", "Built with Kiro", and "Closing". The other feature scenes stay in `--full`, and bbc.co.uk joins the extra sites.
    - On the real websites she clicks the corner Ghost and asks about what she wants to do: "How do I renew my passport?", "How do I find a doctor near me?", and "How do I find a wedding gift?". Logos are blurred with a stylesheet only. Local pages are labelled "Our demo page".
    - Each page scene shows a caption with what she does, then a fact about how the Ghost works at the key moment.
    - Unit tests: the story order, the slides (CSS-only fades, the Ghost on the first frame, plain words), the numbers on the Kiro slide against the spec files, and the old helper named once. Check one recording with `--mac-voice --real-sites` by eye; the final run with `--live --elevenlabs --real-sites` is the user's.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

- [x] 42. Make the demo video a story with the Ghost's voice

  - [x] 42.1 Slow the pace, tell a story, show the Ghost coming by itself and talking, and add the features and the tech
    - Source: the user's notes of 2026-11-29 on the task 41 video: one second between slides or ideas; the second, third, and last slides and the "Next, Then, Last" bridges read like bullet points, so tell a story ("What about shopping?", "Imagine you visit a fishy website, a pirate website"); show the tech stack; show the Ghost icon, and that the Ghost comes by itself after a long pause or quick clicks; add a page with all the features; and show that it can talk.
    - Pace: one second between the two parts of every scene and slide, and more than one second between scenes (`PART_GAP_S`, `SLIDE_GAP_S`, `NARRATION_TAIL_S`).
    - Story: the wedding in Spain; the passport on gov.uk, where a ring shows the corner Ghost before she clicks it; our own copy of the passport form (`tests/fixtures/passport-form.html`), where she waits and the Ghost offers help by itself and says it out loud (the long pause is set to its 15 s minimum and plays as a time-lapse with a caption); "What about shopping?" on amazon.co.uk, where the Ghost reads its answer out loud; and "a fishy website, a pirate copy of a real one". nhs.uk moves to the extra sites.
    - Slides: no bullet lists on the story slides (an invitation, a passport, and a present instead); "Everything it does" lists every feature in four groups; "Under the hood" shows the content script, the service worker, the offscreen page, and the tools.
    - The Ghost's voice: the recorder keeps each line that the extension asks Gemini's speech model for (`tools/demo-ghost-voice.ts`): with `--live` the real reply, without it a macOS stand-in voice that is not the narrator's. The video plays each line where its words show, the narrator waits for it, and the subtitles mark it "Ghost:".
    - The caption bar on a real website no longer covers the corner Ghost.
    - Unit tests: the Ghost's voice helpers, the narrator waiting for the Ghost, the new pace, the story order, and the slide words. Check up to three recordings with `--mac-voice --real-sites` by eye; the final run with `--live --elevenlabs --real-sites` is the user's.
    - _Requirements: 16.13_
    - Limits: read only the design.md sections named here; add a few focused unit tests, no new Playwright tests unless this task names them (this task names the recording above); keep each test file short.

  - [x] 42.2 Fix what the user's live run of 2026-11-29 showed
    - Evidence: the video opened on 3.1 s of a blank page, the gov.uk scene had no card, and the Ghost began 0.3 s and 0.1 s before the narrator had finished.
    - Each scene first shows a dark page for 1.2 s, cut off later, so its video runs before its card or slide. When the clips are joined, a start with no drawn frame (no dark pixel) is filled with the first drawn frame, so the clip keeps its length and its timing.
    - The Ghost's first line waits until 0.6 s after the narrator's `before` part.
    - `--reassemble --elevenlabs` works without a key when every line is kept, so the clips of a live run can be joined again with no request.
    - Unit tests: the Ghost waiting for the narrator, and the first drawn frame.
    - _Requirements: 16.13_

  - [x] 42.4 Make every review and submission video reach the real-page goal
    - Source: the user's feedback of 2026-11-29: a video that asks on the government page and shows \"I can't find that on this page\" before cutting away has missed the goal. Retry an AI answer; this is a video, not the live app.
    - Normal no-key real-site recordings use a recorded, page-grounded example answer for each story site. It finds the expected control in that page's current Page_Outline, quotes its current label, and the real Ghost Spotlight reaches it. The bubble and caption say \"Recorded example answer\" so it is never presented as live Gemini.
    - \`--stand-in\` keeps the old deliberately empty answer for tests. A live scene tries Gemini in a fresh page three times. If none reaches the expected control, the video records the same clearly marked page-grounded example instead of showing a failure or abandoning Margaret's task.
    - Unit tests: the recorded answer has evidence, text, and a selector from the current outline for gov.uk and amazon.co.uk, and it fails closed when the expected control is gone. Check a no-key \`--mac-voice --real-sites\` recording by eye: both story sites show a useful answer and spotlight.
    - _Requirements: 16.13_

- [x] 43. Make a no-brand public submission cut

  - [x] 43.1 Record the public video with original pages and no outside trademarks
    - Source: the user's instruction of 2026-11-29 to avoid trouble after the official Kiroween rules say the demo video must not include third-party trademarks without permission.
    - Add `--submission`. It writes `demo/kindly-ghost-submission.mp4`, subtitles, and poster. It never records public websites. Instead, it uses original local pages: Government passport service, Gift shop, and the existing unbranded suspicious-message page. The app still works end to end: question, answer, Spotlight, Ghost voice, safety verdict, and text message to Anna.
    - Remove outside marks from the submission-visible slides and narration. Use `Online answer` or `Recorded example answer`, not an AI-provider name. Kiro remains because the hackathon requires Kiro.
    - A live local-page answer gets three fresh-page tries. When it still cannot light up the expected control, record the visibly marked, grounded local answer instead of abandoning the User's goal.
    - Unit tests: the submission plan uses only original local scenes and output files, and its visible script, captions, slides, and fixtures contain none of the outside marks. Check `npm run record:demo -- --submission --mac-voice` by eye. The final public recording is `--submission --live --elevenlabs`.
    - _Requirements: 16.13_

## Notes

- No optional tasks remain. Every task, including its tests, is required.
- Each property has one file, `tests/property/property-NN.test.ts`, of at most about 200 lines. Properties that build DOM pages in jsdom use `{ numRuns: 20 }`; the others keep the global 100.
- The plan covers properties 1 to 12 (properties 1 to 4 and 10 to 12 are done). Properties 13 to 18 are deferred.
- Checkpoint 5 matches the Nov 15 milestone; the Nov 22 and Nov 29 checkpoints were removed to save time.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.3"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.4", "2.2"] },
    { "id": 3, "tasks": ["1.5", "3.1", "3.2", "4.1"] },
    { "id": 4, "tasks": ["3.3", "3.10", "4.2", "4.3", "4.4", "4.5"] },
    { "id": 5, "tasks": ["3.4", "3.5", "3.6", "3.7", "3.8", "3.9", "3.11", "3.13"] },
    { "id": 6, "tasks": ["3.12", "4.6"] },
    { "id": 7, "tasks": ["4.7"] },
    { "id": 8, "tasks": ["6.1", "7.1", "8.1"] },
    { "id": 9, "tasks": ["6.2", "7.2", "8.2", "8.3"] },
    { "id": 10, "tasks": ["6.3", "7.3"] },
    { "id": 11, "tasks": ["7.4"] },
    { "id": 12, "tasks": ["7.5", "8.4"] },
    { "id": 13, "tasks": ["8.5"] },
    { "id": 14, "tasks": ["8.6", "9.1"] },
    { "id": 15, "tasks": ["8.7"] },
    { "id": 16, "tasks": ["11.1"] },
    { "id": 17, "tasks": ["11.2", "12.1"] },
    { "id": 18, "tasks": ["10.1"] },
    { "id": 19, "tasks": ["13.1"] },
    { "id": 20, "tasks": ["14.1"] },
    { "id": 21, "tasks": ["16.1"] },
    { "id": 22, "tasks": ["16.2"] },
    { "id": 23, "tasks": ["16.3"] },
    { "id": 24, "tasks": ["16.4"] },
    { "id": 25, "tasks": ["17.1"] },
    { "id": 26, "tasks": ["17.2"] },
    { "id": 27, "tasks": ["17.3"] },
    { "id": 28, "tasks": ["17.4"] },
    { "id": 29, "tasks": ["17.5"] },
    { "id": 30, "tasks": ["18.1"] },
    { "id": 31, "tasks": ["18.2"] },
    { "id": 32, "tasks": ["18.3"] },
    { "id": 33, "tasks": ["19.1"] },
    { "id": 34, "tasks": ["19.2"] },
    { "id": 35, "tasks": ["20.1"] },
    { "id": 36, "tasks": ["20.2"] },
    { "id": 37, "tasks": ["21.1"] },
    { "id": 38, "tasks": ["21.2"] },
    { "id": 39, "tasks": ["21.3"] },
    { "id": 40, "tasks": ["21.4"] },
    { "id": 41, "tasks": ["21.5"] },
    { "id": 42, "tasks": ["22.1"] },
    { "id": 43, "tasks": ["22.2"] },
    { "id": 44, "tasks": ["22.3"] },
    { "id": 45, "tasks": ["22.4"] },
    { "id": 46, "tasks": ["22.5"] },
    { "id": 47, "tasks": ["22.6"] },
    { "id": 48, "tasks": ["22.7"] },
    { "id": 49, "tasks": ["22.8"] },
    { "id": 50, "tasks": ["23.1"] },
    { "id": 51, "tasks": ["23.2"] },
    { "id": 52, "tasks": ["23.3"] },
    { "id": 53, "tasks": ["23.4"] },
    { "id": 54, "tasks": ["23.5"] },
    { "id": 55, "tasks": ["23.6"] },
    { "id": 56, "tasks": ["23.7"] },
    { "id": 57, "tasks": ["23.8"] },
    { "id": 58, "tasks": ["23.9"] },
    { "id": 59, "tasks": ["23.10"] },
    { "id": 60, "tasks": ["24.1"] },
    { "id": 61, "tasks": ["24.2"] },
    { "id": 62, "tasks": ["24.3"] },
    { "id": 63, "tasks": ["24.4"] },
    { "id": 64, "tasks": ["24.5"] },
    { "id": 65, "tasks": ["24.6"] },
    { "id": 66, "tasks": ["24.7"] },
    { "id": 67, "tasks": ["24.8"] },
    { "id": 68, "tasks": ["24.9"] },
    { "id": 69, "tasks": ["24.10"] },
    { "id": 70, "tasks": ["24.11"] },
    { "id": 71, "tasks": ["25.1"] },
    { "id": 72, "tasks": ["26.1"] },
    { "id": 73, "tasks": ["26.2"] },
    { "id": 74, "tasks": ["26.3"] },
    { "id": 75, "tasks": ["26.4"] },
    { "id": 76, "tasks": ["27.1"] },
    { "id": 77, "tasks": ["27.2"] },
    { "id": 78, "tasks": ["27.3"] },
    { "id": 79, "tasks": ["27.4"] },
    { "id": 80, "tasks": ["27.5"] },
    { "id": 81, "tasks": ["27.6"] },
    { "id": 82, "tasks": ["27.7"] },
    { "id": 83, "tasks": ["27.8"] },
    { "id": 84, "tasks": ["27.9"] },
    { "id": 85, "tasks": ["27.10"] },
    { "id": 86, "tasks": ["28.1"] },
    { "id": 87, "tasks": ["28.2"] },
    { "id": 88, "tasks": ["29.1"] },
    { "id": 89, "tasks": ["30.1"] },
    { "id": 90, "tasks": ["30.2"] },
    { "id": 91, "tasks": ["31.1"] },
    { "id": 92, "tasks": ["32.1"] },
    { "id": 93, "tasks": ["33.1"] },
    { "id": 94, "tasks": ["33.2"] },
    { "id": 95, "tasks": ["34.1"] },
    { "id": 96, "tasks": ["35.1"] },
    { "id": 97, "tasks": ["35.2"] },
    { "id": 98, "tasks": ["36.1"] },
    { "id": 99, "tasks": ["37.1"] },
    { "id": 100, "tasks": ["38.1"] },
    { "id": 101, "tasks": ["39.1"] },
    { "id": 102, "tasks": ["40.1"] },
    { "id": 103, "tasks": ["41.1"] },
    { "id": 104, "tasks": ["42.1"] },
    { "id": 105, "tasks": ["42.2"] },
    { "id": 106, "tasks": ["42.3"] },
    { "id": 107, "tasks": ["42.4"] },
    { "id": 108, "tasks": ["43.1"] }
  ]
}
```

## Manual checklist

- Request the free Kiro credits by December 1, 2026, 12:00 PM PT, if not done already.
- Do the screen-reader pass with NVDA on Windows or VoiceOver on macOS, using the checklist in `.kiro/steering/accessibility.md` (14.4, 14.12, 14.13, 16.12).
- Record the demo video, shorter than 3 minutes, following the demo story in the source document (16.13).
- Publish the blog post and the social posts if the team enters the bonus prizes (16.14).
- Submit the entry in the Kiroween 2026 Resurrection category before December 4, 2026, 2:00 PM PT (16.15, 16.17).
