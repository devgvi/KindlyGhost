# Requirements Document

## Introduction

Kindly Ghost is a browser extension for desktop Google Chrome (Manifest V3) for adults aged 65 and over and other non-technical users. A friendly ghost-paperclip character notices when the User seems stuck on a web page, offers calm, step-by-step help in Plain_Language, and warns about common scams. The project brings back an old idea, a helper that steps in when you're stuck, and fixes its main flaw with strict, testable limits on interruptions. Family members or caregivers set up the extension and choose how much help it gives.

The project is a Kiroween 2026 entry in the Resurrection category. The submission deadline is December 4, 2026, 2:00 PM Pacific Time.

The source for this document is the original spec document at the workspace root, plus the decisions from the clarify phase listed below. In this document, a reference such as 3.9 means Requirement 3 criterion 9.

### Scope

- In scope: desktop Google Chrome, English text.
- Out of scope: acting on the User's behalf, mobile browsers, and languages other than English. French is a stretch goal.
- Optional stretch items are written as WHERE requirements that name the stretch feature: the eight extra scam warnings, each a Stretch_Warning (Requirement 11), and Voice_Input (Requirement 2 criterion 7, Requirement 12 criteria 9–10).

### Decisions applied from the clarify phase

1. Model_Location is a Caregiver_Panel setting. The default is the On_Device_Model, and no page text leaves the User's computer. The Cloud_Model is opt-in and receives only the Page_Outline of Pages with Share_Consent. The design phase selects the concrete On_Device_Model and defines the Local_Fallback.
2. In the scam safety nets (source R6b), the lookalike-site warning, the tech-support scam warning, the Ask_Someone_Button, the Warning_History, and the general warning rules are required. The other eight warnings are optional stretch items (Requirement 11). The payment Safety_Note belongs to source R6 and is required.
3. "Ask someone I trust" works without a server. The Ghost_Extension opens a pre-filled email or text message, or copies the text, and the User presses Send in the User's own app. Caregiver contact details and the Warning_History stay on the User's computer.
4. Voice is output only. The User answers by click or keyboard, the manifest requests no microphone permission, and dismissing an offer by saying "no" is a stretch goal.

### Interpretations made while writing this document

- Source R6b says warnings are "one sentence", but its own example warnings have two or three short sentences. Requirement 8 keeps the example wording and limits each Scam_Warning to 3 short sentences and 25 words.
- The source lookalike message "This site isn't the real Amazon" conflicts with the source rule against claiming certainty. Requirement 8 uses "This site might not be the real Amazon".
- Scam_Warnings are not Unsolicited_Offers. Scam_Warnings stay on in Quiet_Mode, sit outside the Offer_Budget, and never take keyboard focus (Requirement 3 criterion 7, Requirement 8).
- The Page_Outline leaves out the value of every form field, not only Sensitive_Fields. This is stricter than the source and makes correctness property 5 hold by construction.
- Struggle_Signals recorded up to an Unsolicited_Offer or Summon on a Page stop counting toward that Page's Struggle_Confidence (1.10), so the same signals cannot cause a second Unsolicited_Offer.
- The Interruption_Governor denies every Unsolicited_Offer while a Speech_Bubble is shown on any Page, including Pages in background tabs (3.9). This rule is wider than the source rules in R2 and R3, which do not mention an open Speech_Bubble.
- After the Scam_Detector shows a lookalike-site or tech-support Scam_Warning on a Page, each Page_Summary of that Page repeats the warning's advice, and the Ghost does not guide the User through that Page (4.12, 5.20, 5.21).
- The Watcher replaces card numbers and ID numbers that appear as plain page text with a placeholder in the Page_Outline (6.11), and fields for a PIN, a one-time code, or a memorable word count as Sensitive_Fields. The source protects only the values of password, payment-card, and ID-number fields.
- Payment_Field values (bank account numbers, sort codes or routing numbers, IBANs) get the same protection as Sensitive_Field values (6.1, 6.3, 9.8).
- While Model_Location is Cloud_Model, the Scam_Detector checks an Ambiguous_Case on a Page without Share_Consent with the On_Device_Model when the On_Device_Status is "ready", and with the Local_Scam_Rules alone otherwise (8.20). This keeps the source rule that only page text the User agreed to share is sent to the model.
- When the User activates the Ask_Someone_Button shown with a Scam_Warning, the Caregiver_Message names the concern that the Scam_Warning raises (9.14). The source example message names only what the Page asks for.
- The Ghost_UI reads text aloud only with Local_Voices, in both Model_Location choices, so read-aloud sends no text over the network. When no Local_Voice is available, the Caregiver_Panel says that voice is unavailable on this computer (12.2, 12.3).
- While an Unsolicited_Offer or a Scam_Warning is shown, the Summon keyboard shortcut only moves keyboard focus into the Speech_Bubble of the Scam_Warning, or of the Unsolicited_Offer when no Scam_Warning is shown, and counts as neither a Summon nor a Share_Consent (14.8). Unsolicited_Offers and Scam_Warnings do not take keyboard focus (3.10, 8.13), so the shortcut is how keyboard users reach them.
- These values are inferred, and the design phase can revise them:
  - 1 second: the lookalike-site warning after the Page's HTML is parsed (8.1), the Interruption_Governor allowing an Unsolicited_Offer (1.9), closing and accepting an Unsolicited_Offer (2.3–2.5), the waiting message (4.7), Show_Me_Mode step changes and Spotlight removal (5.6, 5.7, 5.18), stopping read-aloud (12.5, 12.6), and showing a Stretch_Warning (11.10).
  - 2 seconds: the tech-support warning (8.3), showing the On_Device_Status (7.9), adding a Warning_History entry (10.1), starting read-aloud (12.1, 12.12), and applying a changed setting in every tab (13.4), including closing an Unsolicited_Offer when Quiet_Mode turns on (3.14).
  - 10 seconds: the wait for a Cloud_Model answer before the Helper falls back (7.14).
  - 20 seconds: the Helper time limit for a Page_Summary (4.6, 4.8) and for Guidance_Steps (5.13), and the wait for an AI_Model answer to an Ambiguous_Case (8.8, 8.17).
  - 10 minutes: the time before a Scam_Warning type that the User closed can show again for the same Page_Key (8.15).
  - Limits: the Offer_Budget range of 0 to 10 (3.3), Flesch-Kincaid grade 7 or lower for Plain_Language, the Ghost and the Speech_Bubble covering at most half of the visible Page during a Scam_Warning (8.12), at most 20 words for a Safety_Note (6.10), at most 3 sentences and 40 words for a Caregiver_Message (9.11), at least 1,000 kept Warning_History entries (10.5), Text_Size from 100% to 200% in whole-number steps, starting at 100% (13.2, 13.6), and the contact-detail limits (13.6).

### Values the design phase sets

- Struggle detection: the Hesitation_Time and Abandon_Time defaults and ranges, the Confidence_Threshold, the signal weights, the signal lifetime and combination rule, the Active_Typing window, and the Page_Key.
- Summon and Show_Me_Mode: the Summon keyboard shortcut, how a Summon with the browser toolbar button interacts with a shown Unsolicited_Offer or Scam_Warning, and what happens when a highlighted Target_Element disappears before Step_Completion.
- Privacy: the Sensitive_Field and Payment_Field detection rules, and the text patterns for card numbers and ID numbers.
- Scam detection: the Local_Scam_Rules (including the Lookalike_Domain transformation rules and the Ambiguous_Case rules) and, for the Stretch_Warnings in Requirement 11, the large-payment limit, the Remote_Access_Software list, the Pressure_Language phrases, the Unexpected_Download rules, when a Login_Flow ends, and how links from emails and text messages are recognized.
- AI models: the concrete On_Device_Model, the Local_Fallback method, the Cloud_Model provider, and the Cloud_Model API key format.
- Display and settings: the Voice_Output default, the Speech_Bubble font, the Ghost_UI default text size, and how several Scam_Warnings on one Page are laid out.

### Open items

None.

### Traceability

| Source section | Requirement |
|---|---|
| R1 Detect struggle | 1 |
| R2 Offer help gently | 2 |
| R3 Interruption budget | 3 |
| R4 Explain the page | 4, 12 |
| R5 Show-me mode | 5 |
| R6 Safety and privacy | 6 |
| Open question on the model, settings list | 7, 13 |
| R6b Scam safety nets (required) | 8, 9, 10 |
| R6b Scam safety nets (stretch) | 11 |
| R7 Accessibility | 14 |
| R8 Character and trademark | 15 |
| How Kiro is used, Tasks, deadline | 16 |

