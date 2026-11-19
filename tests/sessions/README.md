# Recorded "stuck" sessions

Each JSON file here records a person getting stuck on one of the fixture pages in `tests/fixtures/`, and the Struggle_Signals that the Watcher should record for it (design.md "Recorded "stuck" sessions", Requirement 16.9). The team acts the sessions out on these saved copies of real-world flows: a government form, a shop checkout, and a cookie wall followed by a sign-in.

## Format

- `title`: what the person tries to do, and what makes them stuck.
- `page`: the fixture page that the session starts on, as a file name in `tests/fixtures/`.
- `steps`: what the person does, in order. Each step's `do` says what it is:
  - `{ "do": "pause", "ms": 18000 }`: the person does nothing for this many milliseconds.
  - `{ "do": "click", "target": "#email", "times": 4, "everyMs": 400 }`: presses the main mouse button at the middle of the element, `times` times (1 if left out), `everyMs` milliseconds apart. The press lands on whatever is on top there, such as a cookie wall.
  - `{ "do": "keys", "target": "#email", "count": 18 }`: presses `count` keys in the field. Key presses are stored as a count, never as text, because the Watcher never reads which keys someone pressed (Requirement 1.6). A replay types the digit 1 for each key.
  - `{ "do": "submit", "target": "#password" }`: presses Enter in the field, which sends its form.
  - Any step can have a `note` that says what the person is doing.
- `signals`: how many Struggle_Signals of each type the Watcher records for the page: `hesitation`, `rage-click`, `repeated-error`, and `abandoned-form`. Each Form_Error that comes back counts once, so an error summary and a field's error message make two `repeated-error` signals.

The steps are timed for the shortest Hesitation_Time (15 seconds) and Abandon_Time (30 seconds), which every replay sets first. A pause that should make a Hesitation lasts at least 18 seconds, one that should make an Abandoned_Form lasts at least 33, and other gaps stay under 10.

The fixture server answers a form that a page sends with that page again, with `?sent=1` added, as the site's server would. The sign-in page then shows its error, so a session can repeat an error across a reload.

## Replay with Playwright

`npx playwright test tests/e2e/sessions.spec.ts` replays every session in its own fresh browser, at the same time, and fails when the stored `signals` for the page differ from the file. It takes about a minute.

## Replay through MCP

1. Run `npm run dev:browser`. It builds the dev build into `dist-dev/`, serves the fixture pages at `http://127.0.0.1:4310/`, and starts Chromium with the dev build loaded and DevTools on port 9222. It prints the Caregiver_Panel page's address, which holds the extension id.
2. Check that the `playwright` server from `.kiro/settings/mcp.json` is running in Kiro's MCP panel. It connects to port 9222.
3. Ask Kiro, for example: "Replay tests/sessions/shop-checkout.json through the playwright MCP server, as tests/sessions/README.md says."

The agent then does these steps:

1. On the Caregiver_Panel page (`browser_navigate`), it clears the stored signals and sets the shortest times with `browser_evaluate`:

   ```js
   async () => {
     await chrome.storage.session.remove('signals');
     const { settings } = await chrome.storage.local.get('settings');
     await chrome.storage.local.set({ settings: { ...settings, hesitationMs: 15000, abandonMs: 30000 } });
   }
   ```

2. It opens the session's page in a new tab with `browser_tabs`, action `new`, such as `http://127.0.0.1:4310/shop-checkout.html`. A new tab starts with no Form_Error history and shows the cookie wall again.
3. It runs every step in one `browser_run_code_unsafe` call, with the session's `steps` pasted in. One call keeps the steps' timing: a Rage_Click needs its presses within 2 seconds, and a gap that grows past 15 seconds adds a Hesitation. Kiro asks before it runs the code. If the call times out, split the steps at a long pause into two calls. This is the same as `replay()` in `tests/e2e/sessions.spec.ts`, so change both together.

   ```js
   async (page) => {
     const steps = [/* the session's "steps" */];
     for (const step of steps) {
       if (step.do === 'pause') {
         await page.waitForTimeout(step.ms);
         continue;
       }
       await page.waitForLoadState();
       const target = page.locator(step.target);
       if (step.do === 'keys') await target.pressSequentially('1'.repeat(step.count), { delay: 100 });
       else if (step.do === 'submit') await target.press('Enter');
       else {
         await target.scrollIntoViewIfNeeded();
         const box = await target.boundingBox();
         for (let press = 0; press < (step.times ?? 1); press++) {
           if (press > 0) await page.waitForTimeout(step.everyMs);
           await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
         }
       }
     }
   }
   ```

4. It goes back to the Caregiver_Panel tab (`browser_tabs`, action `select`), reads the signals with `browser_evaluate` and `() => chrome.storage.session.get('signals')`, and compares how many signals of each `type` the page's Page_Key holds with the file's `signals`. The Page_Key is the page's address without `?sent=1`, such as `http://127.0.0.1:4310/shop-checkout.html`.

## Adding a session

Act the session out on a fixture page, write down each step and pause, and add the file here. `npm test` checks the file's format and that each `target` matches exactly one element on its page. `npx playwright test tests/e2e/sessions.spec.ts` checks the signals.
