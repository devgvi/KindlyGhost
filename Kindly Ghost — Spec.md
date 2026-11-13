# Kindly Ghost — Spec

Kindly Ghost is a browser extension for older and non-technical users. A friendly paperclip ghost notices when someone is stuck on a website and offers calm, step-by-step help in plain language. It is a revival of Clippy that brings back proactive help while fixing its fatal flaw: it never nags. Kiroween 2026 entry, Resurrection category, deadline Dec 4, 2026, 2:00 PM PT.

## Problem

Many websites are hard to use for older adults, people with low digital literacy, and people with cognitive or visual impairments. They get stuck on forms, logins, cookie walls and checkout flows, and they often give up or call a relative. Existing assistants are chatbots: they wait for a question, and people who are stuck often don't know what to ask.

Felix Rieseberg's desktop app recreates the old paperclip assistant as an on-demand chatbot. We resurrect the behavior instead: an assistant that steps in when you're stuck, done right this time.

## Users

- Primary: adults 65+ and non-technical users who browse on their own.
- Secondary: family members or caregivers who set it up and choose how much help to give.

## Requirements

Written in EARS style so Kiro can turn them into a spec.

### R1 — Detect struggle
- WHEN the user hesitates on a page (no meaningful input for a configurable time while a form or dialog is open), THE SYSTEM SHALL mark a struggle signal.
- WHEN the user rage-clicks (3 or more clicks on the same element within 2 s) or repeats a failing action (the same form error shown twice), THE SYSTEM SHALL mark a struggle signal.
- WHEN the user starts filling a form and then leaves it for a configurable time, THE SYSTEM SHALL mark a struggle signal.
- THE SYSTEM SHALL combine signals into a confidence score and only offer help above a threshold.

### R2 — Offer help gently
- WHEN struggle confidence passes the threshold, THE SYSTEM SHALL show the ghost with a short offer ("This page looks tricky. Want me to walk you through it?") and SHALL NOT take any action without consent.
- THE SYSTEM SHALL dismiss the offer with one click, the Esc key, or by saying "no".
- WHEN the user dismisses an offer, THE SYSTEM SHALL NOT offer again on the same page for at least 10 minutes.

### R3 — Interruption budget (the anti-nag rule)
- THE SYSTEM SHALL make no more than N unsolicited offers per hour (default 3, set by the user or caregiver).
- THE SYSTEM SHALL never interrupt while the user is actively typing.
- THE SYSTEM SHALL provide a "quiet mode" that turns off all unsolicited offers. The user can still summon the ghost on demand.

### R4 — Explain the page
- WHEN the user accepts help or summons the ghost, THE SYSTEM SHALL summarize the current page in plain language (reading age around 12, at most 3 sentences) and state what the page wants from the user.
- THE SYSTEM SHALL read the summary aloud when voice is enabled.

### R5 — Show-me mode
- WHEN the user asks "what do I do next?", THE SYSTEM SHALL highlight the single next element to use (spotlight overlay plus a pointing ghost) and explain it in one sentence.
- THE SYSTEM SHALL guide one step at a time and wait for the user to act before moving on.
- THE SYSTEM SHALL never click, type, or submit for the user. It points and explains; the user acts.

### R6 — Safety and privacy
- THE SYSTEM SHALL never read, store, or send the contents of password, payment-card, or ID-number fields.
- WHEN a page asks for payment or sensitive data, THE SYSTEM SHALL add a short safety note (e.g. "Check the address bar says your bank's real website").
- THE SYSTEM SHALL process struggle signals locally. Only the page text the user agreed to share is sent to the model.

