# How Kiro built Kindly Ghost

Kindly Ghost started as one source document, `Kindly Ghost — Spec.md`, of about 2,100 words.
It describes a calm ghost that helps older people through hard websites and warns them about
scams. Kiro turned that document into a spec, and the spec drove the rest of the work.

## Specs

The spec lives in `.kiro/specs/kindly-ghost/`:

- `requirements.md` holds the requirements, each with numbered acceptance criteria, and a
  glossary of terms such as Struggle_Signal, Unsolicited_Offer, and Local_Fallback.
- `design.md` describes each module, the correctness properties, the test plan, and the
  development tooling.
- `tasks.md` is the build plan. Each task names the criteria it covers and the design sections
  to read, so an agent can work on one task without reading the whole design.

The first plan had 123 tasks. That was too much for a hackathon, so we cut it to 15 larger
tasks that still deliver a working demo. The cut dropped depth, including the optional cloud
model.

The plan then grew again, from real use. Sections 16 to 27 of `tasks.md` came from testing in a
real Chrome and from the user's own feedback. They add Gemini online, questions by typing and
by voice, Gemini's natural voice, "Is this safe?", "Ask the Ghost about this", "My details", the
corner button, the welcome, and more scam checks. Three examples show how that worked:

- **A busy model (tasks 22.8 and 23.10).** `npm run check:gemini` showed that the larger Gemini
  models returned HTTP 503 "high demand", or no answer at all. We moved the fast Flash-Lite
  model to the front, and then made busy models cost seconds: the next model starts beside a
  slow one, and the first good answer wins.
- **An invented answer (task 23.7).** On a real passport page, "Where do I pay?" got an answer
  about paying by card, which the page never said. Now every question answer must carry a short
  quote from the page outline. An answer with no quote, or a quote that is not on the page, is
  rejected and the Ghost says "I can't find that on this page."
- **The sound page that never answered (task 24.8).** The "Try the voice" button was built to
  show each step of the voice. It showed that Google sent audio, and the sound page opened, but
  the sound page ignored the play message. Its check for who sent a message was too strict for a
  message from the service worker. The fix accepts any extension context without a tab, and adds
  a ready message and one retry.

## Steering documents

Two files in `.kiro/steering/` kept every agent to the same rules:

- `plain-language.md` is always included. It sets reading grade 7 or lower, short calm
  sentences, no exclamation marks, "might" or "looks like" in every scam claim, and no marks
  from other companies' assistants. It also says the Ghost acts only through the user: it
  points and explains, and never clicks, types, submits, or navigates.
- `accessibility.md` is included when files under `src/ui/` or `src/panel/` are in context. It
  is a WCAG 2.2 A and AA checklist: keyboard access, visible focus, 24 by 24 pixel targets, 4.5:1
  contrast, text at 200%, reduced motion, and no flashing.

Tests back the steering rules. `checkPlainLanguage()` scores the built-in text, and a
forbidden-name check scans it, the manifest, the README, and this write-up.

## Hooks

Three hook files in `.kiro/hooks/` run checks while we work:

| Hook file | Runs when | Command |
|---|---|---|
| `governor-properties.json` | A file under `src/governor/` is saved | `npm run test:governor` |
| `ghost-ui-axe.json` | A file under `src/ui/` is saved, created, or deleted | `npm run test:axe` |
| `sprite-regeneration.json` | `tools/sprites/ghost-source.svg` is saved | `npm run sprites` |

A Git pre-commit hook, installed into `.git/hooks/pre-commit` by `npm install`, stops a commit
if `.kiro/` is ignored and runs every property test. It works alongside Code Defender's hooks
because it never changes Git config.

## Property tests

Each property is one fast-check file, `tests/property/property-NN.test.ts`. These exist:

| # | What it guards |
|---|---|
| 1 | Offers stay within the hourly budget |
| 2 | No offer while the user is typing |
| 3 | A cooldown follows each offer |
| 4 | Quiet mode means no offers |
| 5 | Page outlines and every request builder hold no private values, including My details |
| 6 | Guidance steps point at real elements |
| 7 | The Ghost never acts on the page |
| 8 | No false alarm on real brands |
| 9 | Caregiver messages are redacted |
| 10 | The Governor gives the same answer for the same input |
| 11 | Offers follow live struggle confidence |
| 12 | No offer while a bubble shows, and no offer when a read fails |
| 14 | Every scam warning keeps to the wording limits |

Property 13 was planned and not built, so the numbers skip it. Properties 1 to 4 and 10 to 12
cover the Governor and run from its hook. All of them run on every commit and in `npm test`.

## MCP replay

`tests/sessions/` holds recorded "stuck" sessions on copies of three real flows: a government
form, a shop checkout, and a cookie wall followed by a login. Each file lists timed clicks,
pauses, and key-press counts, and the Struggle_Signals the Watcher should record.

The Kiro agent replays a session in a real browser through the Playwright MCP server, reads the
signals from the extension's session storage, and compares them with the file. The repository
does not hold `.kiro/settings/mcp.json`. Create it by hand with this content, which has no keys:

