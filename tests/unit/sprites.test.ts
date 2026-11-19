// Checks the Ghost sprites and `npm run sprites` (task 8.1; design.md "Ghost_UI", Calm_Style and
// motion, and "Example and unit tests", Build and manifest): the committed Ghost animation states
// equal a fresh run of the generator, each state has a still frame for reduced motion, no state
// flashes or shakes, every motion stops within 5 seconds, the sprites hold no text, and neither
// the source nor the generated modules hold a Microsoft_Mark.
// Criteria: 2.9, 8.11, 14.7, 15.1, 15.2, 15.5.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import type { SpriteNode } from '../../src/ui/ghost-sprite.ts';
import { GHOST_SPRITES, GHOST_STATES } from '../../src/ui/sprites/index.ts';
import { GENERATED_MARK, renderSprites, SPRITE_OUTPUT, SPRITE_SOURCE } from '../../tools/sprites/render.ts';
import {
  GHOST_STATE_SPECS,
  MAX_MOTION_MS,
  MAX_SHIFT,
  MAX_TURN,
  MIN_STEP_MS,
  type GhostStateSpec,
  type Motion,
} from '../../tools/sprites/states.ts';
import { parseXml, type XmlElement } from '../../tools/sprites/xml.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function read(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

const SOURCE = read(SPRITE_SOURCE);

/** The modules in src/ui/sprites/ that the generator wrote, by file name. */
function generatedFiles(): Map<string, string> {
  const files = new Map<string, string>();
  for (const name of readdirSync(join(ROOT, SPRITE_OUTPUT)).sort()) {
    const text = read(join(SPRITE_OUTPUT, name));
    if (text.startsWith(GENERATED_MARK)) files.set(name, text);
  }
  return files;
}

function* walk(node: SpriteNode): Generator<SpriteNode> {
  yield node;
  for (const child of node[2] ?? []) yield* walk(child);
}

/** The tree with its SMIL motions left out. */
function withoutMotion([tag, attributes, children = []]: SpriteNode): SpriteNode {
  const kept = children.filter(([childTag]) => childTag !== 'animateTransform').map(withoutMotion);
  return kept.length > 0 ? [tag, attributes, kept] : [tag, attributes];
}

function motionsOf(tree: SpriteNode): Readonly<Record<string, string>>[] {
  return [...walk(tree)].filter(([tag]) => tag === 'animateTransform').map(([, attributes]) => attributes);
}

const SPRITES = GHOST_STATES.map((state) => [state, GHOST_SPRITES[state]] as const);
/** The tags a sprite may use: groups, plain shapes, and SMIL motions of the transform only. */
const TAGS = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'animateTransform']);
/** Every attribute of a motion. With no begin, end, fill, or repeatDur, it starts when shown, plays its repeats, and returns to the pose. */
const MOTION_ATTRIBUTES = ['additive', 'attributeName', 'calcMode', 'dur', 'keySplines', 'keyTimes', 'repeatCount', 'type', 'values'];

function spec(name: string): GhostStateSpec {
  const found = GHOST_STATE_SPECS.find((state) => state.name === name);
  if (found === undefined) throw new Error(`tools/sprites/states.ts has no state "${name}"`);
  return found;
}

describe('npm run sprites', () => {
  it('runs the generator in tools/sprites/', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string | undefined> };
    expect(scripts.sprites).toBe('node tools/sprites/generate.ts');
  });

  it('wrote the committed states, which equal a fresh run of the generator (15.1)', () => {
    const fresh = renderSprites(SOURCE);
    const committed = generatedFiles();

    expect([...fresh.keys()]).toEqual([...GHOST_STATE_SPECS.map(({ name }) => `${name}.ts`), 'index.ts']);
    expect([...committed.keys()].sort()).toEqual([...fresh.keys()].sort());
    for (const [name, text] of fresh) {
      expect(committed.get(name), `${SPRITE_OUTPUT}/${name} is out of date. Run npm run sprites.`).toBe(text);
    }
    expect(GHOST_STATES).toEqual(GHOST_STATE_SPECS.map(({ name }) => name));
  });
});