### R6b — Scam safety nets
The ghost protects as well as guides. Warnings are calm, one sentence, and say what to do instead. They never block the user.
- WHEN the domain looks like a well-known brand but isn't it (lookalike spelling, extra words, unusual ending such as `paypa1.com` or `amazon-refund.help`), THE SYSTEM SHALL warn: "This site isn't the real Amazon. Close it and type the address yourself."
- WHEN a page asks for sensitive data over a non-HTTPS connection, THE SYSTEM SHALL warn that the page isn't secure.
- WHEN a page shows a fake virus or "your computer is locked" alert, a countdown, or a "call this number now" message, THE SYSTEM SHALL say: "Real companies don't do this. Don't call the number. Close the tab."
- WHEN a page asks the user to pay with gift cards, crypto, or a wire transfer to an individual, THE SYSTEM SHALL warn that this is a common scam payment method.
- WHEN a page or download asks the user to install remote-access software (e.g. AnyDesk, TeamViewer), THE SYSTEM SHALL warn: "Only do this if you called them first."
- WHEN a page asks for a one-time code, PIN, or full password reset details outside a login flow, THE SYSTEM SHALL remind: "Your bank will never ask you for this code."
- WHEN a page uses pressure language ("act now", "account suspended", "you've won"), THE SYSTEM SHALL point it out gently: "This page is trying to rush you. It's OK to stop and ask someone."
- WHEN the user is about to download an executable file (`.exe`, `.dmg`, `.apk`) they didn't search for, THE SYSTEM SHALL ask whether they meant to.
- WHEN the user arrived from an email or text link and the page asks them to log in, THE SYSTEM SHALL suggest opening the site from a bookmark instead.
- WHEN a payment amount is unusually large, or a subscription is pre-ticked, THE SYSTEM SHALL read the amount and recurring terms aloud in plain words before checkout.
- THE SYSTEM SHALL offer an "Ask someone I trust" button that sends the caregiver a short, redacted summary ("Mum is on a site asking for her bank code, is this OK?") with the user's consent.
- THE SYSTEM SHALL keep a simple history of warnings shown, which the caregiver can review.
- Detection runs locally first (domain heuristics, a bundled brand list, pattern rules). The model only confirms ambiguous cases, using redacted page text.
- THE SYSTEM SHALL never claim certainty: "This looks like a scam", not "This is a scam". And it SHALL NOT warn on the real brand domains in its list.

### R7 — Accessibility of the helper itself
- THE SYSTEM SHALL meet WCAG 2.2 AA: keyboard-operable, screen-reader labels, contrast of at least 4.5:1, adjustable text size, and reduced motion respected.
- The ghost's spooky styling SHALL NOT reduce readability. Spooky goes in the character, not the text.

### R8 — Character and trademark
- THE SYSTEM SHALL use an original ghost-paperclip character. No sprites, sounds, or names from the old assistant or its maker in the product UI.

## Design

### Architecture

A Chrome extension (Manifest V3) with four parts:

1. **Content script (Watcher):** listens for DOM and input events, computes struggle signals locally, and extracts a cleaned page outline (headings, labels, buttons, form fields, with sensitive fields redacted).
2. **Interruption Governor:** a pure, deterministic module that decides whether the ghost may speak right now, using signals, budget, cooldowns, quiet mode, and typing state. It sits in its own file so it can be property-tested.
3. **Helper service (background worker + LLM):** turns the page outline into a plain-language summary and a next-step plan (`[{elementSelector, instruction}]`), validates that each selector exists on the page, and drops any that don't.
4. **Ghost UI (overlay):** a shadow-DOM overlay with the animated ghost, a speech bubble, the spotlight highlight, and optional text-to-speech.

```
Page events → Watcher → signals → Governor ──allow──→ Ghost offer
                                                        │ accept
                        page outline (redacted) → Helper → summary + steps → Ghost UI
```

### Key data
- `StruggleSignal { type, pageId, timestamp, weight }`
- `GovernorState { offersThisHour, lastDismissByPage, quietMode, typingActive }`
- `GuidanceStep { selector, instruction, isSensitive }`

### Settings (caregiver panel)
Offer budget per hour, hesitation threshold, voice on/off, text size, and quiet mode.

## Correctness properties (for property-based testing)

These go into Kiro's PBT setup and are the core of the "fixed the original" story.

