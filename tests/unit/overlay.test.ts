// @vitest-environment jsdom
// Checks the parts of the Ghost_UI's overlay (src/ui/overlay.ts) that need no top layer: the
// host and its regions as buildOverlay() makes them, the order in which the overlay follows
// modal dialogs and the full-screen element, and no overlay in a browser without popovers. jsdom
// has no popovers, moveBefore(), or full screen, so tests/e2e/overlay.spec.ts checks the rest in
// Chromium. Criteria: 3.10, 8.19, 14.4, 14.12.
import { describe, expect, it } from 'vitest';
import { buildOverlay, inStartOrder, startOverlay } from '../../src/ui/overlay.ts';

describe('buildOverlay', () => {
  it('makes a popover host with a closed shadow root, and nothing on the Page yet', () => {
    const { host, root } = buildOverlay(100);

    expect(host.localName).toBe('div');
    expect(host.getAttribute('popover')).toBe('manual');
    expect(host.isConnected).toBe(false);
    expect(host.shadowRoot).toBeNull();
    expect(root.mode).toBe('closed');
    expect(host.childNodes).toHaveLength(0);
  });

  it('puts the regions in reading order, in English from left to right, with the warnings above the content', () => {
    const { root, regions } = buildOverlay(100);
    const [ui, ...others] = root.children;

    expect(others).toEqual([]);
    expect(ui?.getAttribute('lang')).toBe('en');
    expect(ui?.getAttribute('dir')).toBe('ltr');
    expect([...(ui?.children ?? [])]).toEqual([regions.spotlight, regions.ghost, regions.bubble, regions.status, regions.alert]);
    expect([...regions.bubble.children]).toEqual([regions.warnings, regions.content]);
  });

  it('starts with the Spotlight, the Ghost, and the bubble hidden, and the live regions there from the start (14.4, 14.12)', () => {
    const { root, regions } = buildOverlay(100);

    expect([regions.spotlight.hidden, regions.ghost.hidden, regions.bubble.hidden]).toEqual([true, true, true]);
    expect([regions.status.hidden, regions.alert.hidden]).toEqual([false, false]);
    expect(regions.status.getAttribute('role')).toBe('status');
    expect(regions.alert.getAttribute('role')).toBe('alert');
    // Showing the host moves no focus, and no Built_In_Text lives here (3.10).
    expect(root.querySelector('[autofocus], [tabindex]')).toBeNull();
    expect(root.textContent).toBe('');
  });
});

describe('inStartOrder', () => {
  it('adds the modal dialogs and the full-screen element that started, newest last', () => {
    expect(inStartOrder([], ['dialog', 'player'])).toEqual(['dialog', 'player']);
    expect(inStartOrder(['dialog'], ['dialog', 'second'])).toEqual(['dialog', 'second']);
  });

  it('keeps the start order of those still open, whatever order the Page lists them in', () => {
    expect(inStartOrder(['second', 'dialog'], ['dialog', 'second', 'player'])).toEqual(['second', 'dialog', 'player']);
  });

  it('drops those that closed, and puts one that opens again last', () => {
    const closed = inStartOrder(['dialog', 'second'], ['second']);
    expect(closed).toEqual(['second']);
    expect(inStartOrder(closed, ['dialog', 'second'])).toEqual(['second', 'dialog']);
    expect(inStartOrder(closed, [])).toEqual([]);
  });
});

it('shows no overlay in a browser without popovers, and leaves the Page alone', () => {
  expect('showPopover' in HTMLElement.prototype).toBe(false);
  const before = [...document.documentElement.children];

  expect(startOverlay({ textSize: 100 })).toBeNull();
  expect([...document.documentElement.children]).toEqual(before);
});