| Correctness property (source numbering) | Acceptance criteria |
|---|---|
| 1 Budget | 3.1 |
| 2 Typing | 3.4 |
| 3 Cooldown | 2.6 |
| 4 Quiet mode | 3.5 |
| 5 Redaction | 6.1, 6.2, 6.4, 6.11 |
| 6 Grounded steps | 5.11, 5.12 |
| 7 No actions | 5.15, 5.16 |
| 8 No false alarm on real brands | 8.1, 8.2 |
| 9 Caregiver summaries are redacted | 9.8 |

## Glossary

- **Ghost_Extension**: The Kindly Ghost browser extension for desktop Google Chrome (Manifest V3) as a whole. "Kindly Ghost" is both the product name and the project name (Requirement 15).
- **Watcher**: The part of the Ghost_Extension that runs in each web page, observes interaction events, records Struggle_Signals, and builds the Page_Outline.
- **Interruption_Governor**: The part of the Ghost_Extension that decides whether the Ghost may make an Unsolicited_Offer at a given moment.
- **Helper**: The part of the Ghost_Extension that turns the Page_Outline into a Page_Summary and Guidance_Steps, using an AI_Model or the Local_Fallback.
- **Ghost_UI**: The on-page overlay that shows the Ghost, the Speech_Bubble, and the Spotlight, and reads text aloud.
- **Scam_Detector**: The part of the Ghost_Extension that checks Pages for signs of scams and decides when to show a Scam_Warning.
- **Caregiver_Panel**: The settings page of the Ghost_Extension, used by the User or the Caregiver on the User's computer.
- **User**: The person browsing with the Ghost_Extension, typically an adult aged 65 or over or a non-technical person.
- **Caregiver**: A family member or other trusted person who sets up the Ghost_Extension and chooses its settings.
- **Ghost**: The original ghost-paperclip character that the Ghost_UI shows.
- **Spooky_Styling**: Halloween-themed decoration, such as bats, cobwebs, pumpkins, or skulls, glow, fog or smoke effects, textured backgrounds, and decorative or distressed fonts. The Spotlight's dimming is not Spooky_Styling.
- **Speech_Bubble**: The Ghost_UI panel next to the Ghost that shows the Ghost's text and buttons.
- **Page**: A web page shown in a browser tab, identified by its Page_Key.
- **Page_Key**: The value derived from a Page's URL that decides whether two visits count as the same Page. The design document defines the derivation.
- **Visible_Page**: A Page that is the active tab of a browser window that is not minimized.
- **Restricted_Page**: A Page on which Chrome does not let extensions read the page or show content in it, such as Chrome's settings and New Tab pages and the Chrome Web Store.
- **Form_Or_Dialog**: A form with at least one editable field, or a dialog such as a cookie banner or pop-up window, shown on a Page.
- **Meaningful_Input**: A key press in an editable field, a click or keyboard activation of a control, or a change to a form field. Pointer movement and scrolling are not Meaningful_Input.
- **Active_Typing**: The state in which the User has pressed a key in an editable field within a short window that the design document sets.
- **Struggle_Signal**: A record that the User may be stuck, with a type (Hesitation, Rage_Click, Repeated_Error, or Abandoned_Form), the Page_Key, the time, and a weight.
- **Hesitation**: The User makes no Meaningful_Input for the Hesitation_Time while a Form_Or_Dialog is open on a Visible_Page.
- **Hesitation_Time**: The configurable length of time without Meaningful_Input that counts as Hesitation.
- **Rage_Click**: 3 or more clicks by the User on the same element within 2 seconds.
- **Form_Error**: An error message that a Page shows for a form or a form field.
- **Repeated_Error**: A Page shows the same Form_Error a second time after the User repeats the action that caused the Form_Error, for example by submitting the same form twice.
- **Abandoned_Form**: The User has entered a value in at least one field of a form and then, without submitting the form, makes no Meaningful_Input in that form for the Abandon_Time, counted only while the Page is a Visible_Page.
- **Abandon_Time**: The configurable length of time that counts as leaving a started form.
- **Struggle_Confidence**: A score for a Page that combines only the Struggle_Signals recorded for that Page within the signal lifetime, leaving out every Struggle_Signal recorded up to the latest Unsolicited_Offer or Summon on that Page (Requirement 1 criteria 7 and 10). The design document sets the signal lifetime, the weights, and the combination rule.
- **Confidence_Threshold**: The Struggle_Confidence value that a Page must exceed before the Interruption_Governor allows an Unsolicited_Offer on that Page.
- **Unsolicited_Offer**: An offer of help that the Ghost_UI shows because of Struggle_Confidence, without the User asking. Summons, Scam_Warnings, and the continue-helping question in Requirement 5 criterion 14 are not Unsolicited_Offers.
- **Offer_Message**: The text of an Unsolicited_Offer: "This page looks tricky. Want me to walk you through it?"
- **Dismissal**: The User closing an Unsolicited_Offer with the dismiss button, with the Esc key, or, in the Voice_Input stretch feature, by saying "no".
- **Summon**: The User opening the Ghost on demand with the browser toolbar button or the keyboard shortcut. A press of the Summon keyboard shortcut while an Unsolicited_Offer or a Scam_Warning is shown is not a Summon; Requirement 14 criterion 8 covers it.
- **Offer_Budget**: The maximum number of Unsolicited_Offers in any Rolling_Hour, counted across all browser tabs. The default is 3.
- **Rolling_Hour**: Any period of 60 consecutive minutes, including its start and excluding its end.
- **Quiet_Mode**: A setting that turns off all Unsolicited_Offers while Summon stays available.
- **Governor_State**: The data that the Interruption_Governor keeps between decisions: the times of recent Unsolicited_Offers (a list of times, not a counter), the time of the last Dismissal for each Page_Key, the time of the latest Unsolicited_Offer or Summon for each Page_Key (Requirement 1 criterion 10), the Quiet_Mode setting, and the Active_Typing state.
- **Plain_Language**: Text at a Flesch-Kincaid grade level of 7 or lower (about reading age 12), written in short sentences of everyday words, with no unexplained technical terms.
- **Page_Summary**: The Helper's explanation of the current Page and of what the Page wants from the User.
- **Next_Step_Button**: The "What do I do next?" button in the Speech_Bubble, operable by click or keyboard.
- **Show_Me_Mode**: The mode in which the Ghost_UI guides the User through Guidance_Steps one at a time.
- **Guidance_Step**: One step of the Helper's plan: a selector for the Target_Element, a one-sentence instruction, and a flag that marks a Sensitive_Field or Payment_Field.
- **Target_Element**: The single Page element that a Guidance_Step's selector matches.
- **Step_Completion**: The User finishing the current Guidance_Step: for a field, entering a value and moving out of the field; for a button, link, or other control, activating the control.
- **Spotlight**: The overlay that dims the Page around the Target_Element so that the Target_Element stands out.
- **Sensitive_Field**: A form field for a password, for payment card details (card number, expiry date, or security code), or for an ID number such as a national insurance, social security, or passport number. Fields for a PIN, a one-time code, or a memorable word count as password fields.
- **Payment_Field**: A form field for a bank account number, a bank sort code or routing number, or an IBAN. Payment card fields are Sensitive_Fields, not Payment_Fields.
- **Page_Outline**: The cleaned description of a Page that the Watcher builds: the Page's domain (the host name of the Page's URL) and title, headings, visible text, labels, buttons, links, dialogs, Form_Errors, and form fields described by label, type, required state, and filled-or-empty state. The Page_Outline contains no form field values.
- **Safety_Note**: A one-sentence safety tip shown with help for a Payment_Field or Sensitive_Field step, for example "Check the address bar says your bank's real website."
- **Share_Consent**: The User's agreement to share the current Page's Page_Outline, given by accepting an Unsolicited_Offer on that Page, by Summoning the Ghost on that Page, or by activating the help button of the continue-helping question in Requirement 5 criterion 14 on that Page, within the limits of Requirement 7 criterion 15. A press of the Summon keyboard shortcut covered by Requirement 14 criterion 8 gives no Share_Consent.
- **AI_Model**: A language model that the Helper or the Scam_Detector uses: the On_Device_Model or the Cloud_Model.
- **On_Device_Model**: An AI_Model that runs on the User's computer. The design document selects the concrete option.
- **On_Device_Status**: The state of the On_Device_Model on the User's computer, always exactly one of: "ready" (on the computer and can run now), "needs a download" (the computer and Chrome can run it, but it is not on the computer yet), "downloading" (a download is in progress), or "cannot run" (the computer or Chrome cannot run it).
- **Cloud_Model**: An AI_Model reached over the internet through one provider's API.
- **Model_Location**: The Caregiver_Panel setting that chooses between the On_Device_Model (the default) and the Cloud_Model.
- **Local_Fallback**: The method that the Helper uses on the User's computer, without any AI_Model, when Requirement 7 criterion 11 or 14 calls for it: while Model_Location is On_Device_Model, when the On_Device_Status is not "ready" or an On_Device_Model request returns an error; and while Model_Location is Cloud_Model, when a failed Cloud_Model request cannot fall back to the On_Device_Model. The design document defines the method.
- **Voice_Output**: The setting that makes the Ghost_UI read text aloud.
- **Local_Voice**: A speech synthesis voice that runs on the User's computer and sends no text over the network.
- **Voice_Input**: The optional stretch feature in which the User answers the Ghost by voice.
- **Text_Size**: The setting for the size of Ghost_UI text.
- **Brand_List**: The list of well-known brands and their real domains, bundled with the Ghost_Extension.
- **Real_Brand_Domain**: A domain in the Brand_List, or any subdomain of that domain.
- **Lookalike_Domain**: A domain that is not a Real_Brand_Domain and that resembles a Brand_List brand through lookalike spelling (for example "paypa1.com"), extra words (for example "amazon-refund.help"), or a different ending. The design document defines the exact transformation rules.
- **Tech_Support_Scam_Pattern**: A Page that shows a fake virus alert, a "your computer is locked" message, a countdown that pressures the User to call or pay, or a message that tells the User to call a phone number now.
- **Local_Scam_Rules**: The checks that the Scam_Detector runs on the User's computer without any AI_Model: the domain checks against the Brand_List and the page pattern rules for Tech_Support_Scam_Patterns and other scam signs. The design document defines the rules.
- **Ambiguous_Case**: A Page on which the Local_Scam_Rules find some signs of a scam but not enough to decide.
- **Scam_Warning**: A message from the Scam_Detector, shown by the Ghost_UI, that says a Page looks like a scam and what to do instead.
- **Calm_Style**: A presentation without exclamation marks, all-capital words, alarm sounds, flashing, or shaking animation.
- **Stretch_Warning**: One of the optional Scam_Warnings in Requirement 11.
- **Remote_Access_Software**: Software that lets another person see and control the User's computer over the internet. The design document sets the recognized product list, which includes at least AnyDesk and TeamViewer.
- **Login_Page**: A Page that shows a password field, or a form for signing in to an account with a username, email address, or phone number.
- **Login_Flow**: The steps the User takes in one browser tab to sign in or reset a password on a domain, starting when the User submits a Login_Page form or a password-reset request on that domain. The design document defines when a Login_Flow ends.
- **Pressure_Language**: Wording that a Page addresses to the User to push the User to act at once, such as "act now", "account suspended", or "you've won". The design document sets the phrase list, which includes at least these three phrases in any letter case. A news report that only mentions such a phrase is not Pressure_Language.
- **Unexpected_Download**: A download of a file the User did not search for, whose name ends in .exe, .dmg, or .apk in any letter case. The design document defines the rules, which at minimum count every such download that starts without the User activating a link or button for that file.
- **Ask_Someone_Button**: The "Ask someone I trust" button.
- **Caregiver_Message**: The short, redacted summary that the Ask_Someone_Button prepares for the Caregiver.
- **Message_Preview**: The view in the Speech_Bubble, opened by the Ask_Someone_Button, that shows the complete text of a Caregiver_Message with the Copy choice and the available send choices.
- **Warning_History**: The list of Scam_Warnings shown, kept on the User's computer for the Caregiver to review.
- **Repository**: The project's git repository.
- **Ghost_Sprite_Source**: The single sprite source in the Repository, created for the Ghost_Extension, from which every Ghost animation state is generated.
- **Kiro_Hooks**: The Kiro agent hooks stored in the Repository under `.kiro/hooks/`.
- **Property_Test_Suite**: The property-based tests, written with a JavaScript property-testing library such as fast-check, for the correctness properties in the design document.
- **Project_Story**: The README, demo video, Kiro write-up, and blog and social posts for the hackathon entry.
- **Project_Team**: The people who build the hackathon entry.
- **Microsoft_Mark**: The words "Microsoft" and "Office Assistant", the paperclip emoji (📎), and the names of the Office Assistant characters. "Microsoft", "Office Assistant", and the character names that are not everyday words, such as "Clippit" and "Hoverbot", count in any letter case and also inside a longer word. Character names that are everyday words or common names, such as "Will", "Links", "Max", "Rocky", and "Merlin", count only where the text uses them as the name of an Office Assistant character.
- **Built_In_Text**: Text in the Ghost_Extension's own files that Chrome, the Ghost_UI, or the Caregiver_Panel shows or reads aloud, such as the extension name and description, the toolbar tooltip, button labels, the Offer_Message, and the fixed wording of Scam_Warnings and Caregiver_Messages. Brand_List entries are not Built_In_Text.

