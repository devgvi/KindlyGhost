// Checks the Ghost_UI's overlay (src/ui/overlay.ts) in Chromium, as spikes/dom/FINDINGS.md checked
// the chosen option: on a test page with modal dialogs, full screen, a fixed element with the
// highest z-index over the overlay's corner, and style rules that try to hide or move the host
// (tests/fixtures/overlay.html). The overlay runs here without the extension, with a test button
// in the bubble (overlay-harness.ts), so each check can see whether the User can see the bubble,
// click the button, and give it keyboard focus. tests/e2e/overlay-content.spec.ts checks that the
// content script starts the overlay. Criteria: 2.8, 3.10, 8.19, 14.5, 14.6, 14.7, 14.10.
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { BUBBLE_FONT } from '../../src/shared/constants.ts';
import { GHOST_STATES } from '../../src/ui/ghost-sprite.ts';
import { UI_COLORS } from '../../src/ui/styles.ts';
import { startFixtureServer, type FixtureServer } from '../support/fixture-server.ts';

// The full Chromium build, as the extension tests use. Its headless mode runs full screen.
test.use({ channel: 'chromium' });

const HARNESS_ENTRY = fileURLToPath(new URL('overlay-harness.ts', import.meta.url));

/** What the User can do with the overlay, as checkOverlay() finds it. */
interface OverlayCheck {
  parent: string | null;                         // the host's parent element: its id, or its tag name
  open: boolean;                                 // the host is a shown popover
  inFront: boolean;                              // nothing of the Page is drawn over the bubble
  click: boolean;                                // a mouse click on the test button reaches it
  focus: boolean;                                // the test button can take keyboard focus
}

const USABLE = { open: true, inFront: true, click: true, focus: true } as const;

let server: FixtureServer;
let harnessScript: string;

/** Bundles the harness and the overlay into one classic script, as the content script is bundled. */
async function bundleHarness(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    build: {
      write: false,
      emptyOutDir: false,
      minify: false,
      lib: { entry: HARNESS_ENTRY, formats: ['iife'], name: 'overlayHarness' },
    },
  });
  for (const output of Array.isArray(result) ? result : [result]) {
    if (!('output' in output)) continue;
    const chunk = output.output.find((item) => item.type === 'chunk');
    if (chunk?.type === 'chunk') return chunk.code;
  }
  throw new Error('Vite built no script for the overlay harness.');
}

test.beforeAll(async () => {
  [server, harnessScript] = await Promise.all([startFixtureServer(), bundleHarness()]);
});

test.afterAll(async () => {
  await server.close();
});

/** Opens the test page with the harness loaded. startHarness() then starts the overlay. */
async function openTestPage(page: Page): Promise<void> {
  await page.goto(new URL('overlay.html', server.origin).href);
  await page.addScriptTag({ content: harnessScript });
}

async function startOverlay(page: Page, textSize = 100): Promise<void> {
  await page.evaluate((size) => window.startHarness(size), textSize);
  await expect.poll(() => hostParent(page)).toBe('html');
}

function hostParent(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const parent = window.harness.overlay.host.parentElement;
    return parent === null ? null : parent.id || parent.localName;
  });
}

function fullscreenElement(page: Page): Promise<string | null> {
  return page.evaluate(() => document.fullscreenElement?.id ?? null);
}

/** Whether every pixel in the area shows pure white on screen, as the bubble's background does. */
async function isWhite(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<boolean> {
  const png = await page.screenshot({ clip });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    if (context === null) return false;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data.every((value) => value >= 250);
  }, png.toString('base64'));
}

/**
 * Checks where the host is and what the User can do with it. The red-tinted element over the
 * overlay's corner, a dialog's dimmed backdrop, or a full-screen element drawn over the bubble
 * would tint its white padding. The click and the focus fail while the host is inert.
 */
async function checkOverlay(page: Page): Promise<OverlayCheck> {
  const spot = await page.evaluate(() => {
    const { overlay, button } = window.harness;
    const bubble = overlay.regions.bubble.getBoundingClientRect();
    const target = button.getBoundingClientRect();
    const parent = overlay.host.parentElement;
    return {
      parent: parent === null ? null : parent.id || parent.localName,
      open: overlay.host.matches(':popover-open'),
      drawn: bubble.width > 0,
      // In the bubble's left padding, clear of its rounded corners and of the button.
      padding: { x: bubble.x + 6, y: bubble.y + bubble.height / 2 - 2, width: 4, height: 4 },
      center: { x: target.x + target.width / 2, y: target.y + target.height / 2 },
    };
  });
  const inFront = spot.drawn && (await isWhite(page, spot.padding));
  const before = await page.evaluate(() => window.harness.clicks);
  if (spot.drawn) await page.mouse.click(spot.center.x, spot.center.y);
  const click = (await page.evaluate(() => window.harness.clicks)) > before;
  const focus = await page.evaluate(() => {
    const { overlay, button } = window.harness;
    button.focus();
    const focused = overlay.root.activeElement === button;
    button.blur();
    return focused;
  });
  return { parent: spot.parent, open: spot.open, inFront, click, focus };
}

