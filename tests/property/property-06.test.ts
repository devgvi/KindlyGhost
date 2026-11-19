// @vitest-environment jsdom
// Property 6: Grounded steps (design.md "Correctness Properties").
// Validates: Requirements 5.11, 5.12.
//
// Each run builds a page with repeated forms and duplicate ids, and a StepsAnswer that mixes the
// outline's selectors with selectors that match no element or several, and with invalid CSS. The
// steps that reach the Ghost_UI must be exactly the answer's steps, in answer order, whose
// selector is in the outline and matches one element, with `fieldKind` from the outline. Then the
// page changes between highlights, and the step cursor must skip every step whose selector no
// longer matches exactly one element. jsdom does no layout, so check-visibility.ts stands in for
// checkVisibility().
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { groundSteps, keepMatchingSteps } from '../../src/helper/grounding.ts';
import type { StepsAnswer } from '../../src/helper/provider.ts';
import type { FieldKind, PageOutline } from '../../src/shared/types.ts';
import { stepCursor } from '../../src/ui/step-cursor.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

const RUNS = { numRuns: 20 };
const IDS = ['', '', 'name', 'email', 'dup', 'go'] as const;
const FIELD_TYPES = ['text', 'email', 'password', 'checkbox', 'tel'] as const;
const DECOYS = ['#dup', 'input', 'button', 'form', '#nowhere', 'p', 'body > form'];
const INVALID = ['[[', '#', 'a:::b', '>>', 'input[', ':nth-of-type(', ''];

interface Field {
  type: (typeof FIELD_TYPES)[number];
  id: string;
  label: string;
  required: boolean;
}
interface Section {
  fields: Field[];
  buttonId: string;
}

const fieldArb: fc.Arbitrary<Field> = fc.record({
  type: fc.constantFrom(...FIELD_TYPES),
  id: fc.constantFrom(...IDS),
  label: fc.constantFrom('Name', 'Email', 'Card number', 'Code', ''),
  required: fc.boolean(),
});
const sectionArb: fc.Arbitrary<Section> = fc.record({
  fields: fc.array(fieldArb, { minLength: 1, maxLength: 4 }),
  buttonId: fc.constantFrom(...IDS),
});
/** Sections, some of them copied, so the page repeats its structure. */
const pageArb = fc
  .tuple(fc.array(sectionArb, { minLength: 1, maxLength: 3 }), fc.array(fc.nat(), { maxLength: 2 }))
  .map(([sections, copies]) => [...sections, ...copies.map((n) => sections[n % sections.length] as Section)]);

function buildPage(sections: readonly Section[]): void {
  document.body.replaceChildren();
  sections.forEach((section, s) => {
    const form = document.createElement('form');
    section.fields.forEach((field, f) => {
      const label = document.createElement('label');
      label.textContent = field.label;
      const input = document.createElement('input');
      input.type = field.type;
      if (field.id !== '') input.id = field.id;
      input.required = field.required;
      if (field.type === 'password' && f === 0) input.autocomplete = 'cc-number';
      label.append(input);
      form.append(label);
    });
    const button = document.createElement('button');
    button.textContent = `Continue ${s}`;
    if (section.buttonId !== '') button.id = section.buttonId;
    form.append(button);
    document.body.append(form);
  });
}

/** Every selector in the outline with its field kind, read straight from the outline. */
function kindsOf(outline: PageOutline): Map<string, FieldKind> {
  const kinds = new Map<string, FieldKind>();
  const controls = [...outline.forms.flatMap((f) => f.buttons), ...outline.dialogs.flatMap((d) => d.buttons), ...outline.buttons, ...outline.links];
  for (const control of controls) kinds.set(control.selector, null);
  for (const field of outline.forms.flatMap((f) => f.fields)) kinds.set(field.selector, field.kind);
  return kinds;
}

function matchCount(selector: string): number {
  try {
    return document.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

/** Picks answer selectors by index: outline selectors, decoys, and invalid CSS. */
const pickArb = fc.array(fc.tuple(fc.constantFrom('outline', 'decoy', 'invalid'), fc.nat()), { minLength: 1, maxLength: 8 });

function answerFrom(picks: readonly [string, number][], outlineList: readonly string[]): StepsAnswer {
  const pool = (kind: string): readonly string[] => (kind === 'outline' && outlineList.length > 0 ? outlineList : kind === 'invalid' ? INVALID : DECOYS);
  return {
    steps: picks.map(([kind, n], i) => {
      const list = pool(kind);
      return { selector: list[n % list.length] as string, instruction: `Step ${i}.` };
    }),
  };
}

type Change = 'remove' | 'copy' | 'rename' | 'none';
const changeArb = fc.tuple(fc.constantFrom<Change>('remove', 'copy', 'rename', 'none', 'none'), fc.nat(), fc.constantFrom(...IDS));

/** Removes, copies, or renames one input or button of the page. */
function applyChange([change, n, id]: [Change, number, string]): void {
  const targets = [...document.body.querySelectorAll('input, button')];
  const target = targets[n % Math.max(targets.length, 1)];
  if (target === undefined || change === 'none') return;
  if (change === 'remove') target.remove();
  else if (change === 'copy') target.after(target.cloneNode(true));
  else if (id === '') target.removeAttribute('id');
  else target.id = id;
}

describe('Property 6: Grounded steps', () => {
  let restore: () => void = () => undefined;
  beforeAll(() => {
    restore = installCheckVisibility();
  });
  afterAll(() => restore());

  it('passes on exactly the answer steps that the outline holds and that match one element', () => {
    fc.assert(
      fc.property(pageArb, pickArb, (sections, picks) => {
        buildPage(sections);
        const outline = buildOutline(document);
        const kinds = kindsOf(outline);
        const answer = answerFrom(picks, [...kinds.keys()]);
        const expected = answer.steps
          .filter((step) => kinds.has(step.selector) && matchCount(step.selector) === 1)
          .map((step) => ({ ...step, fieldKind: kinds.get(step.selector) ?? null }));
        expect(keepMatchingSteps(groundSteps(answer, outline), document)).toEqual(expected);
      }),
      RUNS,
    );
  });

  it('skips each step whose selector no longer matches one element when its turn comes', () => {
    fc.assert(
      fc.property(pageArb, pickArb, fc.array(changeArb, { minLength: 8, maxLength: 8 }), (sections, picks, changes) => {
        buildPage(sections);
        const outline = buildOutline(document);
        const kinds = kindsOf(outline);
        const steps = keepMatchingSteps(groundSteps(answerFrom(picks, [...kinds.keys()]), outline), document);
        const cursor = stepCursor(steps, document);
        let position = 0;
        for (const change of changes) {
          applyChange(change);
          // The oracle: the first step left whose selector matches exactly one element now.
          let index = position;
          while (index < steps.length && matchCount((steps[index] as { selector: string }).selector) !== 1) index++;
          const shown = cursor.next();
          if (index >= steps.length) {
            expect(shown).toBeNull();
            position = steps.length;
          } else {
            const step = steps[index] as (typeof steps)[number];
            expect(shown?.index).toBe(index);
            expect(shown?.step).toBe(step);
            expect(shown?.element).toBe(document.querySelector(step.selector));
            position = index + 1;
          }
          expect(cursor.remaining).toBe(steps.length - position);
        }
      }),
      RUNS,
    );
  });
});
