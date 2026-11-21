# AI on this computer (Chrome's Prompt API)

## Findings (checked 2026-11-19)

Sources, all fetched on 2026-11-19:

- Prompt API: https://developer.chrome.com/docs/ai/prompt-api (the "Prompt API in extensions" address shows the same page)
- Get started: https://developer.chrome.com/docs/ai/get-started
- Debug: https://developer.chrome.com/docs/ai/debug-gemini-nano

What the pages say:

- **Chrome version:** extensions can use the Prompt API from Chrome 138. Websites get it from Chrome 148.
- **Flags:** none are named. The pages no longer mention `chrome://flags/#optimization-guide-on-device-model` or `chrome://flags/#prompt-api-for-gemini-nano`. Those two flags come from older instructions and community guides. The settings page names them as steps when `LanguageModel` is missing, and when Chrome says `unavailable` (see "What to do when Chrome says unavailable").
- **Computers:** Windows 10 or 11, macOS 13 or later, Linux, and ChromeOS on Chromebook Plus. Not Android or iOS.
- **Disk:** at least 22 GB free on the drive that holds the Chrome profile. The model is removed if free space later drops under 10 GB.
- **Chip and memory:** a GPU with strictly more than 4 GB of video memory, or a CPU with 4 or more cores and 16 GB of RAM or more.
- **Network:** an unmetered connection, needed only for the first download.
- **`LanguageModel.availability(options)`:** returns `unavailable` (the device or the options are not supported; the page says the device "may" lack power or disk space, and does not say why), `downloadable` (a download is needed, and `create()` needs a click or key press), `downloading`, or `available`. Pass the same options that `create()` and `prompt()` use. For us: `expectedInputs: [{ type: 'text', languages: ['en'] }]` and `expectedOutputs: [{ type: 'text', languages: ['en'] }]`.
- **Download progress:** pass `monitor(m)` to `create()` and listen for `downloadprogress` (`e.loaded` runs from 0 to 1).
- **`chrome://on-device-internals`:** has Model Status, Broker State, and Event Logs tabs. The page for the model is empty until a page or extension first asks for the model. It also lists the model's current size.
- **Where it runs:** top-level windows and their same-origin iframes. It is **not available in Web Workers**, which includes the extension service worker. Extension pages (the settings page) and offscreen documents are documents, so they can use it.
- **Troubleshooting:** restart Chrome, check the Broker State tab for errors, then run `LanguageModel.availability()` in DevTools. Wait and try again if needed.

## Where Kindly Ghost runs it

The offscreen document runs the model (`src/offscreen/model-run.ts`). The service worker cannot, because workers have no `LanguageModel`. If the offscreen document reports that `LanguageModel` is missing, the provider asks the settings page, which is a document too, only when that page is open.

Before this task nothing saved the On_Device_Status, so the Ghost always saw "cannot run". The settings page now saves it when it checks, and the service worker asks the offscreen document when it has no "ready" status.

## What to do when Chrome says unavailable (checked 2026-11-19)

`unavailable` does not say why. Chrome's pages say only that the device or the options are not supported. The settings page therefore never names a disk or graphics cause. It shows Chrome's stated needs on a separate line.

- The page calls `availability()` twice: with the English `expectedInputs` and `expectedOutputs`, and with no options. Both results show under "Details". If they differ, the one that is not `unavailable` wins, and `create()` and `prompt()` get the same options (`src/offscreen/model-run.ts`, `src/panel/ai.ts`).
- Steps shown for `unavailable` (task 24.7), for a person who has never seen `chrome://flags`. They sit in a "Show me how" box (`<details>`) that opens when the status first becomes `unavailable`. It starts with "A flag is a hidden Chrome setting." Then nine numbered steps, one action each, with menu and button names in quotes:
  1. Click "Copy it" next to the first address (`chrome://flags/#optimization-guide-on-device-model`).
  2. Open a new tab in Chrome.
  3. Click the address bar at the top, paste, and press Enter. The text says "Command V" on a Mac, "Control V" on Windows, and both when the computer is not known (`pasteWording()` in `src/panel/ai.ts`, which uses `onWindows()`).
  4. A page of settings opens. The setting is at the top, with a menu on its right that says "Default".
  5. Choose "Enabled BypassPerfRequirement" in that menu.
  6. Do the same with the second address (`chrome://flags/#prompt-api-for-gemini-nano`), and choose "Enabled".
  7. Click the blue "Relaunch" button at the bottom of the page.
  8. Open a new tab, type `chrome://components` in the address bar (the clipboard still holds a flag address, so the text says type, not paste), press Enter, find "Optimization Guide On Device Model", and click "Check for update".
  9. Come back to Kindly Ghost settings and click "Check again".
- Chrome blocks links to `chrome://` pages from extensions, so each flag address has its own "Copy it" button and shows "Copied it." next to itself once copied. The text is in `src/panel/text.ts` (`UNAVAILABLE_STEPS`), and `tests/unit/on-device-unavailable.test.ts` checks the order, the paste words, the reading level, and the open state.
- Sources: [Get started](https://developer.chrome.com/docs/ai/get-started), [Debug](https://developer.chrome.com/docs/ai/debug-gemini-nano), and [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) (none names a flag or the component; the debug page points to `chrome://on-device-internals`). The flag names and the "Enabled BypassPerfRequirement" option come from community guides ([example](https://dev.to/lovestaco/you-have-a-free-ai-model-sitting-in-chrome-right-now-43c3), [Chromium issue 381281314](https://issues.chromium.org/issues/381281314)). They may change without notice.
