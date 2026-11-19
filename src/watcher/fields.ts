// Field state (design.md "Watcher", "Field values"). isFilled() is the only code that reads what
// a field holds: its value, checked, selectedIndex, or files. It returns only whether the field
// is filled, so no value can reach storage, logs, messages, or the network (Requirement 6
// criteria 1 to 3). The ESLint rule that stops the rest of src/watcher/ from reading these
// properties exempts this one file, so keep everything else out of it.

/** A form field that the User fills in. */
export type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * Whether the field is filled, and nothing more about what it holds. A field that takes text is
 * filled when it holds any text, a checkbox when it is ticked, and a file field when it holds a
 * file. A radio button is filled when any radio button in its group is checked. A select is
 * filled when its chosen option has a value, so a first option such as "Choose one" with an
 * empty value counts as empty, and a select that takes several options is filled when any is.
 */
export function isFilled(field: FieldElement): boolean {
  if (field instanceof HTMLSelectElement) return field.multiple ? field.selectedIndex !== -1 : field.value !== '';
  if (field instanceof HTMLTextAreaElement) return field.value !== '';
  switch (field.type) {
    case 'checkbox':
      return field.checked;
    case 'radio':
      return field.checked || radioGroup(field).some((radio) => radio.checked);
    case 'file':
      return (field.files?.length ?? 0) > 0;
    default:
      return field.value !== '';
  }
}

/**
 * The radio buttons in the radio button's group, as HTML defines it: the same form owner, or no
 * form owner and the same tree, and the same name. A radio button with no name has no group.
 */
function radioGroup(radio: HTMLInputElement): HTMLInputElement[] {
  if (radio.name === '') return [];
  const candidates = radio.form?.elements ?? (radio.getRootNode() as ParentNode).querySelectorAll('input');
  return Array.from(candidates).filter(
    (element): element is HTMLInputElement =>
      element instanceof HTMLInputElement &&
      element.type === 'radio' &&
      element.name === radio.name &&
      element.form === radio.form,
  );
}