## Requirements

### Requirement 1: Detect struggle

**User Story:** As a User, I want the Ghost_Extension to notice when I am stuck on a web page, so that I get help without having to know what to ask.

#### Acceptance Criteria

1. WHILE a Form_Or_Dialog of the host Page is open on a Visible_Page, WHEN the Hesitation_Time has passed since the later of the start of this state and the User's last Meaningful_Input on that Page, THE Watcher SHALL record one Hesitation Struggle_Signal for that Page.
2. WHEN the User makes a Rage_Click on a host Page element, THE Watcher SHALL record one Rage_Click Struggle_Signal for that Page, counting each further click on the same element within 2 seconds of the previous click as part of the same Rage_Click.
3. WHEN a Repeated_Error occurs on a Page, THE Watcher SHALL record one Repeated_Error Struggle_Signal for that Page for each showing of the same Form_Error after the first, including when the Page reloads between showings.
4. WHEN an Abandoned_Form occurs on a Page, THE Watcher SHALL record one Abandoned_Form Struggle_Signal for that Page, with at most one such signal for each form since the User's last Meaningful_Input in that form.
5. THE Watcher SHALL record each Struggle_Signal with the signal type, the Page_Key, the time at which the signal's condition was met, and the weight that the design document sets for that signal.
6. THE Watcher SHALL detect Meaningful_Input and Active_Typing from event types, event times, and target elements, without recording which keys the User pressed.
7. THE Interruption_Governor SHALL compute the Struggle_Confidence for a Page by combining only the Struggle_Signals recorded for that Page within the signal lifetime that the design document sets, using the combination rule that the design document sets.
8. WHILE the Struggle_Confidence for a Page is at or below the Confidence_Threshold, THE Interruption_Governor SHALL deny every Unsolicited_Offer on that Page.
9. WHILE the Struggle_Confidence for a Page is above the Confidence_Threshold, the Ghost_UI shows no Speech_Bubble on that Page, and no other acceptance criterion requires the Interruption_Governor to deny an Unsolicited_Offer on that Page, THE Interruption_Governor SHALL allow an Unsolicited_Offer on that Page within 1 second after this state begins.
10. WHEN the Ghost_UI shows an Unsolicited_Offer on a Page or the User Summons the Ghost on a Page, THE Interruption_Governor SHALL leave out of that Page's Struggle_Confidence every Struggle_Signal recorded for that Page up to that moment.
11. WHILE the Ghost_UI shows a Speech_Bubble on a Page, THE Watcher SHALL record no Struggle_Signals for that Page.

### Requirement 2: Offer help gently

**User Story:** As a User, I want the Ghost to offer help in a short, friendly way that I can turn down with one action, so that I stay in control.

#### Acceptance Criteria

1. WHEN the Interruption_Governor allows an Unsolicited_Offer on a Page, THE Ghost_UI SHALL show on that Page the Ghost and a Speech_Bubble that contains the Offer_Message, an accept button, and a dismiss button.
2. THE Ghost_Extension SHALL start no Page_Summary, Guidance_Steps, Show_Me_Mode, or Helper request to any AI_Model for a Page because of Struggle_Signals until the User accepts the resulting Unsolicited_Offer on that Page.
3. WHEN the User activates the dismiss button of an Unsolicited_Offer once, THE Ghost_UI SHALL close the Unsolicited_Offer within 1 second, removing the Offer_Message, the accept button, and the dismiss button from the Page.
4. WHILE an Unsolicited_Offer is shown on a Page, WHEN the User presses the Esc key once with keyboard focus anywhere in that Page, including the Speech_Bubble, THE Ghost_UI SHALL close the Unsolicited_Offer within 1 second.
5. WHEN the User activates the accept button of an Unsolicited_Offer, THE Ghost_UI SHALL start the page explanation in Requirement 4 for that Page within 1 second, replacing the Offer_Message, the accept button, and the dismiss button in the Speech_Bubble.
6. WHEN a Dismissal happens on a Page, THE Interruption_Governor SHALL deny every Unsolicited_Offer for that Page's Page_Key for at least 10 minutes after the Dismissal, across all browser tabs, Page reloads, and browser restarts.
7. WHERE the Voice_Input stretch feature is included, WHILE Voice_Input is on and an Unsolicited_Offer is shown, WHEN the User says "no", THE Ghost_UI SHALL close the Unsolicited_Offer as a Dismissal.
8. WHILE an Unsolicited_Offer is shown, THE Ghost_UI SHALL keep every part of the Page outside the Ghost and the Speech_Bubble scrollable and operable by the User.
9. THE Ghost_UI SHALL show each Unsolicited_Offer in Calm_Style.
10. WHILE an Unsolicited_Offer is shown, WHEN the User moves to a different Page in the same browser tab, THE Ghost_UI SHALL close the Unsolicited_Offer.

