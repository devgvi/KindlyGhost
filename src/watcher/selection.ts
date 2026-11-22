// Reads the words that the User selected on the Page, for "Ask the Ghost about this" (task 27.5;
// 6.1, 6.2). A selection inside a box that the User types in is never read: an input, a textarea,
// a list, or an editable part may hold a password, a card number, or a private message.
import { cleanSelection } from '../shared/redact.ts';

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Whether focus is in a box that the User types in, or the selection starts or ends inside one. */
export function selectionInField(doc: Document): boolean {
  const active = doc.activeElement;
  if (active !== null && active.matches(FIELD_SELECTOR)) return true;
  const selection = doc.getSelection();
  return [selection?.anchorNode, selection?.focusNode].some((node) => {
    const element = node instanceof Element ? node : node?.parentElement;
    return element?.closest(FIELD_SELECTOR) != null;
  });
}

/** The selected words, cut by cleanSelection(), or '' when nothing is selected or the selection is in a field. */
export function readSelection(doc: Document): string {
  if (selectionInField(doc)) return '';
  return cleanSelection(doc.getSelection()?.toString() ?? '');
}
