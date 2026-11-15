# Spike 2.2 findings

This spike answers two open points in design.md. Which event can detect presses on a disabled button for Rage_Click? And does the overlay keep working when a Page opens a modal `<dialog>` or goes full screen?

- Date: November 13, 2026, on macOS.
- Browsers: Google Chrome 157.0.8103.78 and Playwright's Chromium 159.0.8154.6, both headless. Both browsers gave the same result in every case.
- Raw output: `results.txt`.
- To run again from the repository root: `node spikes/dom/probe.ts > spikes/dom/results.txt`

## 1. Presses on disabled controls

The probe made five trusted mouse presses on each control in `disabled-button.html`. Capture-phase listeners on `window` counted the events, as the Watcher's listeners will.

| Control | `pointerdown` | `mousedown` | `click` |
|---|---|---|---|
| Enabled button | 5 | 5 | 5 |
| Disabled button | 5 | 0 | 0 |
| Text inside a disabled button | 5, aimed at the inner `span` | 0 | 0 |
| Disabled submit input | 5 | 0 | 0 |
| Disabled text field | 5 | 0 | 0 |
| Button in a disabled `fieldset` | 5 | 0 | 0 |
| Button with `aria-disabled="true"` | 5 | 5 | 5 |
| Disabled button, right mouse button | 5, with `button` 2 | 0 | 0 |

Every event was trusted. Three Enter presses and two Space presses on an enabled button gave 5 `click` events, with `detail` 0 and an empty `pointerType`, and no `pointerdown`.

**Chosen option:** Rage_Click counts trusted `pointerdown` events whose `button` is 0, the main mouse button. Presses are grouped by the target's nearest control, because the target can be an element inside the control, such as a `span`. `click` can't be the source, because Chrome sends none for disabled controls, which are the ones people press again and again.

**Known gap:** keyboard presses don't count, because they fire `click` without `pointerdown`. Counting them would mean also counting trusted `click` events with `detail` 0. For now Rage_Click stays a pointer gesture, as the requirement's "clicks" and the design describe.

## 2. The overlay under a modal dialog

`overlay.html` builds the overlay host as design.md describes: a `popover="manual"` element on `<html>` with a closed shadow root. The Page's dialog has a CSS `transform`, and a fixed element with the highest `z-index` covers the overlay's corner.

Each check covers four things:
- **Drawn in front:** a screenshot shows the Ghost button on top.
- **Click:** a mouse click at its spot reaches it.
- **Tab:** the Tab key reaches it.
- **Screen readers:** Chrome's accessibility tree exposes it.

| Situation | Drawn in front | Click | Tab | Screen readers |
|---|---|---|---|---|
| No dialog | yes | yes | yes | yes |
| The Page opens a modal dialog, and the overlay stays as it is | no | no | no | no |
| The overlay is hidden and shown again | yes | no | no | no |
| The overlay is moved into the dialog with `moveBefore()` | no | no | yes | yes |
| The overlay is moved into the dialog, then hidden and shown again | yes | yes | yes | yes |
| A second modal dialog opens on top, and the overlay is moved into it the same way | yes | yes | yes | yes |
| The dialog closes with the overlay still inside | not drawn | no | no | no |
| The dialog closes, and the overlay is moved back to `<html>` and shown again | yes | yes | yes | yes |
| The Page closes the dialog and removes it in the same step | not drawn | no | no | no |

The biggest risk is in the third row. Showing the overlay again makes it look fine, but nothing works, so a User would see a button they can't press.

Other results:
- `showPopover()` leaves keyboard focus where it was.
- `moveBefore()` keeps the popover open, and keeps focus inside it.
- The dialog's `transform` didn't move the overlay. It stayed in the same spot, because the browser places popovers relative to the window.
- A `MutationObserver` watching the `open` attribute saw each modal dialog open and close, in order.
- When the Page removes the dialog, the overlay leaves the page with it, and its popover closes.

## 3. The overlay in full screen

| Full-screen element | What the overlay does | Drawn in front | Click | Tab | Screen readers |
|---|---|---|---|---|---|
| A `div` | Nothing | no | no | no | no |
| A `div` | Hidden and shown again | yes | no | no | no |
| A `div` | Moved into it with `moveBefore()` | no | no | yes | yes |
| A `div` | Moved into it, then hidden and shown again | yes | yes | yes | yes |
| `body` | Hidden and shown again | yes | no | no | no |
| `body` | Moved into it, then hidden and shown again | yes | yes | yes | yes |
| `html` | Nothing | yes | yes | yes | yes |
| `video` | Can't be drawn inside it, so it goes back to `<html>` and is shown again | yes | no | no | no |
| `iframe` | The same as for `video` | yes | no | no | no |
| A custom element whose shadow root has no slot | The same as for `video` | yes | no | no | no |
| A custom element whose shadow root has a slot | Moved into it, then hidden and shown again | yes | yes | yes | yes |

- **After full screen:** in every case, moving the overlay back to `<html>` made it work again.
- **Focus:** when focus was on the Ghost button, it stayed there after `moveBefore()`, with or without hiding and showing the overlay again.

## Chosen option for the overlay (task 8.3)

When a modal dialog opens or closes, or full screen starts or ends, the content script:

1. Finds the newest modal dialog (`dialog:modal`) or full-screen element, in the order they started. Chrome makes everything outside it inert.
2. Moves the host into it with `moveBefore(host, null)`, or back to `document.documentElement` when none is left.
3. Hides and shows the popover again. That puts it last in the browser's top layer, so it's drawn in front.
4. Checks `host.checkVisibility()`. If it's `false`, the element can't draw what's inside it, as with a `video`, an `iframe`, or a custom element without a slot. The content script then moves the host back to `document.documentElement` and shows it again. It's drawn in front, but people can't click it, Tab to it, or hear it with a screen reader until full screen ends. Esc ends full screen.
5. Puts focus back where it was, if it was inside the overlay.

To notice these changes, it uses a `MutationObserver` on the `open` attribute across the whole document, plus the `fullscreenchange` event. The check that puts the host back after the Page removes it must use `host.isConnected`, because the host can leave the page with a dialog the Page removes.

`overlay.html` implements these steps as the "place" strategy.

## Limits and follow-ups

- **Full screen was only tested headless.** In browsers that Playwright starts, `requestFullscreen()` fails with "Permissions check failed". In headless mode the page still goes full screen, but in a visible window it doesn't. To check by hand, open `overlay.html` in your normal Chrome, click "Show the Ghost", click one of the full-screen buttons, and then click "Ghost button". Its click count should go up.
- **Some full-screen elements block the overlay.** When the full-screen element is a `video`, an `iframe`, or a custom element without a slot, warnings show but can't be used until full screen ends. That meets 8.19, but not 14.2, while full screen lasts. Fake tech-support pages usually put the whole page or a `div` in full screen, and that case works.
- **Page styles not tested.** Moving the host into a Page's element applies that element's CSS rules for its children, such as `dialog > *`, to the host. Task 8.3 should set the host's key styles inline with `!important`, and the hostile-styles test in task 11.1 should cover a dialog.
- **Older Chrome.** `moveBefore()` needs Chrome 133 or later. On older Chrome, use `append()` and then `showPopover()`, which loses focus inside the overlay, so put focus back after.
- **Advice for the end-to-end tests** with full-screen pages (tasks 18.1 and 18.2):
  - Check `document.fullscreenElement` instead of waiting for `requestFullscreen()` to resolve.
  - Poll from the test, because `page.waitForFunction()` timed out after full screen started.
  - Use a fresh tab for each full-screen request, because headless Chrome refused a tab's next full-screen request after Tab key presses in it.