test('stays in front of the Page without taking focus, and lets the Page take clicks outside the Ghost and the bubble (2.8, 3.10)', async ({ page }) => {
  await openTestPage(page);
  await page.focus('#page-field');
  await startOverlay(page);

  expect(await page.evaluate(() => document.activeElement?.id)).toBe('page-field');
  // In front of the Page's fixed element with the highest z-index, whatever the Page's rules say.
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });
  await page.click('#page-button');
  await expect(page.locator('#page-button')).toHaveAttribute('data-clicks', '1');
  // The Page's rule for every backdrop in the top layer does not dim the Page under the host.
  expect(await isWhite(page, { x: 1000, y: 10, width: 4, height: 4 })).toBe(true);
});

test('moves into each modal dialog the Page opens and back, and stays usable (8.19)', async ({ page }) => {
  await openTestPage(page);
  await startOverlay(page);

  await page.click('#open-dialog');
  await expect.poll(() => hostParent(page)).toBe('dialog');
  expect(await checkOverlay(page)).toEqual({ parent: 'dialog', ...USABLE });
  await page.click('#open-dialog2');
  await expect.poll(() => hostParent(page)).toBe('dialog2');
  expect(await checkOverlay(page)).toEqual({ parent: 'dialog2', ...USABLE });
  await page.click('#close-dialog2');
  await expect.poll(() => hostParent(page)).toBe('dialog');
  expect(await checkOverlay(page)).toEqual({ parent: 'dialog', ...USABLE });
  await page.click('#close-dialog');
  await expect.poll(() => hostParent(page)).toBe('html');
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });

  // The Page closes the dialog and removes it in one step, and the host leaves with it.
  await page.click('#open-dialog');
  await expect.poll(() => hostParent(page)).toBe('dialog');
  await page.evaluate(() => {
    const dialog = document.getElementById('dialog') as HTMLDialogElement;
    dialog.close();
    dialog.remove();
  });
  await expect.poll(() => hostParent(page)).toBe('html');
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });
});

test('goes back on the Page when the Page removes it, and a Page that keeps removing it cannot freeze the browser', async ({ page }) => {
  await openTestPage(page);
  await startOverlay(page);

  await page.evaluate(() => window.harness.overlay.host.remove());
  await expect.poll(() => hostParent(page)).toBe('html');
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });

  // Without a limit, putting the host back and the Page removing it would run in microtasks
  // forever, and no animation frame would come.
  const fight = await page.evaluate(async () => {
    const { host } = window.harness.overlay;
    let removals = 0;
    const remover = new MutationObserver(() => {
      if (!host.isConnected) return;
      removals += 1;
      host.remove();
    });
    remover.observe(document, { childList: true, subtree: true });
    host.remove();
    for (let frames = 0; frames < 10; frames++) await new Promise((resolve) => requestAnimationFrame(resolve));
    remover.disconnect();
    return { removals };
  });
  // The overlay kept putting the host back in each frame.
  expect(fight.removals).toBeGreaterThanOrEqual(10);
  await expect.poll(() => hostParent(page)).toBe('html');
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });
});

test('moves into the full-screen element and back, keeping focus inside the overlay (8.19)', async ({ page }) => {
  await openTestPage(page);
  await startOverlay(page);
  await page.evaluate(() => window.harness.button.focus());

  // The key press reaches the Page's own listener from the focused button.
  await page.keyboard.press('f');
  await expect.poll(() => fullscreenElement(page)).toBe('player');
  await expect.poll(() => hostParent(page)).toBe('player');
  expect(await page.evaluate(() => window.harness.overlay.root.activeElement === window.harness.button)).toBe(true);
  expect(await checkOverlay(page)).toEqual({ parent: 'player', ...USABLE });

  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => fullscreenElement(page)).toBeNull();
  await expect.poll(() => hostParent(page)).toBe('html');
  expect(await checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });
});

test('stays drawn in front of a full-screen video from <html>, and is usable again when full screen ends (8.19)', async ({ page }) => {
  await openTestPage(page);
  await startOverlay(page);

  await page.click('#fullscreen-video');
  await expect.poll(() => fullscreenElement(page)).toBe('video');
  // A video can't draw what it holds, so the host stays on <html>, drawn in front of the video,
  // and Chrome keeps everything outside the full-screen element inert until full screen ends.
  await expect.poll(() => checkOverlay(page)).toEqual({ parent: 'html', open: true, inFront: true, click: false, focus: false });

  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => fullscreenElement(page)).toBeNull();
  await expect.poll(() => checkOverlay(page)).toEqual({ parent: 'html', ...USABLE });
});

