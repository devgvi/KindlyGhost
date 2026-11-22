# Kindly Ghost

Kindly Ghost is a Chrome extension for adults aged 65 and over and other people who find
websites hard to use. A small, friendly ghost helps you step by step when a page is tricky. It
also warns you when a page might be a scam. The Ghost only points and explains. It never
clicks, types, submits a form, or leaves a page for you. You stay in charge.

A family member or carer can set it up with you. The Ghost speaks plain English at reading
grade 7 or lower.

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

`record:demo` takes options after `--`. `--live` uses the real Gemini for answers.
`--narrate` adds a narration in Gemini's voice. `--stand-in` runs the live checks against
recorded answers with no key. `--fake-narration` mixes a test tone and calls no API. It needs
ffmpeg. The key is never printed or saved.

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
