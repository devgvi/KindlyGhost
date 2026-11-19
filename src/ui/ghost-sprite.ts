// The Ghost's sprites (design.md "Ghost_UI", Requirement 15 criterion 1). `npm run sprites`
// generates every Ghost animation state from tools/sprites/ghost-source.svg into src/ui/sprites/
// as plain data, and this module turns one state into an inline SVG element for the overlay's
// shadow root. It builds the element with createElementNS(), so no markup is parsed, and the
// content script loads no image file (the manifest lists no web_accessible_resources).
import { GHOST_SPRITES, type GhostState } from './sprites/index.ts';

export { GHOST_STATES, type GhostState } from './sprites/index.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** One SVG element: its tag, its attributes in order, and its child elements. Sprites hold no text. */
export type SpriteNode = readonly [
  tag: string,
  attributes: Readonly<Record<string, string>>,
  children?: readonly SpriteNode[],
];

/** One Ghost animation state. */
export interface GhostSprite {
  /** The state with its calm motions, which stop within 5 seconds and end on the still frame. */
  readonly animated: SpriteNode;
  /** The same pose with no motion, for while the reduced-motion preference is on (14.7). */
  readonly still: SpriteNode;
}

export interface GhostSpriteOptions {
  /** True while matchMedia('(prefers-reduced-motion: reduce)') matches, to show the still frame. */
  readonly still: boolean;
}

/**
 * Builds a new <svg> element that shows the Ghost in the given state. The element is decorative
 * (aria-hidden="true"), because the Speech_Bubble text carries the meaning. Its motions start
 * when it joins the document, so build a new element for each change of state, and build the
 * still frame when the reduced-motion preference turns on.
 */
export function createGhostSprite(doc: Document, state: GhostState, options: GhostSpriteOptions): SVGSVGElement {
  const sprite = GHOST_SPRITES[state];
  return build(doc, options.still ? sprite.still : sprite.animated) as SVGSVGElement;
}

function build(doc: Document, [tag, attributes, children = []]: SpriteNode): SVGElement {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  for (const child of children) element.append(build(doc, child));
  return element;
}
