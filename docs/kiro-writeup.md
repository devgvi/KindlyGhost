# How Kiro built Kindly Ghost

Kindly Ghost started as one source document, `Kindly Ghost — Spec.md`, which describes a
calm ghost that helps older people through hard websites and warns them about scams. Kiro
turned that document into a spec, and the spec drove the rest of the work.

## Specs

The spec lives in `.kiro/specs/kindly-ghost/`:

- `requirements.md` holds the requirements, each with numbered acceptance criteria, and a
  glossary of terms such as Struggle_Signal, Unsolicited_Offer, and Local_Fallback.
- `design.md` describes each module (the Watcher, the Interruption_Governor, the Helper,
  the Ghost_UI, the Caregiver_Panel, and the scam checks), the correctness properties, the
  test plan, and the development tooling.
- `tasks.md` is the build plan. Each task names the criteria it covers and the design
  sections to read, so an agent could work on one task without reading the whole design.

The first plan had 123 tasks. That was too much for a hackathon, so we cut it to about 15
larger tasks that still deliver a working demo of what the source document asks for. The cut
dropped some depth. The biggest gap is the optional cloud model: this build answers only with
Gemini Nano on the computer or with the rule-based Local_Fallback. Some timings and
real-site runs are checked by hand before submission rather than by tests.

## Steering documents

Two files in `.kiro/steering/` kept every agent to the same rules:

- `plain-language.md` is always included. It sets reading grade 7 or lower, short calm
  sentences, no exclamation marks, "might" or "looks like" in every scam claim, and no
  marks from other companies' assistants. It also says the Ghost acts only through the user:
  it points and explains, and never clicks, types, submits, or navigates.
- `accessibility.md` is included when files under `src/ui/` or `src/panel/` are in context.
  It is a WCAG 2.2 A and AA checklist: keyboard access, visible focus, 24 by 24 pixel
  targets, 4.5:1 contrast, text at 200%, reduced motion, and no flashing.

Tests back the steering rules. `checkPlainLanguage()` scores Built_In_Text, and a
forbidden-name check scans Built_In_Text, the manifest, the README, and this write-up.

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

Each property is one short fast-check file, `tests/property/property-NN.test.ts`, written in
the same task as the code it tests. All 12 exist:

| # | Property | # | Property |
|---|---|---|---|
| 1 | Offers stay within the hourly budget | 7 | The Ghost never acts on the page |
| 2 | No offer while the user is typing | 8 | No false alarm on real brands |
| 3 | A cooldown follows each offer | 9 | Caregiver messages are redacted |
| 4 | Quiet mode means no offers | 10 | The Governor is deterministic |
| 5 | Page outlines are redacted | 11 | Offers follow live struggle confidence |
| 6 | Guidance steps point at real elements | 12 | Offer denial while a bubble shows, and fail-closed reads |

Properties 1 to 4 and 10 to 12 cover the Governor and run from its hook. All of them run on
every commit and in `npm test`.

## MCP replay

`tests/sessions/` holds recorded "stuck" sessions on copies of three real flows: a government
form, a shop checkout, and a cookie wall followed by a login. Each file lists timed clicks,
pauses, and key-press counts, and the Struggle_Signals the Watcher should record.

With `.kiro/settings/mcp.json` pointing the Playwright MCP server at the dev browser
(`npm run dev:browser`, port 9222), the Kiro agent replays a session, reads the signals from
the extension's session storage, and compares them with the file. The file holds no keys, and
each developer creates it by hand. The Playwright suite
replays the same files, so a Watcher change that breaks a session also fails `npx playwright test`.

## What is checked by hand

The screen-reader pass, the demo video under 3 minutes, the blog and social posts, and the
final submission date are on the release checklist in `design.md`.

## Real-address check

`npm run check:addresses` runs the lookalike-site check on real host names only (`tools/check-real-addresses.ts`). It downloads the OpenPhish community feed and the Tranco top 10,000 sites, and it never opens or resolves a phishing host. The phishing hosts are not saved or printed.

Run on 2026-11-17. Feeds: OpenPhish, 300 URLs and 289 unique hosts. Tranco list K97GW, top 10,000 sites.

