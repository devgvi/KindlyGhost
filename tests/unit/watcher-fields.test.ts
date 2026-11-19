// @vitest-environment jsdom
// Checks isFilled() (design.md "Watcher", "Field values"): it tells only whether a field is
// filled, and for a radio button, whether any radio button in its group is checked.
// Criteria: 6.1, 6.2.
import { describe, expect, it } from 'vitest';
import { isFilled } from '../../src/watcher/fields.ts';

function input(id: string): HTMLInputElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`The page has no input #${id}.`);
  return element;
}

function select(id: string): HTMLSelectElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLSelectElement)) throw new Error(`The page has no select #${id}.`);
  return element;
}

describe('isFilled', () => {
  it.each([
    ['text', 'Sam'],
    ['text', ' '],
    ['email', 'sam@example.com'],
    ['password', 'x'],
    ['number', '3'],
    ['date', '2026-11-15'],
  ])('treats an input of type %s as empty, and as filled once it holds %j', (type, text) => {
    document.body.innerHTML = `<input id="box" type="${type}">`;
    expect(isFilled(input('box'))).toBe(false);
    input('box').value = text;
    expect(isFilled(input('box'))).toBe(true);
  });

  it('treats a textarea as filled when it holds text, including text that the Page set', () => {
    document.body.innerHTML = '<textarea id="empty"></textarea><textarea id="set">Dear Sam</textarea>';
    const empty = document.getElementById('empty') as HTMLTextAreaElement;
    expect(isFilled(empty)).toBe(false);
    expect(isFilled(document.getElementById('set') as HTMLTextAreaElement)).toBe(true);
    empty.value = 'Hello';
    expect(isFilled(empty)).toBe(true);
  });

  it('treats a checkbox as filled when it is ticked', () => {
    document.body.innerHTML = '<input id="agree" type="checkbox"><input id="ticked" type="checkbox" checked>';
    expect(isFilled(input('agree'))).toBe(false);
    expect(isFilled(input('ticked'))).toBe(true);
    input('agree').checked = true;
    expect(isFilled(input('agree'))).toBe(true);
  });

  it('treats a radio button as filled when any radio button in its group is checked', () => {
    document.body.innerHTML = `
      <form id="one">
        <input type="radio" id="small" name="size"><input type="radio" id="large" name="size">
        <input type="radio" id="red" name="colour">
        <input type="radio" id="alone">
      </form>
      <form id="two"><input type="radio" id="other-small" name="size"></form>
      <input type="radio" id="linked" name="size" form="one">
      <input type="radio" id="loose-small" name="size"><input type="radio" id="loose-large" name="size">`;
    const ids = ['small', 'large', 'linked', 'red', 'alone', 'other-small', 'loose-small', 'loose-large'];
    const filled = (): string[] => ids.filter((id) => isFilled(input(id)));
    expect(filled()).toEqual([]);
    input('large').checked = true;               // the group is the same name and form owner
    expect(filled()).toEqual(['small', 'large', 'linked']);
    input('loose-large').checked = true;         // radio buttons outside any form make their own group
    expect(filled()).toEqual(['small', 'large', 'linked', 'loose-small', 'loose-large']);
    input('alone').checked = true;               // a radio button with no name is alone
    expect(filled()).toEqual(['small', 'large', 'linked', 'alone', 'loose-small', 'loose-large']);
  });

  it('treats a select as filled when its chosen option has a value, or when any option of a multiple select is chosen', () => {
    document.body.innerHTML = `
      <select id="choose"><option value="">Choose one</option><option value="uk">UK</option></select>
      <select id="plain"><option>UK</option><option>US</option></select>
      <select id="none"></select>
      <select id="many" multiple><option>Tea</option><option>Coffee</option></select>`;
    expect(isFilled(select('choose'))).toBe(false);
    expect(isFilled(select('plain'))).toBe(true);  // an option with no value attribute takes its text as its value
    expect(isFilled(select('none'))).toBe(false);
    expect(isFilled(select('many'))).toBe(false);
    select('choose').selectedIndex = 1;
    const coffee = select('many').options.item(1);
    if (!coffee) throw new Error('The select has no second option.');
    coffee.selected = true;
    expect(isFilled(select('choose'))).toBe(true);
    expect(isFilled(select('many'))).toBe(true);
  });

  it('treats a file field as filled when it holds a file', () => {
    document.body.innerHTML = '<input id="photo" type="file">';
    expect(isFilled(input('photo'))).toBe(false);
    // jsdom has no way to choose a file, so the field reports one the way Chrome does after the User picks it.
    const photo = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input('photo'), 'files', { value: { length: 1, item: () => photo, 0: photo } });
    expect(isFilled(input('photo'))).toBe(true);
  });
});
