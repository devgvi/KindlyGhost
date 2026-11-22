# AI on this computer (Chrome's Prompt API)

## Findings (checked 2026-11-19)

Sources, all fetched on 2026-11-19:

- Prompt API: https://developer.chrome.com/docs/ai/prompt-api (the "Prompt API in extensions" address shows the same page)
- Get started: https://developer.chrome.com/docs/ai/get-started
- Debug: https://developer.chrome.com/docs/ai/debug-gemini-nano

What the pages say:

- **Chrome version:** extensions can use the Prompt API from Chrome 138. Websites get it from Chrome 148.
- **Flags:** none are named on these pages. Older instructions and community guides name `chrome://flags/#optimization-guide-on-device-model` ("Enabled BypassPerfRequirement") and `chrome://flags/#prompt-api-for-gemini-nano`. **Neither was in the flags list of the user's Chrome (task 24.7), so Kindly Ghost no longer names them.** The AI flags that were there are "Prompt API" (`chrome://flags/#prompt-api`, menu choices Default, Enabled, Disabled), "Gemma 4 for Built-in AI" (`chrome://flags/#gemma4-for-built-in-ai`), and "Enable optimization guide debug logs" (`chrome://flags/#optimization-guide-debug-logs`). See "Flags that existed in the user's Chrome" below.
- **Policy:** a work or school policy may turn the built-in AI off. The three pages above do not mention it. The policy `GenAILocalFoundationalModelSettings` is described in the Chromium enterprise-policy issue [372806447](https://issues.chromium.org/issues/372806447) and in several guides. Set to 1 ("Disallowed"), it stops Chrome from downloading or using the local model. A person can look at `chrome://policy` and search for the policy name. Only the person who runs the computer can change it, and Kindly Ghost does not suggest ways around it.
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

The settings page saves the On_Device_Status when it checks, and the service worker asks the offscreen document when it has no "ready" status.

## Flags that existed in the user's Chrome
The flag names in older guides did not appear in the user's `chrome://flags` list. These did:
- "Prompt API" (`chrome://flags/#prompt-api`). The menu on its right has Default, Enabled, and Disabled.
- "Gemma 4 for Built-in AI" (`chrome://flags/#gemma4-for-built-in-ai`). Kindly Ghost does not ask the User to change it.
- "Enable optimization guide debug logs" (`chrome://flags/#optimization-guide-debug-logs`). It only makes Chrome write down why. It does not turn the AI on.

The settings page names only the first and the third (`FLAG_ADDRESSES` in `src/panel/diagnosis.ts`
and `UNAVAILABLE_STEPS` in `src/panel/text.ts`), and only the menu choice "Enabled". The names came from
this one Chrome version. Chrome changes them, so the steps tell the User to look for the setting
title if the address does not work (`FLAG_NAMES_NOTE`).
## What to do when Chrome says unavailable (checked 2026-11-19)

`unavailable` does not say why. Chrome's pages say only that the device or the options are not supported. The settings page therefore never names a disk or graphics cause. It shows Chrome's stated needs on a separate line.

- The page calls `availability()` twice: with the English `expectedInputs` and `expectedOutputs`, and with no options. Both results show under "Details". If they differ, the one that is not `unavailable` wins, and `create()` and `prompt()` get the same options (`src/offscreen/model-run.ts`, `src/panel/ai.ts`).
- Steps shown for `unavailable` (task 24.7, rewritten in task 27.9 around the settings in the user's Chrome, see above), for a person who has never seen `chrome://flags`. They sit in a "Show me how" box (`<details>`) that opens when the status first becomes `unavailable`. It starts with "A flag is a hidden Chrome setting." Then five numbered steps, with menu and button names in quotes:
  1. Click "Copy it" under the first address (`chrome://flags/#prompt-api`). Open a new tab, click the address bar, paste, and press Enter. The text says "Command V" on a Mac, "Control V" on Windows, and both when the computer is not known (`pasteWording()` in `src/panel/ai.ts`, which uses `onWindows()`).
  2. Find the setting titled "Prompt API" and choose "Enabled" from the menu on its right.
  3. Do the same with the second address (`chrome://flags/#optimization-guide-debug-logs`). Find "Enable optimization guide debug logs" and choose "Enabled". This only makes Chrome write down why.
  4. Click the "Relaunch" button at the bottom of the page.
  5. Open `chrome://on-device-internals` (type it, because the clipboard holds a flag address), look for the model status and the event log, then come back and click "Check again".

  After the steps comes one sentence: the names came from this Chrome, Chrome changes them, and the setting title is what to look for if an address does not work.
- Under the "Show me how" box is one note for a computer from work or school (`POLICY_NOTE`). It names `chrome://policy` and the policy `GenAILocalFoundationalModelSettings` ([Chromium issue 372806447](https://issues.chromium.org/issues/372806447)), says that a value of 1 means the AI is turned off, and says that only the person who runs the computer can change it. Each name has its own "Copy it" button. When Chrome has no `LanguageModel` at all, the page shows only the first flag address.
- Chrome blocks links to `chrome://` pages from extensions, so each address has its own "Copy it" button and shows "Copied it." next to itself once copied. The text is in `src/panel/text.ts` (`UNAVAILABLE_STEPS`, `FLAG_NAMES_NOTE`, `POLICY_NOTE`), and `tests/unit/on-device-unavailable.test.ts` checks the order, the paste words, the reading level, the policy note, and the open state.
- Sources: [Get started](https://developer.chrome.com/docs/ai/get-started), [Debug](https://developer.chrome.com/docs/ai/debug-gemini-nano), and [Prompt API](https://developer.chrome.com/docs/ai/prompt-api) (none names a flag; the debug page points to `chrome://on-device-internals`). The older flag names and the "Enabled BypassPerfRequirement" option came from community guides ([example](https://dev.to/lovestaco/you-have-a-free-ai-model-sitting-in-chrome-right-now-43c3), [Chromium issue 381281314](https://issues.chromium.org/issues/381281314)). They did not match the user's Chrome, and Chrome may change any flag name without notice. The work or school policy is in [Chromium issue 372806447](https://issues.chromium.org/issues/372806447).
