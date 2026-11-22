// The Ghost_UI's overlay (design.md "Ghost_UI", Overlay bullet, and spikes/dom/FINDINGS.md). One
// host element with a closed shadow root holds every part of the Ghost_UI: the Spotlight, the
// Ghost, the Speech_Bubble with its warning region above its content region, and the live regions
// for screen readers. The host is a popover="manual" element that goes on <html> once the body
// exists. showPopover() puts it in the top layer, in front of the Page without a z-index race and
// without moving focus. It stays shown and lets the pointer through except on the Ghost and the
// bubble, so the Page stays usable (2.8) and the live regions exist from the start (14.4, 14.12).
//
// A Page's modal dialog or full-screen element makes everything outside it inert, so the host
// follows the newest one. When one opens or closes, or full screen starts or ends, the host moves
// into the newest one, or back to <html>, and is hidden and shown again, which puts it last in the
// top layer, in front of everything (8.19). When that element can't draw what it holds, as a
// video can't, the host goes back to <html>, where it is drawn in front but can't be used until
// full screen ends. The host goes back on the Page when the Page removes it, also when the Page
// removes a dialog that holds it.
import { setGhostHost } from '../shared/ghost-host.ts';
import { shadowRootModeFor } from './build-mode.ts';
import type { CornerGhost } from '../shared/types.ts';
import { createGhostSprite, type GhostState } from './ghost-sprite.ts';
import { bubbleCapPx } from './bubble-cap.ts';
import { OVERLAY_CSS, textSizeCss, uiFontPx } from './styles.ts';
import { CORNER_BUTTON_NAME } from './text.ts';

/**
 * The shadow root's mode. Release builds keep it closed, so Page scripts can't read into the
 * Ghost_UI. The axe test build (`vite build --mode axe`) opens it, because axe-core and
 * Playwright locators can't enter a closed shadow root. Vite writes the mode in at build time.
 */
export const SHADOW_ROOT_MODE: ShadowRootMode = shadowRootModeFor(import.meta.env.MODE);

/**
 * At most this many placements run between two animation frames, and the next one waits for the
 * next frame. So a Page that keeps removing or hiding the host can't trap the browser in a loop
 * of microtasks that never lets it draw the Page or answer the User.
 */
const PLACEMENTS_PER_FRAME = 2;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

/** The parts of the Ghost_UI inside the shadow root, in reading order. */
export interface OverlayRegions {
  /** The Spotlight box for Show_Me_Mode (task 8.9). Hidden at first. It never takes the pointer. */
  readonly spotlight: HTMLDivElement;
  /** Holds the Ghost sprite. Overlay.setGhost() fills it, and shows or hides it. */
  readonly ghost: HTMLDivElement;
  /** The Speech_Bubble, an opaque box that scrolls inside. Hidden at first: tasks 8.4 and 15.1 show it. */
  readonly bubble: HTMLDivElement;
  /** The warning region at the top of the bubble, with one card per shown Scam_Warning (task 15.1). */
  readonly warnings: HTMLDivElement;
  /** The content region below the warning region, which shows one BubbleState (task 8.4). */
  readonly content: HTMLDivElement;
  /** The role="status" live region for messages other than Scam_Warnings (task 8.11). Out of sight. */
  readonly status: HTMLDivElement;
  /** The role="alert" live region for Scam_Warnings (task 15.1). Out of sight. */
  readonly alert: HTMLDivElement;
  /**
   * The small Ghost button in a corner of the Page (task 27.1), or null while the setting is
   * 'off', when no button exists. It comes after the bubble, so it is the last Tab stop, and the
   * styles hide it while the bubble is shown. It changes when the setting changes.
   */
  corner: HTMLButtonElement | null;
}

/** The host and its shadow root, before the host goes on the Page. */
export interface OverlayTree {
  readonly host: HTMLDivElement;
  readonly root: ShadowRoot;
  readonly regions: OverlayRegions;
  /** The stylesheet with the host's text size, which changes with Text_Size. */
  readonly sizeSheet: CSSStyleSheet;
}

export interface Overlay {
  /**
   * The host element. Events from inside the overlay reach Page-level listeners aimed at the
   * host, and the Watcher ignores them (src/shared/ghost-host.ts). While focus is inside the
   * overlay, document.activeElement is the host.
   */
  readonly host: HTMLElement;
  /** The closed shadow root. Its activeElement is the part of the overlay that has focus. */
  readonly root: ShadowRoot;
  readonly regions: OverlayRegions;
  /**
   * Whether the reduced-motion preference is on. While it is, the Ghost shows still frames, the
   * styles turn off animations and transitions, and code that scrolls the Page uses
   * behavior: 'instant' (14.7).
   */
  readonly reducedMotion: boolean;
  /**
   * Shows the Ghost in an animation state, or hides it with null. A new state starts its calm
   * motions again, and while reduced motion is on, the Ghost shows the state's still frame.
   */
  setGhost(state: GhostState | null): void;
  /** Sets all Ghost_UI text to this Text_Size, a whole percentage from 100 to 200 (14.6). */
  setTextSize(textSize: number): void;
  /**
   * Shows the small Ghost button in a corner, moves it, or removes it with 'off' (task 27.1). The
   * button is made again only when it did not exist, and it never takes focus by itself.
   */
  setCornerGhost(corner: CornerGhost): void;
  /** Takes the host off the Page and stops following the Page. The overlay can't be used again. */
  stop(): void;
}