describe('Ghost animation states', () => {
  it('each have a still frame, the same pose with no motion, for reduced motion (14.7)', () => {
    for (const [state, sprite] of SPRITES) {
      expect(motionsOf(sprite.animated).length, state).toBeGreaterThan(0);
      expect(motionsOf(sprite.still), state).toEqual([]);
      expect(sprite.still, state).toEqual(withoutMotion(sprite.animated));
    }
  });

  it('use only groups, shapes, and motions of the transform, so nothing flashes or changes color (2.9, 8.11)', () => {
    for (const [state, sprite] of SPRITES) {
      for (const [tag, attributes] of walk(sprite.animated)) {
        expect(TAGS.has(tag), `${state}: <${tag}>`).toBe(true);
        for (const [name, value] of Object.entries(attributes)) {
          expect(name, `${state}: <${tag} ${name}>`).not.toMatch(/^(?:on|style$|class$|href$|xlink:)/i);
          expect(value, `${state}: <${tag} ${name}>`).not.toMatch(/url\s*\(/i);
        }
      }
      for (const motion of motionsOf(sprite.animated)) {
        expect(Object.keys(motion).sort(), state).toEqual(MOTION_ATTRIBUTES);
        expect([motion.attributeName, motion.additive], state).toEqual(['transform', 'sum']);
        expect(['translate', 'rotate'], state).toContain(motion.type);
      }
    }
  });

  it('keep the limits that Calm_Style and WCAG 2.2.2 and 2.3.1 set', () => {
    expect(MAX_MOTION_MS).toBeLessThanOrEqual(5_000);
    // A part changes direction only between two steps: at most three times a second.
    expect(MIN_STEP_MS).toBeGreaterThanOrEqual(1_000 / 3);
  });

  it('never shake: each step lasts at least MIN_STEP_MS, and parts move and turn only a little (2.9, 8.11)', () => {
    for (const [state, sprite] of SPRITES) {
      for (const motion of motionsOf(sprite.animated)) {
        const durMs = Number(/^(\d+)ms$/.exec(motion.dur ?? '')?.[1]);
        const keyTimes = (motion.keyTimes ?? '').split(';').map(Number);
        const values = (motion.values ?? '').split(';').map((value) => value.trim().split(/\s+/).map(Number));
        expect(values, state).toHaveLength(keyTimes.length);
        keyTimes.slice(1).forEach((time, step) => {
          expect((time - (keyTimes[step] ?? 0)) * durMs + 0.5, `${state}: step ${step}`).toBeGreaterThanOrEqual(MIN_STEP_MS);
        });
        const sizes = values.map(([a = 0, b = 0]) => (motion.type === 'translate' ? Math.max(Math.abs(a), Math.abs(b)) : Math.abs(a)));
        expect(Math.max(...sizes), state).toBeLessThanOrEqual(motion.type === 'translate' ? MAX_SHIFT : MAX_TURN);
      }
    }
  });

  it('stop within 5 seconds and end on the still frame (14.7, WCAG 2.2.2)', () => {
    for (const [state, sprite] of SPRITES) {
      for (const motion of motionsOf(sprite.animated)) {
        const repeat = Number(motion.repeatCount);
        const durMs = Number(/^(\d+)ms$/.exec(motion.dur ?? '')?.[1]);
        expect(Number.isInteger(repeat) && repeat >= 1, `${state}: repeatCount ${motion.repeatCount}`).toBe(true);
        expect(durMs * repeat, state).toBeLessThanOrEqual(MAX_MOTION_MS);
        const values = (motion.values ?? '').split(';');
        // The first number of each value is the x shift or the angle, and the second is the y shift or the pivot.
        const [first, last] = [values[0], values[values.length - 1]].map((value) => value?.trim().split(/\s+/).map(Number));
        expect(first?.[0], state).toBe(0);
        expect(last?.[0], state).toBe(0);
        if (motion.type === 'translate') expect([first?.[1], last?.[1]], state).toEqual([0, 0]);
      }
    }
  });

  it('are decorative, hold no text that a screen reader could read, and share one viewBox (14.1)', () => {
    // One viewBox for every state, so the Ghost keeps its size and place when its state changes.
    const viewBox = GHOST_SPRITES.idle.still[1].viewBox;
    expect(viewBox).toMatch(/^0 0 \d+ \d+$/);
    for (const [state, sprite] of SPRITES) {
      for (const tree of [sprite.animated, sprite.still]) {
        const [tag, attributes] = tree;
        expect(tag, state).toBe('svg');
        expect(attributes['aria-hidden'], state).toBe('true');
        expect(attributes.viewBox, state).toBe(viewBox);
        for (const [, nodeAttributes] of [...walk(tree)].slice(1)) {
          expect(Object.keys(nodeAttributes).filter((name) => /^(?:aria-|role$|title$|lang$)/.test(name)), state).toEqual([]);
        }
      }
    }
  });
});

describe('Microsoft_Marks', () => {
  it('appear nowhere in the source, the generated modules, or the code that shows them (15.2, 15.5)', () => {
    const files = generatedFiles();
    expect(files.size).toBe(GHOST_STATES.length + 1);
    expect(findMicrosoftMarks(SOURCE)).toEqual([]);
    expect(findMicrosoftMarks(read('src/ui/ghost-sprite.ts'))).toEqual([]);
    for (const [name, text] of files) expect(findMicrosoftMarks(text), name).toEqual([]);
  });
});

describe('the Ghost_Sprite_Source', () => {
  /** Text that a screen reader reads when someone opens the source by itself. */
  function readableText(element: XmlElement): string[] {
    return element.children.flatMap((child) => ('text' in child ? [child.text.trim()] : readableText(child)));
  }

  it('has a title and a description in Plain_Language and Calm_Style', () => {
    const texts = readableText(parseXml(SOURCE));
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(checkPlainLanguage(text).ok, text).toBe(true);
      expect(text).not.toContain('!');
      expect(text.match(/\b[A-Z]{2,}\b/g)?.filter((word) => !['OK', 'ID', 'PIN'].includes(word)) ?? [], text).toEqual([]);
    }
  });
});

