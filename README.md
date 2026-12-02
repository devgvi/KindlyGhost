# Kindly Ghost

Kindly Ghost is a Chrome extension for adults aged 65 and over and other people who find
websites hard to use. A small, friendly ghost helps you step by step when a page is tricky. It
also warns you when a page might be a scam. The Ghost only points and explains. It never
clicks, types, submits a form, or leaves a page for you. You stay in charge.

A family member or carer can set it up with you. The Ghost speaks plain English at reading
grade 7 or lower.

## For judges

Kindly Ghost is a Kiroween 2026 Resurrection entry for desktop Google Chrome. It brings back
proactive help in a form that waits, explains, and never acts for the User. To try it, follow
[Build and load it](#build-and-load-it). Read [how Kiro built it](docs/kiro-writeup.md) for the
spec, steering, hooks, MCP replay, and property tests.

## What it does

**Help when you are stuck**

- The Ghost watches for signs that you are stuck: a long pause on a form, the same thing
  clicked three times in two seconds, the same page error twice, or a form left half done. It
  then offers help once, calmly.
- It never nags. By default it offers at most 3 times an hour (you can set 0 to 10). It never
  offers while you are typing. After you dismiss an offer, it waits 10 minutes on that page.
  Esc or one click dismisses an offer. Quiet mode turns offers off.
- If you accept, it tells you in one to three short sentences what the page wants. "Show me"
  then walks you through the page one step at a time, with a spotlight on the right box or
  button. It moves on after you act. If the page shows an error for a box, it quotes the error
  and explains it.
- Safety notes appear next to password, card, and similar boxes, such as "Only type this if the
  address bar shows the website you meant to visit."

**Ask the Ghost**

- Type a question in the "Ask the Ghost" box, or press "Talk to the Ghost" and say it. The
  answer quotes the page's own words, and the spotlight shows the box or button it means. Voice
  questions need Gemini and the "Talk to me" setting.
- "Is this safe?" looks at the page for warning signs and gives a calm verdict with the signs it
  found. It uses the address checks and the scam rules below, and with an AI it also reads the
  page text. Without an AI it says: "I found no known warning signs, but that doesn't mean
  it's safe."
- "Ask the Ghost about this" explains words you select. Right-click the selection and choose the
  item, or press Alt+Shift+E (Option+Shift+E on a Mac). It needs an AI.
- "My details" is a copy card. You save your name, address, postcode, phone, and email in
  settings. When a step points at a matching box, the Ghost shows "Your postcode: SW1A 1AA"
  with a "Copy it" button. You paste it yourself. It never types for you, and it never offers
  card, ID, password, or code boxes.
- A small Ghost button sits in a corner of every page. Click it, press the toolbar button, or
  press Alt+Shift+H to ask for help at any time.

**Scam safety nets**

- Lookalike addresses, such as `paypa1.com`. The Ghost shows a warning card on a page that
  loads. When Chrome can't load the page, a small popup shows the warning instead.
- Sign-in pages that name a well-known brand on another address.
- Fake tech-support alerts: a phone number, a countdown, a full-screen page, or a page that
  won't let you leave.
- Three rule-based warnings: a request to pay by gift card, cryptocurrency, or transfer to a
  person; a request to read out a one-time code or PIN; and pressure words such as "act now"
  together with a payment or password request.
- Every warning says what looks unsafe and what to do. Wording uses "might" and "looks like",
  never "this is a scam". Warnings show even in Quiet mode.
- "Ask someone I trust" writes a short message in your voice for a family member or friend. It
  holds no card numbers, passwords, or other private values. Send it by email or text message,
  or copy it. Windows has no text-message link, so there you get email and copy.

**Voice and settings**

- With Gemini chosen, "Read my words out loud" uses Gemini's natural voice. If it can't play,
  the Ghost stays quiet and keeps the words on screen, unless you turn on the computer's voice.
  Without Gemini, the computer's own voice reads.
- A first-run welcome opens in a new tab after install, in five short steps. "Show me the
  welcome again" is on the settings page.
- Settings show the simple choices first: text size (100% to 200%), voice, who to ask for help,
  Quiet mode, the corner button, My details, and websites you trust. Everything else is under
  "More settings": offers each hour, the two waits, and the AI helper.
- Websites you trust get no address or brand warnings.

## Build and load it

You need Node.js 24 or later and Google Chrome.

```sh
npm install
npm run build
```

`npm run build` type-checks the code and writes the extension to `dist/`. To load it:

1. Open `chrome://extensions` in Chrome.
2. Turn on "Developer mode" in the top right corner.
3. Click "Load unpacked" and choose the `dist/` folder.
4. Pin Kindly Ghost to the toolbar.

Right-click the toolbar button and choose "Options" to open the settings.

## The AI choices and what they send

Settings has two choices under "AI helper".

**AI on this computer** (the default). Chrome's built-in model, Gemini Nano, runs on your
computer and sends nothing out. If Chrome can't run it, the Ghost uses simple rules, which also
send nothing. Nothing leaves your computer unless you choose Gemini.

**Gemini online.** You paste a free key from Google AI Studio. Then the extension sends Google:

- the page outline (page text, labels, and the kinds of boxes, with card and ID numbers
  removed);
- the words you selected, when you use "Ask the Ghost about this";
- your typed or spoken question, and the recording only while you press the microphone;
- the Ghost's own words, when Gemini's natural voice reads them.

It never sends what you type into boxes. It never sends My details or your contacts.

A free key may let Google use what it receives to improve its products. A paid key may not.
Check Google's current terms. The settings page asks you to confirm before it turns Gemini on.

**Limits of the on-device AI.** It needs a recent desktop Chrome (the Prompt API works in
extensions from Chrome 138), at least 22 GB of free disk space, and either a graphics chip with
more than 4 GB of memory or 16 GB of RAM and 4 processor cores. A work or school policy may turn
it off (the settings page says how to look, and Kindly Ghost cannot change it). Chrome may also say "unavailable" without a reason. See
[docs/on-device-ai.md](docs/on-device-ai.md).

**The Gemini key.** It is stored in `chrome.storage.local` on this computer. It is never sent to
a web page or tab, never put in a URL, and never logged. It goes to Google only in the
`x-goog-api-key` header.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Saves your settings, My details, and the key on this computer |
| `scripting` | Puts the Ghost into tabs that were open before you installed it |
| `offscreen` | A hidden page plays Gemini's voice, records your voice question, and runs the on-device AI |
| `contextMenus` | The "Ask the Ghost about this" item on selected text |
| Access to all websites | The Ghost has to read the page you are on to help with it |

Extension pages may connect only to the extension itself and to Google's Gemini address.
Selected text is read only when you choose the menu item or press Alt+Shift+E. Words selected
inside a box you type in are never read. Only a short code made from them stays in memory for a
few minutes, so the same question gets the same answer.

## Tests and checks

| Command | What it does |
|---|---|
| `npm test` | Unit tests and property tests (Vitest, fast-check) |
| `npm run test:governor` | The Governor property tests, 1 to 4 and 10 to 12 |
| `npm run test:axe` | Builds the test build and runs an axe accessibility scan |
| `npx playwright test` | End-to-end tests in Chromium, with a local Gemini stand-in |
| `npm run lint`, `npm run typecheck` | ESLint and the TypeScript compiler |
| `npm run check:addresses` | Runs the lookalike check on real phishing and top-site host names |
| `npm run check:real-sites` | Asks real questions on real sites. Needs `GEMINI_API_KEY` |
| `npm run check:gemini` | Times each Gemini model. Needs `GEMINI_API_KEY` |
| `npm run record:demo` | Records the demo video with recorded answers and no sound |
| `npm run dev:browser` | Opens Chrome with the dev build and a debugging port |

`record:demo` takes options after `--`. `--live` uses the real Gemini for answers. Without `--live`, the two story scenes
on real websites use recorded page-grounded example answers, visibly marked "recorded example", so a no-key review still
shows Margaret reaching the right control. `--stand-in` keeps the deliberately empty answer path for testing retries.
`--narrate` adds a narration in Gemini's voice. `--fake-narration` mixes a test tone and calls no API. It needs
ffmpeg. The key is never printed or saved. `--real-sites`, `--more-sites`, and `--full` are explained below.

With `--narrate`, the run stops with a non-zero exit code and writes no video if a scene has no
audio (add `--allow-silent` to write it anyway) or if the video is over 175 s (add `--allow-long`).
Audio already made is kept, so run the same command again to finish.

`--mac-voice` (Macs only) makes the sound with the built-in `say` command, with no key and no
request. Alone, it reads every scene. With `--narrate`, it keeps the Gemini audio already saved in
`demo/narration/` and fills only the gaps (Gemini is not asked). It picks Samantha, Ava, Allison,
Serena, or Daniel, whichever is installed first (Premium and Enhanced versions first), or the
default voice, and prints the name. The files are kept in `demo/narration-mac/`. This voice
sounds less natural than Gemini's voice. Run again with `--narrate` later to replace it. Every
voice is levelled to about -16 LUFS in the final mix. The run prints the mean volume of the sound
and warns if it is below -30 dB. The `--fake-narration` tone is about -20 dB and is named "test
tone, not a voice" in the report.

The demo video tells one story (tasks 41.1 to 42.4), with one second of calm between ideas. The title slide says
who Kindly Ghost is for, older people and people with a disability, and shows the Ghost pointing at a button from the
first frame. The next slide says what old idea it brings back and what it fixes. Then Margaret, who is 78, is invited to
a wedding in Spain, so she needs a new passport and a present. On gov.uk a soft ring shows the small Ghost in the corner,
and she clicks it and asks. On our own copy of the passport form she waits without typing, and the Ghost offers help by
itself and says it out loud. In the demo the long pause is set to its 15-second minimum (the default is 45 seconds), and
the wait plays fast with a caption that says how long it was. "What about shopping?" leads to amazon.co.uk, where the
Ghost reads its answer out loud. Then "a fishy website, a pirate copy of a real one" leads to the lookalike page. Margaret
presses "Ask someone I trust". Her saved phone opens a text to Anna, with the number blurred, and Margaret presses Send in
her own text app. The video uses a local stand-in of that app, so no real text is sent. A feature montage then brings in
help, talk, safety, and control one panel at a time while the narrator speaks. Three slides follow: the tech under the hood,
how Kiro built it, and the end of her story. The poster
(`demo/kindly-ghost-demo-poster.png`) is a frame of the title slide once its parts have faded in. Other companies' logos
are blurred, and so are the pictures on the real websites. Our own pages are labelled "Our demo page". The numbers on
screen come from the World Health Organization's "Disability" fact sheet (1 in 6 people) and the FBI's 2025 Elder Fraud
Report (people over 60 in the United States lost about $7.7 billion to online crime).
Every scene has two narration parts, `before` and `after` (in `tools/demo-narration.ts` and `demo/narration.json`).
`before` starts 0.5 s into the scene, over its title card. `after` starts at the key moment. Each slide holds until
1.2 s after its narration ends.

The Ghost's own voice is in the video too. Playwright records no sound, so the recorder keeps each line that the extension
asks Gemini's speech model for, in `demo/ghost-voice/`, and plays it where its words show in the bubble. The narrator
waits until the Ghost has finished, and the subtitles mark its lines "Ghost:". With `--live` it is the Ghost's real
voice. Without `--live` a macOS voice that is not the narrator's stands in for it, and no request leaves the computer. A
line that is already in `demo/ghost-voice/` is never asked for again.

Two options help with testing: `--opening` records only the three opening slides into
`demo/opening/`, and `--reassemble` joins the clips of the last recording again, with no new recording.
`--real-sites` adds the two real websites of the story: gov.uk (passport page) and amazon.co.uk. Without `--live`, the
recorder gives each story site a recorded, page-grounded example answer and spotlight, visibly marked "recorded example",
so a review video never abandons Margaret's goal with "I can't find that on this page." With `--live`, Gemini gets up to
three fresh-page tries to reach the expected control. When all three fail, the video uses the same clearly marked recorded
example instead of showing a failure. `--more-sites` adds four more: nhs.uk ("find a GP" page), bbc.co.uk/news, ageuk.org.uk, and
nationwide.co.uk (a bank's front page, never signed in). The list is in
`tools/demo-real-sites.ts`. A site may change, so a scene may need a new address or a new target
later. A site that cannot load is skipped with a warning, and the rest of the video is still made.
The script never clicks a site's links or buttons, never types in its forms, and never signs in.

The video is paced calmly. No stretch plays faster than 2x, key moments play at normal speed, and
each scene holds for 1.2 seconds after its key moment. The one exception is the long pause on the passport form, which
plays fast like a time-lapse, with a caption. To keep to one story and stay at or under 175 seconds, the scenes "Stuck
on a form", "Always there", "A page error", "Ask the Ghost", "My details", "Ask the Ghost about this", "Careful with
passwords and cards", "No nagging", "Warnings", "Is this safe?", and "Settings" are not in the submission cut. They are
in the `--full` video, and the slide "All that Kindly Ghost does" names every feature. `--full` records every scene and all six real websites at the same pace, with no length limit.
It prints "full tour, not for the submission" and writes `demo/kindly-ghost-demo-full.mp4` (and its
own `.srt` file), so it never replaces `demo/kindly-ghost-demo.mp4`. The time budget is in
`tools/demo-budget.ts`, adds up to at most 170 seconds, and is printed at the start of each run. The
end of the run prints the final lengths and the fastest stretch of each scene. A better voice can be
added later.

With `--live`, the scenes wait for real Gemini answers while the Ghost shows "I'm reading this page. It
takes a few seconds." That waiting stretch is dull to watch, so it plays at up to 8x. The answer showing
and the 1.2 second pause stay at normal speed, and the 2x limit still holds for every other stretch and
for every run without `--live`. In a live scene the narration starts at the moment the answer shows, so
it never talks over the wait. The end of the run prints, for each scene, its raw length, its final
length, and its fastest stretch. If a live run would be over 175 seconds, it prints the three longest
scenes and "Run again without --live for the real-websites scenes, or use --allow-long", and it writes
no video. The recording with `--mac-voice` and no `--live` is for checking. A `--live` run with the
final voice is the last step.

### Final recording

The public submission video uses original local passport, gift-shop, and suspicious-message pages. This avoids showing
third-party trademarks in the video while still showing the extension working end to end. It uses `--submission`, which
writes its own `demo/kindly-ghost-submission.mp4` file. The live run asks the online helper for the two story answers and
asks its speech model for the Ghost's own lines. Those lines are kept, so a run again does not ask for them.

For the final no-brand video, set both keys in the terminal and run:

```
read -s GEMINI_API_KEY && export GEMINI_API_KEY
read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY
npm run record:demo -- --submission --live --elevenlabs
```

The final video uses ElevenLabs for the narrator and the online helper's voice for the Ghost. If a live answer does not
reach the correct control after three fresh-page tries, the recorder uses a visibly marked, page-grounded recorded example
rather than showing a failure. `--mac-voice` and `--fake-narration` are only for checking the mix without a key.

The key is set in that command only and is never saved in a file. Gemini's free speech limit may
stop the run. The audio already made is kept in `demo/narration/`, so run the same command again
later to finish: a scene already in the cache makes no new request.

#### With an ElevenLabs voice

`--elevenlabs` reads the narrator with ElevenLabs instead of the online helper's speech model. Set both keys in the terminal
first. Nothing shows while you type, and the keys are never saved in a file:

```
read -s GEMINI_API_KEY && export GEMINI_API_KEY
read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY
npm run record:demo -- --submission --live --elevenlabs
```

- `--live` needs `GEMINI_API_KEY`. With `--submission`, it gives the original local pages online-helper answers and its voice for the Ghost.
- `--elevenlabs` does not work with `--narrate`, `--mac-voice`, or `--fake-narration`. The run says so
  and stops before any request.
- The run makes one request for each narration line, with the model `eleven_multilingual_v2` and a slow,
  calm voice (speed 0.9). Before the first request it prints how many requests and characters it will
  use. ElevenLabs bills by characters, and the free plan has about 10,000 a month. The run warns when
  it needs more than 3,000.
- The audio is kept in `demo/narration-elevenlabs/`, so a run again makes no request for audio already
  made. If ElevenLabs stops the run, run the same command again.
- The default voice is Sarah. Set `ELEVENLABS_VOICE_ID` to use another voice. ElevenLabs says that its
  Default voices only work for accounts made before March 2026, and that Voice Library voices are not
  open to free-plan keys on the API. If the run says that your plan cannot use the voice, choose one
  that your plan can use.
- If a request fails, the run prints the reason that ElevenLabs gives. A refused option (the audio type,
  the speed, the text before or after a line, or the voice settings) is tried once more without it, and
  one plain line says what was left out.
- To join the clips of the last run again with no new recording and no request, for example after a fix to the mix, run
  `npm run record:demo -- --submission --reassemble --elevenlabs`. It needs no key when every line is already kept.
- To check the key and the voice with one small request, and to see the reason of a failure, run
  `npm run record:demo -- --elevenlabs --check-voice`. It writes `demo/voice-check.wav` and records nothing.

A commit runs `tools/pre-commit.sh`: it stops if Git ignores any file under `.kiro/`, then runs
every property test. `npm install` installs it into `.git/hooks/pre-commit` and never changes Git
config, so it works alongside Code Defender. To replay recorded "stuck" sessions with the
Playwright MCP server, see [docs/kiro-writeup.md](docs/kiro-writeup.md).

## Known limits

- The on-device AI and Gemini's voice are tested with fakes in automated tests, and by hand on
  one Mac.
- A free Gemini key can be busy or slow. The Ghost tries other models, says so, and keeps your
  question in the box.
- The lookalike check reads only the address. On 289 live phishing addresses it caught 4,
  because most don't copy a brand name. See the write-up for the numbers.
- A work or school policy can turn the on-device AI off. The policy is `GenAILocalFoundationalModelSettings`
  (see [Chromium issue 372806447](https://issues.chromium.org/issues/372806447)). Set to 1, it stops Chrome
  from downloading or using the local model, and only the person who runs the computer can change it.
- The Chrome setting names in "Show me how" came from one Chrome version, and Chrome changes them.
- English only.
- Windows has no text-message link in "Ask someone I trust".

## How it was built

See [docs/kiro-writeup.md](docs/kiro-writeup.md).

## License

MIT, see [LICENSE](LICENSE).
