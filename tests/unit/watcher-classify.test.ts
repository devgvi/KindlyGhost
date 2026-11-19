// @vitest-environment jsdom
// Checks classifyField() (design.md "Watcher", "Field kinds"): a field is a Sensitive_Field when
// its type, an autocomplete token, its name, its id, or one of its label texts says so, and a
// Payment_Field when its name, id, or a label text matches PAYMENT_PATTERNS, even when nothing
// else about the field matches. A Sensitive_Field match wins, no value counts, and a field keeps
// its kind for the Page's life, as when a show-password button changes its type to text.
// Criteria: 6.1, 6.9.
import { describe, expect, it } from 'vitest';
import { classifyField } from '../../src/watcher/classify.ts';
import type { FieldElement } from '../../src/watcher/fields.ts';

function isField(element: Element | null | undefined): element is FieldElement {
  return (
    element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement
  );
}

/** The one form field on the page. */
function onlyField(): FieldElement {
  const fields = Array.from(document.body.querySelectorAll('input, select, textarea'));
  const [field] = fields;
  if (fields.length !== 1 || !isField(field)) throw new Error('The page must hold exactly one form field.');
  return field;
}

function inputById(id: string): HTMLInputElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`The page has no input #${id}.`);
  return element;
}

describe('classifyField', () => {
  it.each([
    ['its type', '<input type="password">'],
    ['an autocomplete token, among others and in capitals', '<input autocomplete="section-pay billing CC-Number">'],
    ['an autocomplete token on a select', '<select autocomplete="cc-exp-month"><option>01</option></select>'],
    ['its name, in camelCase', '<input name="oneTimeCode">'],
    ['its id', '<input id="security-code">'],
    ['a label element', '<label for="box">Your PIN</label><input id="box">'],
    ['a label around it', '<label>Passport number <input></label>'],
    ['a label that the Page hides from sight', '<label for="box" hidden>Memorable word</label><input id="box">'],
    ['an element that aria-labelledby names', '<p id="words">National Insurance number</p><input aria-labelledby="words">'],
    ['aria-label', '<input aria-label="Social security number">'],
    ['its placeholder, when its label matches nothing', '<label for="box">Number</label><input id="box" placeholder="Card number">'],
    ['its title', '<textarea title="Verification code"></textarea>'],
  ])('marks a Sensitive_Field found only by %s', (_source, html) => {
    document.body.innerHTML = html;
    expect(classifyField(onlyField())).toBe('sensitive');
  });

  it.each([
    ['its name, in camelCase', '<input name="sortCode">'],
    ['its id', '<input id="iban">'],
    ['a label element', '<label for="box">Account number</label><input id="box">'],
    ['aria-label', '<input aria-label="Routing number">'],
    ['its placeholder', '<input placeholder="Account no.">'],
  ])('marks a Payment_Field found only by %s', (_source, html) => {
    document.body.innerHTML = html;
    expect(classifyField(onlyField())).toBe('payment');
  });

  it.each([
    ['an email field', '<label for="box">Email address</label><input id="box" type="email" name="email" autocomplete="email">'],
    ['a field whose words only hold a pattern word inside them', '<input name="shippingAddress" placeholder="Spinner colour">'],
    ['a select whose options name an ID', '<label>Type of ID <select><option>Passport</option></select></label>'],
    ['a textarea whose text names a card', '<label>Message <textarea>My card number and PIN</textarea></label>'],
  ])('marks %s as neither kind', (_case, html) => {
    document.body.innerHTML = html;
    expect(classifyField(onlyField())).toBeNull();
  });

  it('reads no value, so a field that holds pattern words stays unmarked', () => {
    document.body.innerHTML = '<input name="note" value="my password">';
    const note = onlyField();
    note.value = 'card number, PIN, and IBAN';
    expect(classifyField(note)).toBeNull();
  });

  it('marks a field that matches both lists as a Sensitive_Field', () => {
    document.body.innerHTML = '<label for="box">Account number</label><input id="box" type="password">';
    expect(classifyField(onlyField())).toBe('sensitive');
  });

  it('keeps a password field marked after a show-password button changes its type to text', () => {
    document.body.innerHTML = `
      <label for="secret">Your secret</label><input id="secret" type="password">
      <button type="button" id="show">Show</button>
      <label for="other">Your secret</label><input id="other" type="text">`;
    const secret = inputById('secret');
    // The Page's own show-password script, which the User's press runs.
    document.getElementById('show')?.addEventListener('click', () => {
      secret.type = 'text';
    });
    expect(classifyField(secret)).toBe('sensitive');
    document.getElementById('show')?.click();
    expect(secret.type).toBe('text');
    expect(classifyField(secret)).toBe('sensitive');
    expect(classifyField(inputById('other'))).toBeNull();   // the same field, never a password field, has no kind
  });

  it('marks a field once the Page gives it a kind, keeps it, and lets a Payment_Field become a Sensitive_Field', () => {
    document.body.innerHTML = '<input id="box">';
    const box = inputById('box');
    expect(classifyField(box)).toBeNull();
    box.name = 'iban';
    expect(classifyField(box)).toBe('payment');
    box.name = 'reference';
    expect(classifyField(box)).toBe('payment');
    box.setAttribute('autocomplete', 'one-time-code');
    expect(classifyField(box)).toBe('sensitive');
    box.removeAttribute('autocomplete');
    box.name = 'iban';
    expect(classifyField(box)).toBe('sensitive');
  });
});