describe('the generator', () => {
  const idle = spec('idle');

  /** The idle state's float, with one change. */
  function float(change: { keyframes?: [number, number][]; stepsMs?: number[]; repeat?: number }): Motion {
    return { type: 'translate', keyframes: [[0, 0], [0, -3], [0, 0]], stepsMs: [1_200, 1_200], repeat: 1, ...change };
  }

  const badSources: [string, string, RegExp][] = [
    ['a script', '<script>run()</script>', /<script> is not allowed/],
    ['text', '<text x="10" y="10">Boo</text>', /<text> is not allowed/],
    ['a motion of its own', '<animate attributeName="opacity" values="1;0;1" dur="200ms" repeatCount="indefinite"/>', /<animate> is not allowed/],
  ];
  it.each(badSources)('rejects a source with %s', (_what, element, message) => {
    expect(() => renderSprites(SOURCE.replace('<g id="fog"', `${element}<g id="fog"`))).toThrow(message);
  });

  const badMotions: [string, Motion, RegExp][] = [
    ['changes direction too fast', float({ stepsMs: [100, 100] }), /shorter than 350 ms/],
    ['runs longer than 5 seconds', float({ repeat: 3 }), /longer than 5000 ms/],
    ['does not end at the pose', float({ keyframes: [[0, 0], [0, -3], [0, -1]] }), /start and end at the pose/],
  ];
  it.each(badMotions)('rejects a motion that %s', (_what, motion, message) => {
    expect(() => renderSprites(SOURCE, [{ ...idle, motions: { ghost: motion } }])).toThrow(message);
  });

  it('rejects a state that shows an option the source does not have', () => {
    expect(() => renderSprites(SOURCE, [{ ...idle, slots: { ...idle.slots, eyes: 'eyes-wide' } }])).toThrow(/no such option/);
  });

  it('names the line of a mistake in the source', () => {
    expect(() => renderSprites(SOURCE.replace('</svg>', '</g>'))).toThrow(/^line \d+: <\/g> cannot close <svg> from line 1$/);
  });
});
