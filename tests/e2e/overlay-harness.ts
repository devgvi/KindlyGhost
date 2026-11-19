// Runs in a test page, not in the extension. tests/e2e/overlay.spec.ts bundles this file with
// src/ui/overlay.ts and adds it to tests/fixtures/overlay.html. startHarness() starts the overlay
// as the content script does, shows the Ghost, and puts a test button in the bubble, so a test
// can see whether the User can see and use the overlay wherever the Page puts it. The overlay
// object stays on window for the test, and so does startOverlay() for pages of other kinds.
import { startOverlay, type Overlay } from '../../src/ui/overlay.ts';

export interface Harness {
  overlay: Overlay;
  /** A button in the bubble's content region. */
  button: HTMLButtonElement;
  /** How many clicks reached the button. */
  clicks: number;
}

declare global {
  interface Window {
    startHarness(textSize: number): void;
    harness: Harness;
    startOverlay: typeof startOverlay;
  }
}

window.startOverlay = startOverlay;

window.startHarness = (textSize) => {
  const overlay = startOverlay({ textSize });
  if (overlay === null) throw new Error('This browser has no popovers.');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Test button';
  const harness: Harness = { overlay, button, clicks: 0 };
  button.addEventListener('click', () => {
    harness.clicks += 1;
  });
  overlay.regions.content.append(button);
  overlay.regions.bubble.hidden = false;
  overlay.setGhost('idle');
  window.harness = harness;
};