1. **Budget:** for any sequence of events within one hour, unsolicited offers ≤ N.
2. **Typing:** for any state where `typingActive = true`, the Governor never allows an offer.
3. **Cooldown:** after a dismissal on page P, no offer appears on P within 10 minutes, for any event sequence.
4. **Quiet mode:** with quiet mode on, unsolicited offers = 0 for any event sequence.
5. **Redaction:** for any generated form, no value from a password, card, or ID field appears in the outline sent to the model.
6. **Grounded steps:** every `GuidanceStep.selector` shown to the user matches an element on the current page.
7. **No actions:** the extension never dispatches click, input, or submit events on the host page.
8. **No false alarm on real brands:** for any URL on a listed brand's real domain, the lookalike warning never fires; for generated lookalikes (character swaps, extra words, different ending), it always fires.
9. **Caregiver summaries are redacted:** for any page, the "Ask someone I trust" message never contains values from sensitive fields.

## How Kiro is used (for the write-up)

- **Specs:** this document becomes `requirements.md`, `design.md`, and `tasks.md` under `/.kiro/specs/kindly-ghost/`.
- **Steering:** `/.kiro/steering/` holds plain-language rules (reading age, tone, never act for the user) and accessibility rules (WCAG checklist).
- **Hooks:** on save, run the Governor property tests; on UI file change, run an axe accessibility scan; regenerate ghost animation states from one sprite source.
- **PBT:** the 7 properties above, run on every commit.
- **MCP:** a browser/DOM MCP server to replay recorded "stuck" sessions against the Watcher during development.
- **Kiro Crew (bonus prize):** separate agents for the Watcher/Governor logic, the Helper prompts, and the UI/character, coordinated through the spec.

Remember: commit `/.kiro` at the repo root and never add it to `.gitignore`.

## Tasks

1. Scaffold the MV3 extension, repo with an open-source license, `/.kiro` folder, and steering docs.
2. Build the Governor as a pure module, with property tests 1–4 first.
3. Build the Watcher: hesitation, rage-click, repeated error, and abandoned-form signals.
4. Build page-outline extraction with redaction, plus property test 5.
5. Build the Helper: summary and next-step prompts, selector validation, plus property test 6.
6. Build the Ghost UI: overlay, spotlight, speech bubble, TTS, reduced motion, plus property test 7.
7. Build the caregiver settings panel.
8. Run accessibility testing (axe plus a keyboard-only and screen-reader pass).
9. Test on 3 real-world flows: a government form, an online shop checkout, and a cookie wall plus login.
9b. Build the scam safety nets (R6b): brand lookalike list, pattern rules, caregiver button, plus property tests 8–9. Test them on a fake tech-support page and a phishing login page you host yourself.
10. Record the demo video (under 3 minutes), write the README and Kiro write-up, and publish the blog and social posts for the bonus prizes.

## Milestones

- Nov 15: Governor and Watcher working, properties 1–4 passing.
- Nov 22: Helper and Ghost UI working end to end on one site.
- Nov 29: settings, accessibility pass, 3 demo flows.
- Dec 1: request free Kiro credits by 12:00 PM PT if not done already.
- Dec 3: video, write-up, and submission draft complete, one day before the deadline.

## Demo story (under 3 minutes)

1. 0:00–0:20: "In 1997, a paperclip interrupted you. In 2026, it finally knows when not to." Show historical context.
2. 0:20–1:40: Margaret, 72, gets stuck on a government form. The ghost notices, offers help, explains the page, and walks her through it step by step.
   Then a fake "parcel fee" text sends her to a lookalike site. The ghost warns her and she taps "Ask someone I trust".
3. 1:40–2:20: The anti-nag rules: dismiss with one click, quiet mode, budget, and the property tests passing.
4. 2:20–3:00: How Kiro built it (specs, hooks, PBT, Crew), then the close.

## Out of scope

Acting on the user's behalf, mobile browsers, and languages other than English (stretch goal: French).

## Open questions

- Which LLM and where it runs (cloud API vs on-device) given the privacy requirement.