| Measure | Before rule changes | After rule changes | After Brand_List rebuild (task 18.1) | After brand names only (task 18.2) | After confirmed addresses and longer names (task 18.3) |
|---|---|---|---|---|---|
| Phishing hosts caught | 4 of 289 (1.4%) | 4 of 289 (1.4%) | 5 of 289 (1.7%) | 4 of 289 (1.4%) | 4 of 289 (1.4%) |
| Phishing hosts naming a Brand_List brand | 4, all caught | 4, all caught | 6, 5 caught | 4, all caught (counted by names from task 18.2) | 4, all caught |
| Top sites falsely flagged | 158 of 10,000 | 6 of 10,000 | 15 of 10,000 | 12 of 10,000 | 8 of 10,000 |

The phishing hosts that name a brand were the USPS, Apple, Facebook, and first-ranked software labels. The top-site false alarms came from three causes in the earlier rounds. The rules read "co" as the name in amazon.co.jp, which is now fixed. Brand-owned country sites such as google.de and brand infrastructure domains are now in LOOKALIKE_ALLOW. Short real words such as "mail" and "case" are in LOOKALIKE_NEAR_MISS.

Task 18.1 rebuilt the Brand_List from Check Point's Q3 2026 brand phishing report, the Q2 2026 list from Guardio, and the brands that target older adults. It has 27 brands and 191 domains, up from 16 brands and 35 domains. Country domains for Amazon, Apple, and Google moved from LOOKALIKE_ALLOW onto the list. The 15 remaining top-site false alarms could not be verified as brand-owned, so they stay flagged. Nine of them name the first-ranked software brand. Eight of those use a service word such as live, office, bing, or sharepoint, which the new sign-in domains add to the list.

Task 18.2 matches each brand on its `names` list, not on every label of its real domains. The Brand_List has 27 brands. Everyday words are not names, so "live", "office", "outlook", "chase", "steam", and "lloyds" do not match. Names of three letters or fewer ("ups", "dhl", "irs", "ssa", "msn") match only as a whole label or hyphen part. The top-site false alarms fell from 15 to 12, and the false alarms on the first-ranked software brand fell from 9 to 6. One phishing host that the earlier rules caught is now missed. It probably matched through "live", "office", or "outlook", which are no longer names.
The catch rate is low because most phishing hosts in the feed do not name a brand or use a close spelling of one. The check only covers host names, so it stays quiet on those hosts.

Task 18.3 adds four technical addresses that the brands' own documentation lists: two U.S. government cloud domains (office365.us and sharepoint.us), a domain used by the Bing service (bing.net), and a Dropbox domain used for DNS requests (dropbox-dns.com). The Brand_List now has 27 brands and 195 domains. Four other candidates, for Netflix, the first-ranked software brand, Apple, and Amazon, had no brand source, so they stay flagged. Chase now has the names "chasebank" and "chaseonline". Lloyds and Steam already had longer names from task 18.2. The top-site false alarms fell from 12 to 8. The 8 that remain are the four unconfirmed candidates and four hosts that are kept flagged on purpose. The phishing counts did not change.

## Measured Gemini speed

`npm run check:gemini` sends the real request body to each Gemini model and prints how long each call takes. Run on 2026-11-18, with a 3,905-byte request and a 10,916-byte request:

| Model | 3,905-byte request | 10,916-byte request |
|---|---|---|
| gemini-3.5-flash-lite | HTTP 200 in 855 ms | HTTP 200 in 1,147 ms |
| gemini-3.6-flash | HTTP 503 "high demand" in 5.3 s | HTTP 503 in 3.8 s |
| gemini-3.8-flash | No answer in 60 s | HTTP 503 after 17 s |

Flash-Lite's answers were correct and plain, such as "This website is for signing up for the library newsletter." So task 22.8 tries gemini-3.5-flash-lite first, then gemini-3.6-flash, then gemini-3.8-flash. The first try stops after 8 of Gemini's 20 seconds, since Flash-Lite normally answers in about 1 s. When it is busy, the two larger models share the other 12 seconds.