### Requirement 3: Interruption budget (the anti-nag rule)

**User Story:** As a User or Caregiver, I want strict limits on how often the Ghost interrupts, so that the Ghost helps without nagging.

#### Acceptance Criteria

1. WHILE the number of Unsolicited_Offers shown in all browser tabs and windows less than 60 minutes ago, including Unsolicited_Offers shown before a restart of Chrome or of the Ghost_Extension, is equal to or greater than the current Offer_Budget, THE Interruption_Governor SHALL deny every Unsolicited_Offer.
2. THE Ghost_Extension SHALL set the Offer_Budget to 3 by default.
3. THE Caregiver_Panel SHALL let the User or Caregiver set the Offer_Budget to a whole number from 0 to 10.
4. WHILE Active_Typing is true, THE Interruption_Governor SHALL deny every Unsolicited_Offer.
5. WHILE Quiet_Mode is on, THE Interruption_Governor SHALL deny every Unsolicited_Offer.
6. WHILE Quiet_Mode is on, WHEN the User Summons the Ghost, THE Ghost_Extension SHALL start the page explanation in Requirement 4 without turning Quiet_Mode off.
7. THE Interruption_Governor SHALL count only Unsolicited_Offers against the Offer_Budget, counting each Unsolicited_Offer whether the User accepts it, dismisses it, or leaves it open, and leaving Summons, Scam_Warnings, and the continue-helping question in Requirement 5 criterion 14 uncounted.
8. WHILE a Page is not a Visible_Page, THE Interruption_Governor SHALL deny every Unsolicited_Offer on that Page.
9. WHILE the Ghost_UI shows a Speech_Bubble on any Page, including a Page that is not a Visible_Page, and whatever the Speech_Bubble contains (for example an Unsolicited_Offer, a Page_Summary, a Guidance_Step instruction, or a Scam_Warning), THE Interruption_Governor SHALL deny every further Unsolicited_Offer.
10. WHEN the Ghost_UI shows an Unsolicited_Offer, THE Ghost_UI SHALL leave keyboard focus on the element that had keyboard focus just before the Unsolicited_Offer appeared.
11. THE Interruption_Governor SHALL decide whether to allow an Unsolicited_Offer on a Page using only the Page's Page_Key, the Struggle_Signals recorded for that Page, the Governor_State, the Offer_Budget and Quiet_Mode settings, whether the Page is a Visible_Page, whether the Ghost_UI shows a Speech_Bubble, and the current time, returning the same decision for the same inputs.
12. THE Ghost_Extension SHALL store the Governor_State only on the User's computer, without syncing the Governor_State to other devices or accounts.
13. IF the Interruption_Governor cannot read the Governor_State, the Offer_Budget, or the Quiet_Mode setting, THEN THE Interruption_Governor SHALL deny every Unsolicited_Offer until it can read all three.
14. WHILE the Ghost_UI shows an Unsolicited_Offer on any Page, WHEN the User or Caregiver turns Quiet_Mode on, THE Ghost_UI SHALL close that Unsolicited_Offer within 2 seconds.

### Requirement 4: Explain the page

**User Story:** As a User, I want the Ghost to tell me in plain words what the page is and what it wants from me, so that I understand what to do.

#### Acceptance Criteria

1. WHEN the User accepts an Unsolicited_Offer, Summons the Ghost, activates the help button of the continue-helping question in Requirement 5 criterion 14, or activates the try-again button in criterion 8, THE Helper SHALL produce a Page_Summary of the Page on which the User took that action, describing the Page as it is at the time of that action.
2. THE Ghost_Extension SHALL let the User Summon the Ghost on every Page that is not a Restricted_Page, both with the browser toolbar button and with the Summon keyboard shortcut, whose key combination the design document sets.
3. THE Helper SHALL write each Page_Summary in Plain_Language.
4. THE Helper SHALL write each Page_Summary as 1 to 3 sentences, counting only the Page_Summary text and not the button labels, the Safety_Note in Requirement 6 criterion 5, or the label in Requirement 7 criterion 6.
5. THE Helper SHALL state in each Page_Summary what the Page wants from the User, such as filling in a form, correcting a field that a Form_Error points to, choosing an option in a cookie banner, signing in, paying, or nothing beyond reading.
6. WHEN the Helper produces a Page_Summary within 20 seconds after the User's action in criterion 1 and before the User closes the Speech_Bubble, THE Ghost_UI SHALL show the Page_Summary in the Speech_Bubble together with the Next_Step_Button, in place of any waiting message.
7. WHILE the Helper is preparing a Page_Summary, THE Ghost_UI SHALL show a waiting message in Plain_Language in the Speech_Bubble, starting no later than 1 second after the User's action in criterion 1.
8. IF the Helper cannot produce a Page_Summary by any method that Requirement 7 allows, or has not produced one within 20 seconds after the User's action in criterion 1, THEN THE Ghost_UI SHALL replace the waiting message with a Plain_Language message that the Ghost could not read the Page and a try-again button, and show no Page_Summary that the Helper produces later for that action.
9. THE Helper SHALL state in each Page_Summary what the Page is for, such as signing in, buying something, applying for a service, or giving news or other information.
10. WHILE the Speech_Bubble shows the waiting message, a Page_Summary, or the message in criterion 8, WHEN the User activates the close button of the Speech_Bubble or presses the Esc key, THE Ghost_UI SHALL close the Speech_Bubble and show no Page_Summary that the Helper produces later for the User's action in criterion 1.
11. IF the User activates the browser toolbar button or presses the Summon keyboard shortcut on a Restricted_Page, THEN THE Ghost_Extension SHALL tell the User in Plain_Language that the Ghost cannot help on this Page.
12. WHILE the current Page is a Page on which the Scam_Detector has shown a lookalike-site or tech-support Scam_Warning since the Page loaded, THE Helper SHALL write each Page_Summary of that Page so that it repeats the advice of that Scam_Warning, phrased as a likelihood under Requirement 8 criterion 9, in place of the statement in criterion 5 of what the Page wants from the User.

### Requirement 5: Show-me mode

**User Story:** As a User, I want the Ghost to point at the one thing I should use next and explain it, so that I can finish the page myself, one step at a time.

#### Acceptance Criteria

