// @vitest-environment jsdom
// Checks createGhostSprite(), which turns a generated Ghost animation state into an inline SVG
// element for the overlay's shadow root (design.md "Ghost_UI"). Criteria: 14.7, 15.1.
import { describe, expect, it } from 'vitest';
import { createGhostSprite, GHOST_STATES } from '../../src/ui/ghost-sprite.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

function motions(svg: SVGSVGElement): Element[] {
  return [...svg.getElementsByTagNameNS(SVG_NS, 'animateTransform')];
}

describe('createGhostSprite', () => {
  it.each(GHOST_STATES)('builds the %s state as a decorative SVG element with calm motions', (state) => {
    const svg = createGhostSprite(document, state, { still: false });

    expect([svg.namespaceURI, svg.localName]).toEqual([SVG_NS, 'svg']);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('viewBox')).toMatch(/^0 0 \d+ \d+$/);
    expect(svg.textContent).toBe('');
    expect(motions(svg).length).toBeGreaterThan(0);
    for (const element of svg.querySelectorAll('*')) expect(element.namespaceURI).toBe(SVG_NS);
    for (const motion of motions(svg)) expect(motion.getAttribute('repeatCount')).toMatch(/^[1-9]\d*$/);
  });

  it.each(GHOST_STATES)('builds the still frame of the %s state with no motion, for reduced motion (14.7)', (state) => {
    const animated = createGhostSprite(document, state, { still: false });
    const still = createGhostSprite(document, state, { still: true });

    expect(motions(still)).toEqual([]);
    expect(still.getAttribute('aria-hidden')).toBe('true');
    expect(still.querySelectorAll('*')).toHaveLength(animated.querySelectorAll('*').length - motions(animated).length);
  });
});