test('sizes all text from Text_Size in px, whatever the Page sets, in the bubble font on an opaque background (14.5, 14.6, 14.10)', async ({ page }) => {
  await openTestPage(page);
  await startOverlay(page, 200);

  const styles = () =>
    page.evaluate(() => {
      const { overlay, button } = window.harness;
      const { host, regions } = overlay;
      const bubble = getComputedStyle(regions.bubble);
      return {
        host: { fontSize: getComputedStyle(host).fontSize, pointerEvents: getComputedStyle(host).pointerEvents },
        bubble: {
          fontSize: bubble.fontSize,
          fontFamily: bubble.fontFamily,
          color: bubble.color,
          backgroundColor: bubble.backgroundColor,
          overflowWrap: bubble.overflowWrap,
          pointerEvents: bubble.pointerEvents,
        },
        button: { fontSize: getComputedStyle(button).fontSize, fontFamily: getComputedStyle(button).fontFamily },
        ghost: getComputedStyle(regions.ghost).pointerEvents,
        spotlight: getComputedStyle(regions.spotlight).pointerEvents,
      };
    });
  const [red, green, blue] = [1, 3, 5].map((start) => Number.parseInt(UI_COLORS.text.slice(start, start + 2), 16));
  expect(await styles()).toEqual({
    host: { fontSize: '40px', pointerEvents: 'none' },
    bubble: {
      fontSize: '40px',
      fontFamily: BUBBLE_FONT,
      color: `rgb(${red}, ${green}, ${blue})`,
      backgroundColor: 'rgb(255, 255, 255)',
      overflowWrap: 'anywhere',
      pointerEvents: 'auto',
    },
    // Controls take the bubble's font too, not the browser's own.
    button: { fontSize: '40px', fontFamily: BUBBLE_FONT },
    ghost: 'auto',
    spotlight: 'none',
  });

  await page.evaluate(() => window.harness.overlay.setTextSize(100));
  expect((await styles()).bubble.fontSize).toBe('20px');
});

test('shows no overlay on an SVG file, which has no body', async ({ page }) => {
  await page.goto('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  await page.evaluate(harnessScript);

  expect(await page.evaluate(() => window.startOverlay({ textSize: 100 }))).toBeNull();
});

test('shows still Ghost frames and turns motion off while reduced motion is on (14.7)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openTestPage(page);
  await startOverlay(page);
  // An element that later styles might animate.
  await page.evaluate(() => {
    const moving = document.createElement('div');
    moving.style.transition = 'opacity 2s';
    moving.style.animation = 'spin 2s infinite';
    window.harness.overlay.regions.content.append(moving);
  });
  const motion = () =>
    page.evaluate(() => {
      const { overlay } = window.harness;
      const moving = overlay.regions.content.lastElementChild as HTMLElement;
      return {
        reducedMotion: overlay.reducedMotion,
        ghostMotions: overlay.regions.ghost.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'animateTransform').length,
        transitionDuration: getComputedStyle(moving).transitionDuration,
        animationName: getComputedStyle(moving).animationName,
      };
    });

  expect(await motion()).toEqual({ reducedMotion: true, ghostMotions: 0, transitionDuration: '0s', animationName: 'none' });
  const motionsPerState = await page.evaluate((states) => {
    const { overlay } = window.harness;
    return states.map((state) => {
      overlay.setGhost(state);
      return overlay.regions.ghost.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'animateTransform').length;
    });
  }, [...GHOST_STATES]);
  expect(motionsPerState).toEqual(GHOST_STATES.map(() => 0));

  // When the preference turns off, the Ghost gets its calm motions back.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(async () => (await motion()).reducedMotion).toBe(false);
  const after = await motion();
  expect(after.ghostMotions).toBeGreaterThan(0);
  expect([after.transitionDuration, after.animationName]).toEqual(['2s', 'spin']);
});

test('replaces an overlay host that an earlier extension instance left on the Page, and the old overlay gives way', async ({ page }) => {
  await openTestPage(page);
  const hosts = await page.evaluate(async () => {
    let oldCurrent = true;
    const old = window.startOverlay({ textSize: 100, isCurrent: () => oldCurrent });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    // The extension reloads: the old content script loses its connection, and a new one starts.
    oldCurrent = false;
    const fresh = window.startOverlay({ textSize: 100 });
    for (let frame = 0; frame < 5; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    return {
      marked: document.querySelectorAll('[data-kindly-ghost-host]').length,
      oldConnected: old?.host.isConnected,
      freshOpen: fresh?.host.matches(':popover-open'),
    };
  });
  expect(hosts).toEqual({ marked: 1, oldConnected: false, freshOpen: true });
});