1. WHILE Show_Me_Mode is not active, WHEN the User activates the Next_Step_Button, THE Ghost_UI SHALL start Show_Me_Mode by highlighting the Target_Element of the first Guidance_Step in the Helper's order with the Spotlight and with the Ghost pointing at that Target_Element.
2. WHILE Show_Me_Mode is active, THE Ghost_UI SHALL highlight only the Target_Element of the current Guidance_Step, by showing the Spotlight around that Target_Element and the Ghost pointing at it, with no part of that Target_Element covered by the Ghost or the Speech_Bubble.
3. WHEN the Ghost_UI highlights a Target_Element, THE Ghost_UI SHALL show in the Speech_Bubble the instruction of that Guidance_Step in place of any earlier instruction, together with the Next_Step_Button and a stop button.
4. THE Helper SHALL write each Guidance_Step instruction as exactly one sentence in Plain_Language that tells the User what to do with the Target_Element, not counting the Safety_Note that Requirement 6 criterion 6 adds.
5. WHILE Show_Me_Mode is active and the current Guidance_Step has no Step_Completion, THE Ghost_UI SHALL keep the Target_Element of the current Guidance_Step highlighted with no time limit, with the Spotlight staying around the Target_Element when the User scrolls the Page or resizes the browser window.
6. WHEN a Step_Completion happens for the current Guidance_Step, THE Ghost_UI SHALL highlight the Target_Element of the next Guidance_Step in the Helper's order within 1 second.
7. WHILE Show_Me_Mode is active, WHEN the User activates the Next_Step_Button, THE Ghost_UI SHALL highlight the Target_Element of the next Guidance_Step in the Helper's order within 1 second, without waiting for a Step_Completion of the current Guidance_Step.
8. WHILE Show_Me_Mode is active, WHEN a Step_Completion, an activation of the Next_Step_Button, or a skip under criterion 12 leaves no further Guidance_Step to highlight, THE Ghost_UI SHALL tell the User in Plain_Language that the Ghost has no more steps for this Page and end Show_Me_Mode.
9. WHILE Show_Me_Mode is active, WHEN the User presses the Esc key or activates the stop button, THE Ghost_UI SHALL end Show_Me_Mode.
10. IF a Target_Element that the Ghost_UI is about to highlight is not fully inside the part of the Page shown in the browser window, THEN THE Ghost_UI SHALL scroll the Page until the whole Target_Element is shown before highlighting the Target_Element.
11. THE Helper SHALL pass to the Ghost_UI only the Guidance_Steps whose selector matches exactly one element on the current Page, in the order of the Helper's plan.
12. IF the selector of a Guidance_Step does not match exactly one element on the current Page when the Ghost_UI is about to highlight that Guidance_Step, THEN THE Ghost_UI SHALL skip that Guidance_Step and move on to the Guidance_Step after it.
13. IF, after the User activates the Next_Step_Button outside Show_Me_Mode, the Helper has no Guidance_Step whose selector matches exactly one element on the current Page, or has not produced the Guidance_Steps within 20 seconds of that activation, THEN THE Ghost_UI SHALL tell the User in Plain_Language that the Ghost cannot find a next step on this Page, without starting Show_Me_Mode from that activation.
14. WHILE Show_Me_Mode is active in a browser tab, or that tab's Speech_Bubble shows the message from criterion 8, WHEN the tab changes to a Page with a different Page_Key, THE Ghost_UI SHALL end Show_Me_Mode if it is active and ask on the new Page, with one button that starts the page explanation in Requirement 4, whether the User wants help on the new Page.
15. THE Ghost_Extension SHALL dispatch zero click, keyboard, input, change, and submit events to host Page elements.
16. THE Ghost_Extension SHALL leave every change to host Page form field values, every host Page form submission, every navigation of a host Page, and every closing of a browser tab to the User.
17. WHILE Show_Me_Mode is active, THE Ghost_UI SHALL keep the Page scrollable and operable by the User with the mouse and the keyboard, including the Target_Element of the current Guidance_Step.
18. WHEN Show_Me_Mode ends, THE Ghost_UI SHALL remove the Spotlight and the Ghost's pointing from the Page within 1 second.
19. WHILE the Helper is preparing the Guidance_Steps after the User activates the Next_Step_Button outside Show_Me_Mode, THE Ghost_UI SHALL show a waiting message in Plain_Language.
20. WHILE the current Page is a Page on which the Scam_Detector has shown a lookalike-site or tech-support Scam_Warning since the Page loaded, WHEN the User activates the Next_Step_Button, THE Ghost_UI SHALL show the advice of that Scam_Warning in the Speech_Bubble in place of starting Show_Me_Mode under criterion 1.
21. WHEN the Scam_Detector shows a lookalike-site or tech-support Scam_Warning on a Page while Show_Me_Mode is active on that Page, THE Ghost_UI SHALL end Show_Me_Mode.

### Requirement 6: Safety and privacy

**User Story:** As a User, I want my passwords, card numbers, and ID numbers kept away from the Ghost, so that using the Ghost is safe.

#### Acceptance Criteria

1. THE Ghost_Extension SHALL use no information from the value of any Sensitive_Field or Payment_Field other than whether the Sensitive_Field or Payment_Field is filled or empty, including values that the User typed, that the browser filled in, and that the Page set.
2. THE Watcher SHALL describe each form field that the Page shows in the Page_Outline by the field's label, type, required state, and filled-or-empty state, without the field's value, the length of the value, or which of the field's options is selected.
3. THE Ghost_Extension SHALL keep the value of every Sensitive_Field and Payment_Field out of every storage area that the Ghost_Extension writes to, every log entry and browser console message that the Ghost_Extension writes, every network request that the Ghost_Extension sends, and the Warning_History.
4. THE Helper and the Scam_Detector SHALL include no content taken from a Page in any AI_Model input other than the Page_Outline of that Page.
5. WHEN the Ghost_UI shows a Page_Summary built from a Page_Outline that includes at least one Sensitive_Field or Payment_Field, THE Ghost_UI SHALL show exactly one Safety_Note in the same Speech_Bubble, directly after the Page_Summary.
6. WHEN the Ghost_UI shows the instruction of a Guidance_Step whose Target_Element is a Sensitive_Field or a Payment_Field, THE Ghost_UI SHALL show exactly one Safety_Note in the Speech_Bubble, directly after that instruction.
7. THE Watcher and the Interruption_Governor SHALL compute Struggle_Signals, Struggle_Confidence, and offer decisions on the User's computer without making any network request.
8. THE Ghost_Extension SHALL keep all Struggle_Signals and Struggle_Confidence scores on the User's computer, without sending them in any network request, including Cloud_Model requests, and without syncing them to other devices or accounts.
9. IF at least one of a form field's type, label, name, or autocomplete attribute matches the design document's detection rules for Sensitive_Fields or for Payment_Fields, THEN THE Ghost_Extension SHALL treat that form field as that kind of field, even when the field's other attributes do not match.
10. THE Ghost_UI SHALL show each Safety_Note as one sentence of at most 20 words in Plain_Language.
11. THE Watcher SHALL replace with a placeholder, in the visible text that the Page_Outline contains, every number that matches the design document's patterns for payment card numbers and ID numbers.

### Requirement 7: Where the AI model runs

**User Story:** As a Caregiver, I want to choose whether the Ghost's AI runs on this computer or in the cloud, with this computer as the default, so that page text stays private unless we choose otherwise.

#### Acceptance Criteria

1. THE Caregiver_Panel SHALL provide the Model_Location setting with exactly two choices: On_Device_Model, with a Plain_Language label saying that the AI runs on this computer, and Cloud_Model, with a Plain_Language label saying that the AI runs online.
2. IF no Cloud_Model choice confirmed under criterion 4 is saved, including right after installation and when the saved Model_Location value is missing or is not one of the two choices, THEN THE Ghost_Extension SHALL use On_Device_Model as the Model_Location.
3. WHILE Model_Location is On_Device_Model, THE Ghost_Extension SHALL send no text taken from a Page, no Page_Outline, no Page_Summary, and no Guidance_Step off the User's computer, other than by handing a Caregiver_Message to the User's own email or messaging app under Requirement 9.
4. WHEN the User or Caregiver chooses Cloud_Model, THE Caregiver_Panel SHALL switch Model_Location to Cloud_Model only after the User or Caregiver confirms a Plain_Language explanation that names the Cloud_Model provider, says that only the Page_Outline of Pages with Share_Consent is sent, and says that passwords, card numbers, and other form field values are never sent.
5. WHILE Model_Location is Cloud_Model, THE Ghost_Extension SHALL send to the Cloud_Model only the Page_Outline of Pages covered by a Share_Consent within the limits of criterion 15, for Helper requests and Scam_Detector Ambiguous_Case checks alike.
6. WHILE Model_Location is Cloud_Model, THE Ghost_UI SHALL show in every Speech_Bubble, including each Unsolicited_Offer, a Plain_Language label that says the online helper is in use.
7. THE Ghost_Extension SHALL store the Cloud_Model API key only in extension storage on the User's computer, send the key only to the Cloud_Model provider, and keep the key out of host Pages, logs, the Warning_History, and Caregiver_Messages.
8. WHEN Chrome starts with the Ghost_Extension turned on, the Ghost_Extension is installed or turned on, the Caregiver_Panel opens, or an On_Device_Model download starts or ends, THE Ghost_Extension SHALL check the On_Device_Status on the User's computer.
9. WHILE the Caregiver_Panel is open, WHEN a check under criterion 8 finishes, THE Caregiver_Panel SHALL show the On_Device_Status that the check found, in Plain_Language, within 2 seconds.
10. WHILE the On_Device_Status is "needs a download", THE Caregiver_Panel SHALL show a button that starts the On_Device_Model download.
11. WHILE Model_Location is On_Device_Model, IF the On_Device_Status is not "ready" or an On_Device_Model request returns an error, THEN THE Helper SHALL produce the requested Page_Summary or Guidance_Steps with the Local_Fallback.
12. WHILE the Helper uses the Local_Fallback, THE Ghost_Extension SHALL keep struggle detection, Unsolicited_Offers, Page_Summaries, Show_Me_Mode, Scam_Warnings, the Ask_Someone_Button, and Voice_Output working as Requirements 1 to 5, 8, 9, and 12 describe.
13. WHILE Model_Location is On_Device_Model and the On_Device_Status is "cannot run", THE Caregiver_Panel SHALL explain in Plain_Language that this computer cannot run the On_Device_Model, that the help listed in criterion 12 still works without the On_Device_Model, and that the Cloud_Model is an option.
14. WHILE Model_Location is Cloud_Model, IF a Cloud_Model request returns an error, cannot reach the Cloud_Model provider, or gets no answer within 10 seconds of being sent, THEN THE Helper SHALL produce the requested Page_Summary or Guidance_Steps with the On_Device_Model, or with the Local_Fallback when the On_Device_Status is not "ready" or the On_Device_Model returns an error.
15. THE Ghost_Extension SHALL limit each Share_Consent to the Page and the browser tab where the User gave the Share_Consent, and to the time until that tab shows a Page with a different Page_Key or closes.
16. IF the User or Caregiver confirms the explanation in criterion 4 while no Cloud_Model API key is entered, THEN THE Caregiver_Panel SHALL keep Model_Location at On_Device_Model and show a Plain_Language message that asks for the Cloud_Model API key.
17. IF an On_Device_Model download stops without finishing, THEN THE Caregiver_Panel SHALL show a Plain_Language message that the download did not finish.