```json
{
  "mcpServers": {
    "playwright": {
      "command": "npx",
      "args": ["-y", "@playwright/mcp@0.0.85", "--cdp-endpoint=http://127.0.0.1:9222"],
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Then start the dev browser with `npm run dev:browser`, which opens port 9222. The Playwright
suite replays the same files, so a Watcher change that breaks a session also fails
`npx playwright test`. `tests/unit/mcp-replay.test.ts` fails until the file exists.

## What the tests didn't catch

Automated tests passed while real use still failed. Each failure below came from using the
extension in a real Chrome, and each led to a task:

- **The scripted fallback text.** When Gemini was busy, the simple-rules sentence showed up as
  if it were an answer to the question. Tests checked that the fallback ran, not that it read
  like a reply. Task 23.10 now says "Gemini is busy right now. Ask again in a minute." and keeps
  the question in the box.
- **The busy model.** The tests used a stand-in that always answered fast. Only the real
  `check:gemini` run showed 503s and 60-second silences. Lesson: time the real service.
- **The hidden sound-page messages.** Tests faked the message sender, so they never met Chrome's
  real sender rules. The "Try the voice" button, which shows each step, exposed the bug.
  Lesson: give each hard-to-test path a visible self-check.
- **Clipped bubble text.** jsdom does no layout, so unit tests could not see half-cut lines.
  Stills from the recorded demo showed them. Tasks 26.1 and 26.4 added real-browser layout
  checks at 1280 by 720 and 1024 by 600.
- **A box nobody could see.** On a real news site, the summary described a cookie box that was
  hidden (task 24.2). The outline now counts a dialog only when it is visible.
- **Flag names in guides.** The Chrome flags named in community guides were not in the user's
  Chrome (task 24.7). See `docs/on-device-ai.md`.

## What is checked by hand

The screen-reader pass, the final demo video, the blog and social posts, and the submission date
are on the release checklist in `design.md`. The on-device AI and Gemini's voice are tested with
fakes in automated tests, and by hand on one Mac.

## Real-site check

`npm run check:real-sites` opens a short list of ordinary public sites (`tools/real-sites.txt`) in
Playwright's Chromium and asks real questions with the real Gemini. It builds the page outline as
the extension does, runs the same answer checks, and scores each answer: answered, answered the
question asked, and named the right control. The list holds expectations for cases such as BBC
search, the Booking sign-in link, and the gov.uk payment case. Its runs led to tasks 23.5 to 23.9.

`tools/real-sites-score.json` holds no scored run now (0 questions), so this write-up gives no
real-site score.

## Real-address check

`npm run check:addresses` runs the lookalike-site check on real host names only (`tools/check-real-addresses.ts`). It downloads the OpenPhish community feed and the Tranco top 10,000 sites, and it never opens or resolves a phishing host. The phishing hosts are not saved or printed.

Run on 2026-11-17. Feeds: OpenPhish, 300 URLs and 289 unique hosts. Tranco list K97GW, top 10,000 sites.

| Measure | Before rule changes | After rule changes | After Brand_List rebuild (task 18.1) | After brand names only (task 18.2) | After confirmed addresses and longer names (task 18.3) |
|---|---|---|---|---|---|
| Phishing hosts caught | 4 of 289 (1.4%) | 4 of 289 (1.4%) | 5 of 289 (1.7%) | 4 of 289 (1.4%) | 4 of 289 (1.4%) |
| Phishing hosts naming a Brand_List brand | 4, all caught | 4, all caught | 6, 5 caught | 4, all caught (counted by names from task 18.2) | 4, all caught |
| Top sites falsely flagged | 158 of 10,000 | 6 of 10,000 | 15 of 10,000 | 12 of 10,000 | 8 of 10,000 |

The phishing hosts that name a brand were the USPS, Apple, Facebook, and first-ranked software labels. The catch rate is low because most phishing hosts in the feed do not name a brand or use a close spelling of one. The check reads only host names, so it stays quiet on those hosts.

Three rounds of tasks changed the Brand_List and the rules. Task 18.1 rebuilt the list from Check Point's Q3 2026 brand phishing report, Guardio's Q2 2026 list, and the brands that target older adults (27 brands, 191 domains, up from 16 and 35). Task 18.2 matches each brand on its `names` list only, so everyday words such as "live", "office", and "chase" no longer match, and names of three letters or fewer match only as a whole label. One phishing host that the earlier rules caught is now missed. Task 18.3 added four technical addresses that the brands' own documentation lists (195 domains). The 8 false alarms that remain are four unconfirmed candidates and four hosts kept flagged on purpose.

## Measured Gemini speed

`npm run check:gemini` sends the real request body to each Gemini model and prints how long each call takes. Run on 2026-11-18, with a 3,905-byte request and a 10,916-byte request:

| Model | 3,905-byte request | 10,916-byte request |
|---|---|---|
| gemini-3.5-flash-lite | HTTP 200 in 855 ms | HTTP 200 in 1,147 ms |
| gemini-3.6-flash | HTTP 503 "high demand" in 5.3 s | HTTP 503 in 3.8 s |
| gemini-3.8-flash | No answer in 60 s | HTTP 503 after 17 s |

Flash-Lite's answers were correct and plain, such as "This website is for signing up for the library newsletter." So task 22.8 put gemini-3.5-flash-lite first. Task 23.10 later replaced the one-after-another tries with hedged requests: if a model has not answered after 2 seconds, or answers busy, the next one starts beside it, with at most 3 requests at once.

## The demo video

`npm run record:demo` records the feature tour with Playwright and joins the clips with ffmpeg.
By default it uses recorded answers. `--live` and `--narrate` use the real Gemini for answers and
narration, and `--stand-in` and `--fake-narration` test the tool with no API call.
