// Which of the User's own details a step's box asks for (task 27.6; 5.15, 5.16, 6.1). The match
// reads only the box's markup, through classifyField() and detailKindFor(). A Sensitive_Field or
// Payment_Field never matches, and a box that is already filled, or that the User cannot type
// in, shows nothing. isFilled() tells whether it is filled and nothing more about what it holds.
import { detailKindFor } from '../shared/details.ts';
import type { DetailKind } from '../shared/types.ts';
import { classifyField, fieldTexts } from './classify.ts';
import { isFilled, type FieldElement } from './fields.ts';

/** The detail kind that the element asks for, or null for none. */
export function detailKindOf(element: Element): DetailKind | null {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return null;
  const field: FieldElement = element;
  if (field.disabled || field.readOnly || isFilled(field)) return null;
  return detailKindFor({
    autocomplete: field.getAttribute('autocomplete') ?? '',
    type: field instanceof HTMLTextAreaElement ? 'textarea' : field.type,
    texts: fieldTexts(field),
    kind: classifyField(field),
  });
}