### Requirement 8: Core scam safety nets

**User Story:** As a User, I want the Ghost to warn me calmly when a site looks like a scam, so that I can stop before I lose money or personal details.

#### Acceptance Criteria

1. WHEN a browser tab loads a Page whose domain is a Lookalike_Domain, THE Scam_Detector SHALL show the lookalike-site Scam_Warning "This site might not be the real <brand>. Close it and type the address yourself." no later than 1 second after the browser finishes parsing the Page's HTML document, with <brand> replaced by the name of the Brand_List brand that the domain resembles under the design document's Lookalike_Domain transformation rules.
2. WHEN a browser tab loads a Page whose domain is a Real_Brand_Domain, THE Scam_Detector SHALL show zero lookalike-site Scam_Warnings for that Page, whatever any AI_Model answers about that Page.
3. WHEN the Local_Scam_Rules match a Tech_Support_Scam_Pattern on a Page, THE Scam_Detector SHALL show the tech-support Scam_Warning "This page might be a fake computer alert. Real companies don't do this. Close the tab and don't call the number." no later than 2 seconds after the Tech_Support_Scam_Pattern appears on the Page.
4. THE Scam_Detector SHALL run the Local_Scam_Rules on each Page before making any AI_Model request about that Page.
5. THE Scam_Detector SHALL run each domain check against the Brand_List bundled with the Ghost_Extension, without sending the Page's URL or domain over the network for that check.
6. THE Scam_Detector SHALL make an AI_Model request about a Page only when the Local_Scam_Rules find an Ambiguous_Case on that Page.
7. WHEN the Scam_Detector asks an AI_Model to confirm an Ambiguous_Case, THE Scam_Detector SHALL give the AI_Model only the Page_Outline of that Page, under the Model_Location rules in Requirement 7.
8. IF no AI_Model is available or allowed for an Ambiguous_Case under the Model_Location rules in Requirement 7, or the AI_Model gives no answer that confirms or rejects the Ambiguous_Case within 20 seconds of the request, THEN THE Scam_Detector SHALL decide whether to show the Scam_Warning for that Ambiguous_Case with the Local_Scam_Rules alone, following the Ambiguous_Case rules in the design document.
9. THE Scam_Detector SHALL word every statement in a Scam_Warning about whether the Page or the site is a scam, is fake, or is the real brand as a likelihood, with a word such as "might" or "looks like", and never as a certainty such as "This is a scam".
10. THE Scam_Detector SHALL word each Scam_Warning in Plain_Language, in at most 3 sentences and at most 25 words, with at least one sentence that names what looks unsafe and at least one sentence that tells the User what to do instead.
11. THE Ghost_UI SHALL show each Scam_Warning in Calm_Style, where a Brand_List brand name written in the brand's usual capitalization, such as "USPS", does not count as an all-capital word.
12. WHILE a Scam_Warning is shown, THE Ghost_UI SHALL keep the Page responding to the User's scrolling, clicks, and key presses outside the Ghost and the Speech_Bubble, with the Ghost and the Speech_Bubble together covering at most half of the visible Page area.
13. THE Ghost_UI SHALL show each Scam_Warning without moving keyboard focus away from the element that has keyboard focus when the Scam_Warning appears.
14. WHEN the User activates the dismiss button of a Scam_Warning by click or keyboard, or presses the Esc key while that Scam_Warning is shown, THE Ghost_UI SHALL close that Scam_Warning.
15. WHEN the User closes a Scam_Warning on a Page under criterion 14, THE Scam_Detector SHALL show no Scam_Warning of the same warning type on any Page with the same Page_Key, in any browser tab, for at least 10 minutes after the close.
16. WHILE Quiet_Mode is on, THE Scam_Detector SHALL keep showing Scam_Warnings.
17. WHEN an AI_Model answers an Ambiguous_Case within 20 seconds of the request, THE Scam_Detector SHALL show the Scam_Warning for the kind of scam whose signs the Local_Scam_Rules found if the answer confirms that scam, and show no Scam_Warning for that Ambiguous_Case if the answer rejects it.
18. THE Ghost_UI SHALL keep each Scam_Warning shown, without hiding it behind or replacing it with other Ghost_UI content, until the User closes the Scam_Warning or the browser tab moves to a different Page.
19. WHILE a Page is in full-screen mode, THE Ghost_UI SHALL show each Scam_Warning for that Page in front of the full-screen content.
20. WHILE Model_Location is Cloud_Model, IF the Local_Scam_Rules find an Ambiguous_Case on a Page that has no Share_Consent, THEN THE Scam_Detector SHALL ask the On_Device_Model to confirm the Ambiguous_Case when the On_Device_Status is "ready", and decide the Ambiguous_Case under criterion 8 otherwise.

### Requirement 9: Ask someone I trust

**User Story:** As a User, I want to send a short, safe summary to someone I trust when a page worries me, so that I can check with that person before I continue.

#### Acceptance Criteria

1. WHEN the Ghost_UI shows a Scam_Warning or the User Summons the Ghost, THE Ghost_UI SHALL show the Ask_Someone_Button in the Speech_Bubble that shows the Scam_Warning or that opens for the Summon, including while that Speech_Bubble shows any of these Requirement 4 messages: the waiting message, the Page_Summary, or the message that the Ghost could not read the Page.
2. WHEN the User activates the Ask_Someone_Button, THE Ghost_UI SHALL show the Message_Preview in the Speech_Bubble with the complete text of the Caregiver_Message, the Copy choice, and one send choice for each Caregiver contact detail stored in the Caregiver_Panel: send by email for the email address, and send by text message for the phone number.
3. WHEN the User chooses send by email, THE Ghost_Extension SHALL open a new email in the User's default email app, addressed to the Caregiver's email address stored in the Caregiver_Panel and with the Caregiver_Message text shown in the Message_Preview as the email body.
4. WHEN the User chooses send by text message, THE Ghost_Extension SHALL open a new text message in the User's default messaging app, addressed to the Caregiver's phone number stored in the Caregiver_Panel and with the Caregiver_Message text shown in the Message_Preview as the message text.
5. WHEN the User chooses Copy, THE Ghost_UI SHALL copy the Caregiver_Message text shown in the Message_Preview to the clipboard and show a Plain_Language confirmation in the Message_Preview, until the Message_Preview closes, that the Caregiver_Message was copied.
6. THE Ghost_Extension SHALL send zero Caregiver_Messages itself, leaving the press of Send in the User's own email or messaging app as the only step that sends a Caregiver_Message.
7. IF the Caregiver_Panel holds no Caregiver email address or no Caregiver phone number, THEN THE Ghost_UI SHALL show one Plain_Language message in the Message_Preview that names each missing contact detail and says that it can be added in the Caregiver_Panel.
8. THE Ghost_Extension SHALL keep every value from a Sensitive_Field or Payment_Field out of the Caregiver_Message wherever the Caregiver_Message appears: in the Message_Preview, in every part of the email, in the text message, and in the copied text.
9. THE Ghost_Extension SHALL describe in each Caregiver_Message the kinds of information that the editable fields on the Page ask for, naming each kind of Sensitive_Field among them, in general words such as "a bank code" or "card details" instead of any form field value.
10. THE Ghost_Extension SHALL identify the Page in each Caregiver_Message only by the Page's domain, meaning the host name in the Page's URL (for example "login.amazon-refund.help"), without the rest of the URL and without the Page's title.
11. THE Ghost_Extension SHALL write each Caregiver_Message in Plain_Language, in at most 3 sentences and at most 40 words, with a last sentence that asks the Caregiver whether it is OK for the User to continue.
12. THE Ghost_Extension SHALL provide the Ask_Someone_Button feature with zero network requests to any server operated for the Ghost_Extension.
13. WHEN the User chooses send by email or send by text message, THE Ghost_UI SHALL keep the Message_Preview open with the Copy choice and add a Plain_Language note telling the User to press Send in the app that opened, or to use Copy if no new message opened.
14. WHEN the User activates the Ask_Someone_Button shown with a Scam_Warning, THE Ghost_Extension SHALL state in the Caregiver_Message the concern that the Scam_Warning names under Requirement 8 criterion 10, phrased as a likelihood, such as "this site might not be the real Amazon".
15. IF the Ghost_UI cannot copy the Caregiver_Message to the clipboard, THEN THE Ghost_UI SHALL show a Plain_Language message in the Message_Preview that the copy did not work, in place of the copy confirmation.