export interface OverlayOptions {
  /** The Text_Size setting, from TabSettings. */
  textSize: number;
  /**
   * Whether the extension instance that started this overlay still runs. When it returns false,
   * as after the extension reloads, the overlay stops instead of putting its host back on the
   * Page, so the new instance's overlay takes its place. Defaults to always true.
   */
  isCurrent?: () => boolean;
  /** The cornerGhost setting from TabSettings. Defaults to 'off'. */
  cornerGhost?: CornerGhost;
  /** Runs when the User presses the corner button. Content.ts asks the service worker for a Summon. */
  onCornerPress?: () => void;
}

/**
 * The attribute that marks an overlay host. A content script from an earlier extension instance,
 * left in a tab after a reload or update, runs in its own isolated world, so the new overlay finds
 * the old host only by this attribute on the Page, and removes it.
 */
export const HOST_MARKER = 'data-kindly-ghost-host';

/**
 * The modal dialogs and the full-screen element in the order they started. Those still in `now`
 * keep their place in `known`, and new ones go last, in the order of `now`. The browser has no
 * way to read the top layer's order, so the overlay keeps it.
 */
export function inStartOrder<T>(known: readonly T[], now: readonly T[]): T[] {
  const kept = known.filter((item) => now.includes(item));
  return [...kept, ...now.filter((item) => !kept.includes(item))];
}

/**
 * A new HTML div. createElementNS() makes one in any document, where createElement() makes an
 * element with no namespace in an XML document, which can't be a popover or have a shadow root.
 */
function newDiv(): HTMLDivElement {
  return document.createElementNS(HTML_NAMESPACE, 'div') as HTMLDivElement;
}

function newRegion(className: string, hidden: boolean): HTMLDivElement {
  const element = newDiv();
  element.className = className;
  element.hidden = hidden;
  return element;
}

/**
 * Builds the host and its shadow root with every region and the styles, not yet on the Page.
 * The regions hold no text, and nothing in them has autofocus, so showing the host moves no focus.
 */
export function buildOverlay(textSize: number, cornerGhost: CornerGhost = 'off', onCornerPress?: () => void): OverlayTree {
  // A div, not a custom element, so a Page that defines an element with the same name can't run
  // its own code on the host or give it a shadow root first.
  const host = newDiv();
  host.setAttribute('popover', 'manual');
  host.setAttribute(HOST_MARKER, '');
  const root = host.attachShadow({ mode: SHADOW_ROOT_MODE });
  const baseSheet = new CSSStyleSheet();
  baseSheet.replaceSync(OVERLAY_CSS);
  const sizeSheet = new CSSStyleSheet();
  sizeSheet.replaceSync(textSizeCss(textSize));
  root.adoptedStyleSheets = [baseSheet, sizeSheet];

  const regions: OverlayRegions = {
    spotlight: newRegion('spotlight', true),
    ghost: newRegion('ghost', true),
    bubble: newRegion('bubble', true),
    warnings: newRegion('warnings', false),
    content: newRegion('content', false),
    status: newRegion('live', false),
    alert: newRegion('live', false),
    corner: null,
  };
  regions.status.setAttribute('role', 'status');
  regions.alert.setAttribute('role', 'alert');
  regions.bubble.append(regions.warnings, regions.content);
  // The Page may be in another language, or written from right to left (WCAG 3.1.2).
  const ui = newDiv();
  ui.setAttribute('lang', 'en');
  ui.setAttribute('dir', 'ltr');
  ui.append(regions.spotlight, regions.ghost, regions.bubble, regions.status, regions.alert);
  root.append(ui);
  placeCorner(regions, cornerGhost, onCornerPress);
  return { host, root, regions, sizeSheet };
}

/**
 * Makes, moves, or removes the corner button (task 27.1). With 'off' no button exists. The button
 * goes last among the overlay's parts, so it is the last Tab stop. It is a real <button> named for
 * its action, with the still Ghost inside it for the eye only (the sprite is aria-hidden). A button
 * that exists is only moved, so focus on it stays.
 */
