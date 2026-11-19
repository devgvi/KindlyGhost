// Checks which Guidance_Steps get the autofill hint (task 19.2; criteria 5.4, 6.6).
// The hint goes to name, address, phone, and email fields, but never to Sensitive_Fields or
// Payment_Fields, which keep their Safety_Note.
import { expect, it } from 'vitest';
import { stepsFor } from '../../src/helper/router.ts';
import { AUTOFILL_HINT } from '../../src/helper/text.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const fields = [
  outlineField('#postcode', 'Code', { autocomplete: 'shipping postal-code' }),
  outlineField('#contact', 'Contact', { type: 'email' }),
  outlineField('#phone', 'Phone'),
  outlineField('#username', 'Username'),
  outlineField('#card-email', 'Email', { autocomplete: 'email', kind: 'sensitive' }),
  outlineField('#card-phone', 'Phone', { kind: 'payment' }),
  outlineField('#pass', 'Email', { type: 'password', autocomplete: 'email' }),
];
const outline = pageOutline({ forms: [{ selector: '#form', fields, buttons: [] }] });
const answer = { steps: fields.map((field) => ({ selector: field.selector, instruction: `Type it in the "${field.label}" box.` })) };

it('adds the autofill hint to name, address, phone, and email fields by autocomplete, type, or label (5.4)', () => {
  const hints = Object.fromEntries(stepsFor(answer, outline).map((step) => [step.selector, step.hint]));
  expect(hints['#postcode']).toBe(AUTOFILL_HINT);
  expect(hints['#contact']).toBe(AUTOFILL_HINT);
  expect(hints['#phone']).toBe(AUTOFILL_HINT);
});

it('adds no hint when the label only contains a matching word inside another word', () => {
  const step = stepsFor(answer, outline).find((item) => item.selector === '#username');
  expect(step?.hint).toBeUndefined();
});

it('adds no hint to a Sensitive_Field or a Payment_Field, and keeps its Safety_Note (6.6)', () => {
  const bySelector = Object.fromEntries(stepsFor(answer, outline).map((step) => [step.selector, step]));
  expect(bySelector['#card-email']?.hint).toBeUndefined();
  expect(bySelector['#card-email']?.safetyNote).toBeDefined();
  expect(bySelector['#card-phone']?.hint).toBeUndefined();
  expect(bySelector['#card-phone']?.safetyNote).toBeDefined();
});

it('adds no hint to a password field, even one with an email autocomplete value', () => {
  const step = stepsFor(answer, outline).find((item) => item.selector === '#pass');
  expect(step?.hint).toBeUndefined();
});

it('adds the hint only to steps whose selector is an outline field, not to buttons or unknown selectors', () => {
  const withButton = pageOutline({
    forms: [{ selector: '#form', fields: [outlineField('#email', 'Email')], buttons: [{ selector: '#send', label: 'Send' }] }],
  });
  const result = stepsFor(
    { steps: [{ selector: '#send', instruction: 'Press "Send".' }, { selector: '#gone', instruction: 'Type it.' }, { selector: '#email', instruction: 'Type it.' }] },
    withButton,
  );
  // The unknown selector is dropped by grounding; the button keeps its step but gets no hint.
  expect(result.map((step) => [step.selector, step.hint])).toEqual([
    ['#send', undefined],
    ['#email', AUTOFILL_HINT],
  ]);
});