### Requirement 10: Warning history

**User Story:** As a Caregiver, I want to review the warnings the Ghost has shown, so that I can talk about risky sites with the User.

#### Acceptance Criteria

1. WHEN the Ghost_UI shows a Scam_Warning, THE Scam_Detector SHALL add exactly one entry to the Warning_History within 2 seconds, with the date and time at which the Ghost_UI showed the Scam_Warning, the Page's domain, the warning type (lookalike-site, tech-support scam, or the Stretch_Warning's name in Requirement 11, such as insecure-page), and the warning text that the Ghost_UI showed.
2. THE Ghost_Extension SHALL keep the Warning_History only on the User's computer, without syncing the Warning_History to other devices or accounts and without sending any Warning_History entry over the network.
3. WHEN the User or Caregiver opens the Warning_History in the Caregiver_Panel, THE Caregiver_Panel SHALL list every Warning_History entry in order from newest to oldest by date and time.
4. THE Scam_Detector SHALL record in the Warning_History only the host name of the Page's URL as the Page's domain, such as "login.paypa1.com", without any other part of the URL and without any form field value.
5. THE Ghost_Extension SHALL keep at least the 1,000 most recent Warning_History entries across browser restarts.
6. THE Caregiver_Panel SHALL show each Warning_History entry with the date and time to the minute in the time zone set on the User's computer, the Page's domain as plain text that opens no web page when clicked, the warning type in Plain_Language, and the warning text.
7. WHILE the Warning_History has no entries, THE Caregiver_Panel SHALL show a Plain_Language message in place of the entry list saying that no Scam_Warnings have been shown yet.

### Requirement 11: Optional stretch scam warnings

**User Story:** As a User, I want extra warnings for other common scam tricks, so that I am protected in more situations. These warnings are optional stretch goals, and the core release can ship without them.

#### Acceptance Criteria

1. WHERE the insecure-page Stretch_Warning is included, WHEN a Page loaded over HTTP instead of HTTPS shows an editable Sensitive_Field, THE Scam_Detector SHALL show a Stretch_Warning that says the Page's connection is not secure.
2. WHERE the scam-payment Stretch_Warning is included, WHEN a Page tells the User to pay, or to send money, with gift cards or gift card codes, with cryptocurrency, or by wire transfer or bank transfer to an individual, THE Scam_Detector SHALL show a Stretch_Warning that names the payment method and says that scammers often ask for that payment method.
3. WHERE the remote-access Stretch_Warning is included, WHEN a Page tells the User to install Remote_Access_Software or the User starts downloading an installer for Remote_Access_Software, THE Scam_Detector SHALL show a Stretch_Warning that says the software would let another person control the User's computer and that includes the sentence "Only do this if you called them first."
4. WHERE the one-time-code Stretch_Warning is included, WHEN a Page outside a Login_Flow asks the User for a one-time code sent by text message, email, or app, for a PIN, or for password-reset details such as security-question answers, THE Scam_Detector SHALL show a Stretch_Warning that includes the sentence "Your bank will never ask you for this code."
5. WHERE the pressure-language Stretch_Warning is included, WHEN a Page shows Pressure_Language, THE Scam_Detector SHALL show the Stretch_Warning "This page is trying to rush you. It's OK to stop and ask someone."
6. WHERE the unexpected-download Stretch_Warning is included, WHEN an Unexpected_Download starts, THE Scam_Detector SHALL show a Stretch_Warning that asks whether the User meant to download the file.
7. WHERE the email-link Stretch_Warning is included, WHEN the User opens a Login_Page by following a link in an email or a text message, THE Scam_Detector SHALL show a Stretch_Warning that suggests opening the site from a bookmark instead of from the link.
8. WHERE the checkout-check Stretch_Warning is included, WHEN a Page that asks for payment shows a total above the large-payment limit that the design document sets, or shows a subscription checkbox or switch that is on without the User having turned it on, THE Scam_Detector SHALL show a Stretch_Warning that states in Plain_Language the total to pay and, for such a subscription, the repeating amount and how often the payment repeats, or that the Page does not show these terms.
9. WHERE any Stretch_Warning is included, THE Ghost_Extension SHALL apply Requirement 8 criteria 9 to 20 and Requirement 10 to that Stretch_Warning.
10. WHERE any Stretch_Warning is included, WHEN the trigger of that Stretch_Warning in criteria 1 to 8 occurs on a Page that is not an Ambiguous_Case, THE Scam_Detector SHALL show that Stretch_Warning within 1 second after the trigger occurs.
11. WHERE the remote-access Stretch_Warning or the unexpected-download Stretch_Warning is included, THE Ghost_Extension SHALL leave the pausing, cancelling, opening, and deleting of every download to the User.

### Requirement 12: Voice output

**User Story:** As a User with poor eyesight, I want the Ghost to read its messages aloud, so that I don't have to read small text.

#### Acceptance Criteria

1. WHILE Voice_Output is on, WHEN the Ghost_UI shows new text in a Speech_Bubble on a Visible_Page, such as a Page_Summary or the next Guidance_Step instruction, THE Ghost_UI SHALL start reading that text aloud within 2 seconds, in the order shown, without button labels or the online-helper label in Requirement 7 criterion 6.
2. THE Ghost_UI SHALL read text aloud only with Local_Voices, in both Model_Location choices, and read nothing aloud when no Local_Voice is available.
3. IF no Local_Voice is available on the User's computer, THEN THE Caregiver_Panel SHALL show a Plain_Language message next to the Voice_Output setting that says voice is unavailable on this computer.
4. WHILE the Ghost_UI reads a Speech_Bubble's text aloud, THE Ghost_UI SHALL show a stop-speaking button in that Speech_Bubble.
5. WHEN the User activates the stop-speaking button, THE Ghost_UI SHALL stop reading aloud within 1 second, leaving the Speech_Bubble open and the Voice_Output setting unchanged.
6. WHEN a Speech_Bubble that the Ghost_UI is reading aloud closes or its Page stops being a Visible_Page, for example because the User closes the Speech_Bubble, switches tabs, moves to a different Page, or closes the tab, THE Ghost_UI SHALL stop reading that Speech_Bubble aloud within 1 second.
7. THE Ghost_UI SHALL let the User give every answer to the Ghost, such as accepting or dismissing an offer or choosing a send option, by click or keyboard, so that no answer needs the User's voice.
8. THE Ghost_Extension SHALL request no microphone permission in the extension manifest and no microphone access at runtime, apart from the request that criterion 9 allows in the Voice_Input stretch feature.
9. WHERE the Voice_Input stretch feature is included, THE Ghost_Extension SHALL ask for microphone access only after the User turns Voice_Input on.
10. WHERE the Voice_Input stretch feature is included, THE Ghost_Extension SHALL recognize speech on the User's computer, sending no microphone audio or recognized words over the network.
11. WHEN the Ghost_UI starts reading new text aloud while earlier text is still being read aloud, THE Ghost_UI SHALL stop reading the earlier text first, without resuming it later, so that the User hears one text at a time.
12. WHILE Voice_Output is on, IF the Ghost_UI shows new text in a Speech_Bubble on a Page that is not a Visible_Page, THEN THE Ghost_UI SHALL wait until that Page becomes a Visible_Page before reading aloud, and then start reading the text that the Speech_Bubble shows at that moment within 2 seconds.

### Requirement 13: Caregiver settings panel

**User Story:** As a Caregiver, I want one simple settings panel, so that I can set up the Ghost to suit the User.

#### Acceptance Criteria

