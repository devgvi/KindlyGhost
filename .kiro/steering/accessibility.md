---
inclusion: fileMatch
fileMatchPattern: ["src/ui/**", "src/panel/**", "src/popup/**"]
---

# Accessibility checklist for the Ghost_UI and the Caregiver_Panel

The Ghost_UI and the Caregiver_Panel must meet every WCAG 2.2 Level A and AA success criterion (Requirement 14). The Ghost_UI is judged only on what it adds to a Page, not on the host Page. Many Users have low vision or shaky hands, or use a screen reader, so the helper must never become another barrier.

Use this checklist whenever you change a file under `src/ui/`, `src/panel/`, or `src/popup/`, and for the manual passes before submission. Numbers in square brackets are WCAG 2.2 success criteria. Numbers in parentheses are acceptance criteria in requirements.md, where 14.2 means Requirement 14 criterion 2.

## Keyboard and focus

- [ ] Every control is a native element (`button`, `a href`, `input`, `select`) in the Tab and Shift+Tab order, and everything a pointer can do also works from the keyboard alone [2.1.1] (14.2).
- [ ] No keyboard trap: Tab and Shift+Tab always lead out of the Speech_Bubble and dialogs [2.1.2].
- [ ] Focus moves in reading order [2.4.3].
- [ ] Focus is always visible, with an outline of at least 2 px at 3:1 contrast [2.4.7, 1.4.11].
- [ ] The Ghost and the Speech_Bubble never fully hide the element that has focus [2.4.11].
- [ ] Unsolicited_Offers and Scam_Warnings never take focus: no `focus()` call and no `autofocus` when they appear (3.10, 8.13).
- [ ] The Summon shortcut moves focus into the Speech_Bubble (14.11). While an offer or a warning is shown, it only moves focus there (14.8).
- [ ] When a Speech_Bubble that holds focus closes, focus returns to the element that had it before (14.13).
- [ ] Every keyboard shortcut uses a modifier key [2.1.4].

## Names, roles, and messages

- [ ] Every control's accessible name contains its visible label. A control with no text is named for its action, such as "Close" [2.5.3, 4.1.2] (14.3).
- [ ] Every Caregiver_Panel input has a visible `<label>`, and each group of radio buttons sits in a `fieldset` with a `legend` [1.3.1, 3.3.2].
- [ ] A rejected setting shows its message in text next to its control, linked with `aria-describedby` and marked `aria-invalid="true"` [3.3.1, 3.3.3].
- [ ] Nothing relies on color alone, including errors and the selected state [1.4.1].
- [ ] The `role="status"` region and the `role="alert"` region exist from the start, and the Ghost_UI writes each new message into one of them [4.1.3] (14.4, 14.12).
- [ ] Each offer and Scam_Warning announcement ends with "Press <shortcut> to reach it." (14.4).
- [ ] The Ghost_UI root has `lang="en"`, because the host Page may be in another language, and the panel and popup pages have `<html lang="en">` [3.1.1, 3.1.2].
- [ ] The Ghost sprite is decorative (`aria-hidden="true"`), and the Speech_Bubble text carries the meaning [1.1.1].
- [ ] Headings and labels say what their section or control is for [2.4.6].

## Text

- [ ] All text, large text included, has at least 4.5:1 contrast against its background in every state, whatever colors the host Page sets [1.4.3] (14.5).
- [ ] Control borders and focus outlines have at least 3:1 contrast [1.4.11].
- [ ] Text_Size from 100% to 200% scales all Ghost_UI text. The host font size is BASE_FONT_PX × Text_Size / 100 in `px`, and every size inside it is in `em` [1.4.4] (14.6).
- [ ] At Text_Size 200% and in a window 320 px wide, no text is cut off or covered, and the Speech_Bubble scrolls inside instead. Use `overflow-wrap: anywhere`, and never `overflow: hidden` or an ellipsis on text [1.4.10] (14.6).
- [ ] Text still fits when the User widens line, letter, and word spacing [1.4.12].
- [ ] Speech_Bubble text uses BUBBLE_FONT on an opaque background, with no glow, shadow, blur, animation, or letter-by-letter reveal (14.10).

## Motion and timing

- [ ] Nothing flashes or shakes, as Calm_Style requires [2.3.1].
- [ ] With the reduced-motion preference on, every change happens in one step: still Ghost frames, no transitions, and instant scrolling (14.7).
- [ ] Ghost movement that starts by itself stops within 5 seconds, or the User can stop it [2.2.2].
- [ ] No message closes on a timer while the User may still be reading it [2.2.1].

## Pointer

- [ ] Every target is at least 24 by 24 CSS px [2.5.8].
- [ ] No action needs dragging or a path gesture. A button does the same job [2.5.1, 2.5.7].
- [ ] Actions run when the pointer is released, as native buttons do [2.5.2].
- [ ] The overlay host has `pointer-events: none` except on the Ghost and the Speech_Bubble, so the Page stays usable (2.8, 8.12).

## Look and layout

- [ ] Spooky_Styling, such as bats, cobwebs, glow, fog, or decorative fonts, goes only on the Ghost character, never on text, controls, or the Spotlight (14.9).
- [ ] The Ghost and the Speech_Bubble together cover at most MAX_COVER_FRACTION (half) of the viewport (8.12).

## Caregiver_Panel forms

- [ ] Paste always works, so the Caregiver can paste the API key [3.3.8].
- [ ] No step asks for the same information twice [3.3.7].
- [ ] Changing a setting never moves focus or opens a page by itself [3.2.1, 3.2.2].

## Testing

- Automated: `npm run test:axe` (task 11.1) scans every BubbleState, the Spotlight, every Caregiver_Panel section, and `restricted.html` with the `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, and `wcag22aa` tags, at Text_Size 100% and 200%, with reduced motion on, and on a host Page with hostile styles. axe finds only some WCAG failures, so check the list above by hand too.
- Keyboard-only pass: go through the offer, the Page_Summary, Show_Me_Mode, the warning cards, the Message_Preview, and every Caregiver_Panel section with only Tab, Shift+Tab, Enter, Space, Esc, and the Summon shortcut. Check the focus order, visible focus, no traps, and focus return.
- Screen-reader pass, with VoiceOver on macOS or NVDA on Windows: check that offers and warnings are read in full with the shortcut (14.4), that other messages are read without moving focus (14.12), that every control's name and role are read, and that focus returns when a bubble closes (14.13).
