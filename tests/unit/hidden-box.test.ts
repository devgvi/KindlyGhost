// @vitest-environment jsdom
// Checks that a dialog, cookie banner, or widget counts only when the User can see it (task 24.2),
// on the page modelled in tests/fixtures/hidden-consent.html (https://www.lemonde.fr/ after the
// User accepted cookies): a consent box that is in the DOM with its text but is off-screen,
// `visibility: hidden`, fully transparent, `aria-hidden`, `inert`, or has no size, leaves
// `dialogs` empty, and the Local_Fallback says nothing about a box. A box with only a dialog role
// in the flow of the page is page content. A really visible cookie banner is still found.
// jsdom does no layout, so each test gives the boxes the sizes that the fixture's data-rect says.
// Criteria: 4.5, 6.10.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fallbackSteps, fallbackSummary } from '../../src/helper/local-fallback.ts';
import { HELPER_INSTRUCTIONS, FALLBACK_READING, fallbackWants } from '../../src/helper/text.ts';
import { outlineJson } from '../../src/helper/prompt.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const FIXTURE = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'hidden-consent.html'), 'utf8');

/** The rectangle that the fixture's data-rect gives the element or the nearest element around it. */
function rectOf(element: Element): DOMRect {
  let [left, top, width, height] = [0, 0, 100, 20];
  if (element === document.documentElement || element === document.body) [width, height] = [1280, 720];
  else {
    const given = element.closest('[data-rect]')?.getAttribute('data-rect');
    if (given !== undefined && given !== null) [left, top, width, height] = given.split(',').map(Number) as [number, number, number, number];
  }
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) };
}

/** The outline of the page with the main text and only this variant of the fixture, with a browser's layout. */
function outlineWith(variant: string) {
  const parsed = new DOMParser().parseFromString(FIXTURE, 'text/html');
  const box = parsed.querySelector(`[data-variant="${variant}"]`);
  expect(box, variant).not.toBeNull();
  document.title = parsed.title;
  document.body.innerHTML = `${parsed.querySelector('main')?.outerHTML ?? ''}${box?.outerHTML ?? ''}`;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rectOf(this);
  });
  return buildOutline(document);
}

const HIDDEN_VARIANTS = ['offscreen', 'visibility-hidden', 'opacity-zero', 'aria-hidden', 'inert', 'zero-size'];

describe('a consent box that the User cannot see', () => {
  it.each(HIDDEN_VARIANTS)('leaves it out of the outline: %s', (variant) => {
    const outline = outlineWith(variant);
    expect(outline.dialogs).toEqual([]);
    expect(outline.dialogs.some((dialog) => dialog.cookie)).toBe(false);
    // Its text and buttons stay out of the page text and buttons too.
    expect(outlineJson(outline)).not.toContain('We use cookies');
    expect(outline.buttons).toEqual([]);
  });

  it.each(HIDDEN_VARIANTS)('gives a Local_Fallback summary and steps that say nothing about a box: %s', (variant) => {
    const outline = outlineWith(variant);
    expect(fallbackSummary(outline)).toEqual(FALLBACK_READING);
    expect(fallbackSteps(outline)).toEqual({ steps: [] });
  });

  it('keeps a dialog with only a dialog role in the flow of the page as page content, not a box', () => {
    const outline = outlineWith('in-flow-dialog');
    expect(outline.dialogs).toEqual([]);
    expect(outline.text).toContain('15:43 Rain is on the way.');
    expect(fallbackSummary(outline)).toEqual(FALLBACK_READING);
    expect(JSON.stringify(fallbackSummary(outline))).not.toMatch(/box|cookie/i);
  });

  it('ignores a dialog that the outline marks as not visible', () => {
    const outline = outlineWith('offscreen');
    outline.dialogs = [{ selector: '#x', text: 'Answer me.', cookie: false, visible: false, buttons: [{ selector: '#y', label: 'Go' }] }];
    expect(fallbackSummary(outline)).toEqual(FALLBACK_READING);
    expect(fallbackSteps(outline)).toEqual({ steps: [] });
  });
});

describe('a cookie banner that the User can see', () => {
  it('is still found, marked cookie and visible, and the Local_Fallback names the cookie message', () => {
    const outline = outlineWith('visible-banner');
    expect(outline.dialogs).toEqual([
      {
        selector: '#banner',
        text: 'We use cookies to make this website work.',
        cookie: true,
        visible: true,
        buttons: [
          { selector: '#banner-accept', label: 'Accept all' },
          { selector: '#banner-reject', label: 'Reject all' },
        ],
      },
    ]);
    expect(fallbackSummary(outline).wants).toBe(fallbackWants('cookie'));
    expect(fallbackSteps(outline).steps).toHaveLength(1);
    expect(outlineJson(outline)).toContain('"visible":true');
  });

  it('says "a box on this page" for any other visible dialog, never "in front of the page"', () => {
    expect(fallbackWants('dialog')).toBe('First, it wants you to answer the box on this page.');
  });
});

describe('the Helper instructions', () => {
  it('tell the AI_Model to talk only about boxes that the outline lists as visible', () => {
    expect(HELPER_INSTRUCTIONS).toContain('Only talk about a box if the outline lists it as visible.');
  });
});