1. THE Caregiver_Panel SHALL show each of these settings with its current value and a control that lets the User or Caregiver change it: Offer_Budget, Hesitation_Time, Abandon_Time, Voice_Output, Text_Size, Quiet_Mode, Model_Location, the Cloud_Model API key, and the Caregiver contact details (the Caregiver's name, email address, and phone number), where the current value shown for the Cloud_Model API key is only whether a key is saved, without the key's characters.
2. WHEN the Ghost_Extension is installed, THE Ghost_Extension SHALL set Quiet_Mode to off, Text_Size to 100%, the Cloud_Model API key and the Caregiver contact details to empty, the Offer_Budget and Model_Location to the defaults in Requirement 3 criterion 2 and Requirement 7 criterion 2, and Hesitation_Time, Abandon_Time, and Voice_Output to the default values that the design document sets.
3. THE Ghost_Extension SHALL store every setting in criterion 1 only on the User's computer, without syncing any setting to other devices or accounts, including when the User is signed in to Chrome with sync turned on.
4. WHEN the User or Caregiver changes a setting to a value that criterion 6 accepts, THE Ghost_Extension SHALL apply the new value in every open tab within 2 seconds, without the User reloading any Page.
5. IF the User or Caregiver enters a value that criterion 6 does not accept for that setting, THEN THE Caregiver_Panel SHALL leave the saved value of that setting unchanged and show a Plain_Language message that names the setting and states its allowed range or format.
6. THE Caregiver_Panel SHALL accept these values: for Offer_Budget, the values that Requirement 3 criterion 3 allows; for Hesitation_Time and Abandon_Time, values within the ranges that the design document sets; for Voice_Output and Quiet_Mode, on or off; for Text_Size, a whole-number percentage from 100% to 200%; for Model_Location, one of the two choices in Requirement 7 criterion 1; for the Cloud_Model API key, empty or a key in the format of the Cloud_Model provider that the design document selects; for the Caregiver's name, empty or up to 50 characters; for the Caregiver's email address, empty or up to 254 characters with no spaces, exactly one @, at least one character before the @, and at least one dot after the @; and for the Caregiver's phone number, empty or 7 to 15 digits with an optional + as the first character and no other characters except spaces, hyphens, dots, and brackets.
7. THE Ghost_Extension SHALL keep each saved setting value until the User or Caregiver changes it, including after Chrome restarts and after the Ghost_Extension is updated.
8. WHEN the User or Caregiver chooses the Ghost_Extension's options in Chrome, from the right-click menu of the browser toolbar button or from Chrome's extensions page, THE Ghost_Extension SHALL open the Caregiver_Panel.

### Requirement 14: Accessibility of the helper itself

**User Story:** As a User with low vision, limited dexterity, or a screen reader, I want the Ghost itself to be easy to see, hear, and operate, so that the helper doesn't become another barrier.

#### Acceptance Criteria

1. THE Ghost_UI and the Caregiver_Panel SHALL meet every WCAG 2.2 Level A and Level AA success criterion, with the Ghost_UI assessed on the elements that the Ghost_UI adds to a Page and not on the host Page's own content.
2. THE Ghost_UI and the Caregiver_Panel SHALL place every control in the Tab and Shift+Tab focus order and let the User perform, with the keyboard alone, every action that a pointing device can perform on that control.
3. THE Ghost_UI and the Caregiver_Panel SHALL give every control an accessible name that contains the control's visible label text, or, for a control that shows no text, an accessible name that states the control's action.
4. WHEN the Ghost_UI shows an Unsolicited_Offer or a Scam_Warning, THE Ghost_UI SHALL make screen readers announce the full text of the Unsolicited_Offer or the Scam_Warning, followed by the Summon keyboard shortcut that moves keyboard focus to the Unsolicited_Offer or the Scam_Warning, without the User moving keyboard focus.
5. THE Ghost_UI and the Caregiver_Panel SHALL show all text, including large text and the text of controls in every state, at a contrast ratio of at least 4.5:1 against the text's background, as WCAG 2.2 defines contrast ratio, with Ghost_UI text keeping that ratio whatever colors the host Page sets.
6. WHILE Text_Size is set to a value from 100% to 200%, THE Ghost_UI SHALL show all Ghost_UI text at that percentage of the Ghost_UI's default text size, whatever text size the host Page sets, with no truncated text, no Ghost_UI element overlapping Ghost_UI text, and all text and controls either inside the browser viewport or reachable by scrolling within the Speech_Bubble.
7. WHILE the operating system's reduced-motion preference is on, THE Ghost_UI SHALL make every change to the Ghost, the Speech_Bubble, the Spotlight, and the Page's scroll position in a single step, with no animation and no idle movement.
8. WHEN the User presses the Summon keyboard shortcut while an Unsolicited_Offer or a Scam_Warning is shown, THE Ghost_Extension SHALL respond only by moving keyboard focus into the Speech_Bubble of the Scam_Warning, or of the Unsolicited_Offer if no Scam_Warning is shown, without counting the key press as a Summon or as Share_Consent.
9. THE Ghost_UI SHALL apply Spooky_Styling only to the Ghost character.
10. THE Ghost_UI SHALL show all Speech_Bubble text in the sans-serif font that the design document names, on a fully opaque background, without glow, shadow, blur, animation, or letter-by-letter reveal of the text, whatever fonts and colors the host Page sets.
11. WHEN the User Summons the Ghost with the keyboard shortcut, THE Ghost_UI SHALL move keyboard focus into the Speech_Bubble.
12. WHEN the Ghost_UI shows message text in a Speech_Bubble other than an Unsolicited_Offer or a Scam_Warning, such as the waiting message, a Page_Summary, or a Guidance_Step instruction, THE Ghost_UI SHALL make screen readers announce that text without the User moving keyboard focus.
13. WHEN a Speech_Bubble that contains keyboard focus closes, THE Ghost_UI SHALL move keyboard focus to the element that had keyboard focus just before focus moved into the Speech_Bubble.

### Requirement 15: Character and trademark

**User Story:** As the Project_Team, I want an original character and no Microsoft assets in the product, so that the entry respects Microsoft's trademarks.

#### Acceptance Criteria

1. THE Ghost_UI SHALL show the Ghost using only the Ghost animation states generated from the Ghost_Sprite_Source.
2. THE Ghost_Extension SHALL ship without any image, sprite, or sound file that is copied, traced, redrawn, or edited from Microsoft artwork or audio, including the Office Assistant characters and their sounds.
3. THE Ghost_Extension SHALL use a product name that contains no Microsoft_Mark wherever Chrome, the Ghost_UI, or the Caregiver_Panel shows the product name, including the extension name and the toolbar tooltip.
4. THE Project_Story SHALL contain no Microsoft_Mark.
5. THE Ghost_Extension SHALL keep every Microsoft_Mark out of the Built_In_Text.
6. THE Helper SHALL include a Microsoft_Mark in a Page_Summary or a Guidance_Step instruction only where the Page_Outline of the current Page contains that Microsoft_Mark.
7. THE Project_Story SHALL name the product and the project only as "Kindly Ghost".

### Requirement 16: Development workflow and hackathon delivery

**User Story:** As the Project_Team, I want the Repository, the Kiro setup, and the submission materials to meet the hackathon rules, so that the entry is complete and on time.

#### Acceptance Criteria

1. THE Repository SHALL include an open-source license file at the repository root.
2. THE Repository SHALL keep the `.kiro` folder committed at the repository root, with no `.gitignore` rule that excludes `.kiro`.
3. THE Repository SHALL hold the requirements, design, and tasks documents for the Ghost_Extension under `.kiro/specs/kindly-ghost/`.
4. THE Repository SHALL hold steering documents under `.kiro/steering/` for the plain-language rules (reading age, tone, and the rule that the Ghost acts only through the User) and for the accessibility rules (a WCAG checklist).
5. WHEN a developer saves an Interruption_Governor source file, THE Kiro_Hooks SHALL run the Interruption_Governor property tests (correctness properties 1 to 4).
6. WHEN a developer changes a Ghost_UI file, THE Kiro_Hooks SHALL run an axe accessibility scan of the Ghost_UI.
7. WHEN a developer changes the Ghost_Sprite_Source, THE Kiro_Hooks SHALL regenerate every Ghost animation state from the Ghost_Sprite_Source.
8. WHEN a developer makes a commit, THE Property_Test_Suite SHALL run the property-based tests for every correctness property in the design document, including the 9 source correctness properties.
9. THE Repository SHALL include a browser or DOM MCP server setup that replays recorded "stuck" sessions against the Watcher during development.
10. THE Project_Team SHALL test the Ghost_Extension end to end on three real-world flows: a government form, an online shop checkout, and a cookie wall followed by a login.
11. THE Project_Team SHALL test the core Scam_Warnings on a fake tech-support page and a phishing login page that the Project_Team hosts.
12. THE Project_Team SHALL check the Ghost_UI and the Caregiver_Panel with an axe scan, a keyboard-only pass, and a screen-reader pass.
13. THE Project_Story SHALL include a demo video shorter than 3 minutes, a README, and a Kiro write-up that describes how specs, steering, hooks, property-based tests, MCP, and (if used) Kiro Crew built the Ghost_Extension.
14. WHERE the Project_Team enters the bonus prizes, THE Project_Team SHALL publish a blog post and social posts about the entry.
15. THE Project_Team SHALL submit the entry before December 4, 2026, 2:00 PM Pacific Time.
16. THE Property_Test_Suite SHALL contain at least one property-based test for each correctness property in the design document.
17. WHEN the Project_Team submits the entry, THE Project_Team SHALL choose the Kiroween 2026 Resurrection category for the entry.