export function placeCorner(regions: OverlayRegions, place: CornerGhost, onPress?: () => void): void {
  if (place === 'off') {
    regions.corner?.remove();
    regions.corner = null;
    return;
  }
  if (regions.corner === null) {
    const button = document.createElementNS(HTML_NAMESPACE, 'button') as HTMLButtonElement;
    button.type = 'button';
    button.setAttribute('aria-label', CORNER_BUTTON_NAME);
    button.append(createGhostSprite(document, 'idle', { still: true }));
    if (onPress !== undefined) button.addEventListener('click', onPress);
    regions.status.parentElement?.append(button);
    regions.corner = button;
  }
  regions.corner.className = `corner ${place}`;
}

/**
 * Builds the overlay and puts the host on the Page once the body exists, then keeps it in front:
 * in the newest modal dialog or full-screen element, or on <html>. It returns null in a browser
 * without popovers (before Chrome 114), where the host can't reach the top layer, and on an SVG
 * or XML file, which has no body. The Watcher still runs there, and an allowed offer that nothing
 * shows still counts against the Offer_Budget.
 */
export function startOverlay({ textSize, isCurrent = () => true, cornerGhost = 'off', onCornerPress }: OverlayOptions): Overlay | null {
  const rootElement: Element | null = document.documentElement;
  const htmlPage = rootElement === null || rootElement.namespaceURI === HTML_NAMESPACE;
  if (!htmlPage || !('showPopover' in HTMLElement.prototype)) return null;
  const { host, root, regions, sizeSheet } = buildOverlay(textSize, cornerGhost, onCornerPress);
  setGhostHost(host);

  const listeners = new AbortController();
  const motion = matchMedia(REDUCED_MOTION_QUERY);
  let reducedMotion = motion.matches;
  let ghostState: GhostState | null = null;
  let stopped = false;
  let queued = false;                            // a placement waits for a microtask
  let deferred = false;                          // a placement waits for the next animation frame
  let placements = 0;                            // placements since the last animation frame
  let frame: number | undefined;                 // the animation frame that starts a new count
  let blockers: Element[] = [];                  // modal dialogs and the full-screen element, in the order they started
  let unusable: Element | null = null;           // the newest of them, when it can't draw the host
  let bodyWatch: MutationObserver | null = null;

  // A modal dialog that opens or closes changes its open attribute.
  const dialogWatch = new MutationObserver((records) => {
    if (records.some(({ target }) => target instanceof Element && target.localName === 'dialog')) schedule();
  });
  dialogWatch.observe(document, { subtree: true, attributeFilter: ['open'] });

  // Watches the host's parent and each node above it, so that a removal anywhere along that
  // chain is seen without watching the rest of the Page. A move closes the popover, too.
  const treeWatch = new MutationObserver(() => {
    if (!isShown()) schedule();
  });

  // A Page that started full screen with webkitRequestFullscreen() gets only the prefixed event.
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(type, schedule, { capture: true, signal: listeners.signal });
  }
  // A Page script can close the host with hidePopover(). The overlay's own hiding and showing
  // again happen in one step, so the host is shown again by the time this event arrives.
  host.addEventListener(
    'toggle',
    () => {
      if (!isShown()) schedule();
    },
    { signal: listeners.signal },
  );
  // The corner button hides in full screen, and shows again when it ends (task 27.1). It hides
  // at once from the event, and place() sets it again for a full-screen element that only the prefixed event reports.
  const syncCorner = (): void => {
    if (regions.corner !== null) regions.corner.hidden = Boolean(document.fullscreenElement);
  };
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
    document.addEventListener(type, syncCorner, { capture: true, signal: listeners.signal });
  }
  syncCorner();
  // The bubble's greatest height follows the window and the Text_Size (task 26.4). The custom
  // property is set through the style object, which a Page's Content Security Policy allows.
  let fontPx = uiFontPx(textSize);
  const fitBubble = (): void => {
    regions.bubble.style.setProperty('--kg-cap', `${bubbleCapPx({ width: window.innerWidth, height: window.innerHeight }, fontPx)}px`);
  };
  fitBubble();
  window.addEventListener('resize', fitBubble, { signal: listeners.signal });
  motion.addEventListener(
    'change',
    () => {
      reducedMotion = motion.matches;
      showGhost();
    },
    { signal: listeners.signal },
  );
  schedule();

  function isShown(): boolean {
    return host.isConnected && host.matches(':popover-open');
  }

  /** Places the host in a microtask, so that each set of changes places it once. */
  function schedule(): void {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (stopped) return;
      if (placements >= PLACEMENTS_PER_FRAME) {
        deferred = true;
        return;
      }
      placements += 1;
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        placements = 0;
        if (deferred) {
          deferred = false;
          schedule();
        }
      });
      place();
    });
  }

  /**
   * Moves the host into the newest modal dialog or full-screen element, or to <html> when there
   * is none, and shows it again so that it is drawn in front. Focus inside the overlay stays.
   */
  function place(): void {
    if (!isCurrent()) {
      overlay.stop();
      return;
    }
    const top: HTMLElement | null = document.documentElement;
    if (top === null || document.body === null) {
      waitForBody();
      return;
    }
    removeOldHosts();
    const focused = root.activeElement;
    const newest = newestBlocker();
    if (newest !== null && newest !== unusable) {
      unusable = null;
      moveInto(newest);
      showAgain();
      // The element can't draw what it holds, as with a video, an iframe, or a custom element
      // without a slot, so the host goes back to <html>, and it isn't tried again while it is the newest.
      if (host.matches(':popover-open') && !host.checkVisibility()) unusable = newest;
    }
    if (newest === null || newest === unusable) {
      // While a full-screen element that can't draw the host lasts, the host is drawn in front
      // from <html>, but the User can't use it until full screen ends.
      unusable = newest;
      moveInto(top);
      showAgain();
    }
    if (focused instanceof HTMLElement && root.activeElement !== focused) focused.focus({ preventScroll: true });
    watchTree();
    syncCorner();
    // A Page script that runs on the host's beforetoggle event can remove the host again.
    if (!host.isConnected) schedule();
  }

  /** The newest modal dialog or full-screen element, or null when there is none. */
  function newestBlocker(): Element | null {
    const now = [...document.querySelectorAll('dialog:modal')];
    const fullscreen = document.fullscreenElement;
    if (fullscreen !== null && !now.includes(fullscreen)) now.push(fullscreen);
    blockers = inStartOrder(blockers, now);
    return blockers.at(-1) ?? null;
  }

  /**
   * Makes the host the parent's last child. moveBefore() keeps the popover open and focus inside
   * it. Without it (before Chrome 133), or for a host that is off the Page, append() moves the
   * host, which closes the popover until showAgain() and drops focus, which place() puts back.
   */
  function moveInto(parent: Element): void {
    if (host.parentNode === parent && host.isConnected) return;
    if (host.isConnected && typeof parent.moveBefore === 'function') {
      try {
        parent.moveBefore(host, null);
        return;
      } catch {
        // append() below still works, for example when the browser refuses this move.
      }
    }
    parent.append(host);
  }

  /** Hides and shows the host, which puts it last in the top layer, in front of everything. */
  function showAgain(): void {
    try {
      if (host.getAttribute('popover') !== 'manual') host.setAttribute('popover', 'manual');
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
    } catch {
      // A Page script that runs on the host's beforetoggle event can remove the host first,
      // and place() then places it again.
    }
  }

  function watchTree(): void {
    treeWatch.disconnect();
    if (!host.isConnected) return;
    for (let node = host.parentNode; node !== null; node = node.parentNode) treeWatch.observe(node, { childList: true });
  }

  /** Places the host once the Page has a body, as after document.open() too. */
  function waitForBody(): void {
    if (bodyWatch !== null) return;
    bodyWatch = new MutationObserver(() => {
      if (document.body === null) return;
      bodyWatch?.disconnect();
      bodyWatch = null;
      schedule();
    });
    bodyWatch.observe(document, { childList: true, subtree: true });
  }

  /**
   * Removes every other overlay host from the Page, such as one that an earlier extension
   * instance left there, so the overlays don't stack. That instance's overlay sees the removal,
   * finds its instance gone, and stops instead of putting its host back.
   */
  function removeOldHosts(): void {
    for (const old of document.querySelectorAll(`[${HOST_MARKER}]`)) {
      if (old !== host) old.remove();
    }
  }

  function showGhost(): void {
    const { ghost } = regions;
    if (ghostState === null) {
      ghost.replaceChildren();
      ghost.hidden = true;
      return;
    }
    ghost.replaceChildren(createGhostSprite(document, ghostState, { still: reducedMotion }));
    ghost.hidden = false;
  }

  const overlay: Overlay = {
    host,
    root,
    regions,
    get reducedMotion() {
      return reducedMotion;
    },
    setGhost(state) {
      if (stopped || state === ghostState) return;
      ghostState = state;
      showGhost();
    },
    setCornerGhost(place) {
      placeCorner(regions, place, onCornerPress);
      syncCorner();
    },
    setTextSize(size) {
      sizeSheet.replaceSync(textSizeCss(size));
      fontPx = uiFontPx(size);
      fitBubble();
    },
    stop() {
      if (stopped) return;
      stopped = true;
      listeners.abort();
      dialogWatch.disconnect();
      treeWatch.disconnect();
      bodyWatch?.disconnect();
      bodyWatch = null;
      if (frame !== undefined) cancelAnimationFrame(frame);
      host.remove();
      setGhostHost(null);
    },
  };
  return overlay;
}
