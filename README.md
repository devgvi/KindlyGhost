# Kindly Ghost

Kindly Ghost is a Chrome extension for adults aged 65 and over and other people who find
websites hard to use. A small, friendly ghost watches for signs that you are stuck, such as
a long pause on a form, clicking the same thing again and again, or the same error coming
back. When it sees one, it asks once, calmly, if you want help. It then tells you in one to
three short sentences what the page wants, and shows you each step with a spotlight on the
right button or box.

The Ghost only points and explains. It never clicks, types, submits a form, or leaves a page
for you. You stay in charge.

Kindly Ghost also has safety nets for scams:

- a warning when a website looks like a copy of a well-known brand, such as `paypa1.com`;
- a warning on pages that look like fake tech-support alerts, with a phone number, a
  countdown, or a page that will not let you leave;
- an "Ask someone I trust" button that writes a short message for a family member or friend,
  with no card numbers, passwords, or other private values in it.

You can also call the Ghost yourself with the toolbar button or the Alt+Shift+H shortcut.

## Build and install

You need Node.js 24 or later and Google Chrome.

```sh
npm install
npm run build
```

`npm run build` type-checks the code and writes the extension to `dist/`. To load it:

1. Open `chrome://extensions` in Chrome.
2. Turn on "Developer mode" in the top right corner.
3. Click "Load unpacked" and choose the `dist/` folder.
4. Pin Kindly Ghost to the toolbar so the Ghost button is easy to find.

## Settings

Right-click the toolbar button and choose "Options" to open the Kindly Ghost settings page.
A family member or carer can set it up with you.

| Setting | What it does | Default |
|---|---|---|
| Offers each hour | How many times an hour the Ghost may offer help, from 0 to 10 | 3 |
| Quiet mode | The Ghost only helps when you ask | Off |
| Wait on a form | Seconds of pausing on a form before an offer, from 15 to 300 | 45 seconds |
| Wait after typing | Seconds after you stop typing in a form before an offer, from 30 to 900 | 120 seconds |
| Read my words out loud | Reads the Ghost's words with a voice that runs on your computer | Off |
| Text size | Size of the Ghost's words, from 100% to 200% | 100% |
| Who to ask for help | Name, email address, and phone number for "Ask someone I trust" | Empty |

## Privacy defaults

- Page text stays on your computer. The extension sends nothing to a server.
- Kindly Ghost never reads what you type into a form. It notes only that a field is filled,
  and counts key presses without keeping the keys.
- Numbers that look like card, account, or phone numbers are removed from the page outline
  before the helper sees it.
- The helper uses Gemini Nano, the model built into Chrome, which runs on your computer.
  Where Chrome does not offer it, a rule-based helper (the Local_Fallback) answers instead.
- This build has no cloud model, and the settings page has no API key field.
- Voice output uses only voices that run on your computer. The extension asks for no
  microphone access.

## Tests

| Command | What it runs |
|---|---|
| `npm test` | All unit tests and property tests with Vitest and fast-check |
| `npm run test:governor` | The Governor property tests, properties 1 to 4 and 10 to 12 |
| `npm run test:axe` | Makes the test build and runs an axe accessibility scan of the Ghost and the settings page |
| `npx playwright test` | The end-to-end tests in Playwright's Chromium, including the three demo flows and the scam pages |
| `npm run lint`, `npm run typecheck` | ESLint and the TypeScript compiler |

### Pre-commit checks

`npm install` runs `tools/install-git-hooks.mjs`, which writes one file into
`.git/hooks/pre-commit`. That file calls `tools/pre-commit.sh`, which stops a commit when
Git ignores any file under `.kiro/`, and then runs every property test in `tests/property/`.

The installer never changes Git config. Where Code Defender sets `core.hooksPath`, Code
Defender's own `pre-commit` hook runs its checks and then runs `.git/hooks/pre-commit`, so
both sets of checks run. The project does not use Husky for this reason.

### Replaying "stuck" sessions through MCP

The files in `tests/sessions/` record people getting stuck on the demo pages. During
development, the Kiro agent can replay them in a real browser through the Playwright MCP
server. This needs `.kiro/settings/mcp.json`, which you create by hand:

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

Then start the dev browser with `npm run dev:browser`, which loads the dev build and opens
the remote-debugging port 9222. `tests/unit/mcp-replay.test.ts` fails until the file exists.

To try both Scam_Warnings by hand, open `http://paypa1.com:4311/phishing-login.html` and `http://pc-help-desk.test:4311/tech-support.html` in the dev browser, which sends only those hosts to the local server.

## How it was built

See [docs/kiro-writeup.md](docs/kiro-writeup.md) for how Kiro's specs, steering documents,
hooks, property tests, and MCP replay built Kindly Ghost.

## License

MIT, see [LICENSE](LICENSE).
