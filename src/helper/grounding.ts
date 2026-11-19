// Selector grounding (design.md "Helper", "Selector validation"; 5.11, 5.12). The service worker
// keeps only steps whose selector is one of the outline's selectors, with `fieldKind` taken from
// the outline, never from the answer. The content script then keeps only steps whose selector
// matches exactly one element of the document, and the Ghost_UI checks again before each
// highlight (src/ui/step-cursor.ts).
import type { FieldKind, GuidanceStep, PageOutline } from '../shared/types.ts';
import type { StepsAnswer } from './provider.ts';

/** Every selector in the outline, with the `kind` of its field, or null for a button or link. */
export function outlineSelectors(outline: PageOutline): Map<string, FieldKind> {
  const selectors = new Map<string, FieldKind>();
  const controls = [
    ...outline.forms.flatMap((form) => form.buttons),
    ...outline.dialogs.flatMap((dialog) => dialog.buttons),
    ...outline.buttons,
    ...outline.links,
  ];
  for (const control of controls) selectors.set(control.selector, null);
  // Fields last, so a field's kind wins over any control that shares its selector.
  for (const field of outline.forms.flatMap((form) => form.fields)) selectors.set(field.selector, field.kind);
  return selectors;
}

/** The answer's steps, in answer order, whose selector is in the outline, each with its `fieldKind` (5.11). */
export function groundSteps(answer: StepsAnswer, outline: PageOutline): GuidanceStep[] {
  const selectors = outlineSelectors(outline);
  return answer.steps.flatMap(({ selector, instruction }) => {
    const fieldKind = selectors.get(selector);
    return fieldKind === undefined ? [] : [{ selector, instruction, fieldKind }];
  });
}

/**
 * The element that answers a question (task 23.1), when its selector is one of the outline's
 * field, button, link, or dialog selectors, with its outline label and `fieldKind`. Null for no
 * target, or for a selector that the outline lacks, which is dropped (5.11).
 */
export function groundTarget(selector: string | undefined, outline: PageOutline): { selector: string; label: string; fieldKind: FieldKind } | null {
  if (selector === undefined) return null;
  const fieldKind = outlineSelectors(outline).get(selector);
  if (fieldKind !== undefined) {
    const controls = [
      ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons]),
      ...outline.dialogs.flatMap((dialog) => dialog.buttons),
      ...outline.buttons,
      ...outline.links,
    ];
    const label = controls.find((control) => control.selector === selector)?.label.trim() ?? '';
    return { selector, label, fieldKind };
  }
  return outline.dialogs.some((dialog) => dialog.selector === selector) ? { selector, label: '', fieldKind: null } : null;
}

/** The selectors of the controls in the outline whose label is this text, in any letter case. Each selector counts once. */
function selectorsLabelled(label: string, outline: PageOutline): string[] {
  const wanted = label.replace(/\s+/g, ' ').trim().toLowerCase();
  const controls = [
    ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons]),
    ...outline.dialogs.flatMap((dialog) => dialog.buttons),
    ...outline.buttons,
    ...outline.links,
  ];
  const found = controls.filter((control) => wanted !== '' && control.label.replace(/\s+/g, ' ').trim().toLowerCase() === wanted);
  return [...new Set(found.map((control) => control.selector))];
}

/**
 * The selector to point at for an answer (task 23.7): the control that a label quoted in the
 * answer's text names, when exactly one control in the outline has that label. The model's own
 * `target` stays when it names a control that a quoted label names too, or when no quoted label
 * names exactly one control. When the two disagree, the quoted label wins.
 */
export function targetFromQuote(answer: string, selector: string | undefined, outline: PageOutline): string | undefined {
  const quoted = Array.from(answer.matchAll(/["“]([^"”]+)["”]/g), (match) => selectorsLabelled(match[1] as string, outline));
  const named = quoted.flatMap((found) => (found.length === 1 ? found : []));
  if (named.length === 0 || (selector !== undefined && named.includes(selector))) return selector;
  return named[0];
}

/** The one element that the selector matches, or null when it matches none or several, or is not valid CSS. */
export function onlyMatch(root: ParentNode, selector: string): Element | null {
  try {
    const found = root.querySelectorAll(selector);
    return found.length === 1 ? (found[0] ?? null) : null;
  } catch {
    return null;
  }
}

/** The steps, in order, whose selector matches exactly one element under the root (5.12). */
export function keepMatchingSteps<T extends { selector: string }>(steps: readonly T[], root: ParentNode): T[] {
  return steps.filter((step) => onlyMatch(root, step.selector) !== null);
}
