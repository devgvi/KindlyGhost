// @vitest-environment jsdom
// Checks the small Ghost button in the Page's corner (task 27.1; src/ui/overlay.ts, the bubble's
// Summon, and the Watcher). jsdom does not apply the overlay's stylesheet, so "hidden" is read from
// the one selector that the stylesheet uses to hide the button (CORNER_HIDDEN_SELECTOR).
// Criteria: 2.8, 3.6, 14.2, 14.3, 14.7.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, placeCorner, type OverlayTree } from '../../src/ui/overlay.ts';
import { CORNER_HIDDEN_SELECTOR, OVERLAY_CSS } from '../../src/ui/styles.ts';
import { CORNER_BUTTON_NAME } from '../../src/ui/text.ts';
import { startWarningCards } from '../../src/ui/warning-card.ts';
import { setGhostHost } from '../../src/shared/ghost-host.ts';
import { watchEvents } from '../../src/watcher/events.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

let removeCheckVisibility: () => void;
let tree: OverlayTree;
let bubble: SpeechBubble;
let pressed: number;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  document.body.innerHTML = '<input id="name" aria-label="Name">';
  pressed = 0;
  // The content script's press sends a Summon to the service worker, which sends it back to the bubble as source 'button'.
  tree = buildOverlay(100, 'bottom-right', () => {
    pressed += 1;
    bubble.summon('button');
  });
  document.body.append(tree.host);
  const link = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const send = (): Promise<unknown> => new Promise(() => undefined);
  bubble = startBubble({ overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined }, link, help: helpRequester({ send, pageKey: () => 'http://localhost/' }), pageKey: () => 'http://localhost/' });
});
afterEach(() => {
  bubble.stop();
  vi.useRealTimers();
});

const hidden = (): boolean => tree.regions.corner?.matches(CORNER_HIDDEN_SELECTOR) === true;

it('is a real button named "Ask the Ghost for help", with the still Ghost for the eye only, in the chosen corner and last in Tab order (14.2, 14.3)', () => {
  const { corner } = tree.regions;
  expect(corner?.localName).toBe('button');
  expect(corner?.getAttribute('aria-label')).toBe(CORNER_BUTTON_NAME);
  expect(corner?.classList.contains('bottom-right')).toBe(true);
  expect(corner?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(corner?.querySelector('animate, animateTransform, [style*="animation"]')).toBeNull();
  // It is the last part of the overlay, it is never focused by itself, and it has no tabindex or autofocus.
  expect(corner?.parentElement?.lastElementChild).toBe(corner);
  expect(tree.root.activeElement).toBeNull();
  expect(corner?.hasAttribute('autofocus') || corner?.hasAttribute('tabindex')).toBe(false);
  // The styles give it 3em, a 2 px border, and the pointer; only it takes the pointer, the host does not.
  expect(OVERLAY_CSS).toMatch(/\.corner \{[^}]*width: 3em;[^}]*height: 3em;[^}]*border: 2px solid[^}]*pointer-events: auto;/);
  expect(OVERLAY_CSS).toMatch(/@media print \{\s*\.corner \{\s*display: none !important;/);
});

it('moves to the other corner when the setting changes, and goes away with off, so no button exists (4)', () => {
  const { regions } = tree;
  const button = regions.corner;
  placeCorner(regions, 'bottom-left');
  expect(regions.corner).toBe(button);
  expect(button?.classList.contains('bottom-left')).toBe(true);
  expect(button?.classList.contains('bottom-right')).toBe(false);
  placeCorner(regions, 'off');
  expect(regions.corner).toBeNull();
  expect(tree.root.querySelector('button.corner')).toBeNull();
  expect(buildOverlay(100, 'off').regions.corner).toBeNull();
  expect(buildOverlay(100).regions.corner).toBeNull();
});

it('hides while a bubble, an offer, or a warning card is shown, and comes back after (3)', () => {
  expect(hidden()).toBe(false);
  bubble.showOffer();
  expect(hidden()).toBe(true);
  bubble.show(null);
  expect(hidden()).toBe(false);
  bubble.show({ kind: 'waiting' });
  expect(hidden()).toBe(true);
  bubble.show(null);
  expect(hidden()).toBe(false);
  const cards = startWarningCards({ regions: tree.regions, summonShortcut: () => '' });
  cards.show({ type: 'tech-support' });
  expect(hidden()).toBe(true);
  cards.closeAll();
  expect(hidden()).toBe(false);
  cards.stop();
});

it('summons on a press and moves focus into the bubble, and Esc gives focus back to the button (3, 14.11, 14.13)', () => {
  const corner = tree.regions.corner as HTMLButtonElement;
  corner.focus();
  expect(tree.root.activeElement).toBe(corner);
  corner.click();
  expect(pressed).toBe(1);
  expect(bubble.state).toEqual({ kind: 'waiting' });
  expect(tree.root.activeElement).toBe(tree.regions.content);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(bubble.state).toBeNull();
  expect(tree.root.activeElement).toBe(corner);
});

it('is no Struggle_Signal: a press on it reaches the Watcher as no event at all, while the Page\'s own button does (3)', () => {
  setGhostHost(tree.host);
  const events: string[] = [];
  const watcher = watchEvents({ onEvent: (event) => events.push(`${event.type}:${event.target.localName}`) });
  const corner = tree.regions.corner as HTMLButtonElement;
  // Events from inside the closed shadow root reach the Page's listeners aimed at the host, which the Watcher ignores.
  for (const type of ['pointerdown', 'click']) dispatchTrusted(corner, new PointerEvent(type, { bubbles: true, composed: true }));
  dispatchTrusted(corner, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
  expect(events).toEqual([]);
  dispatchTrusted(document.getElementById('name') as HTMLElement, new PointerEvent('pointerdown', { bubbles: true, composed: true }));
  expect(events).toEqual(['pointerdown:input']);
  watcher.stop();
  setGhostHost(null);
});
