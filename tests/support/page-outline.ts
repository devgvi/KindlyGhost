// Small PageOutline builders for Helper tests that run in plain Node, without buildOutline().
import type { OutlineField, PageOutline } from '../../src/shared/types.ts';

/** An outline of example.org with nothing on it, apart from the given parts. */
export function pageOutline(parts: Partial<PageOutline> = {}): PageOutline {
  return {
    domain: 'example.org',
    title: '',
    headings: [],
    text: [],
    forms: [],
    dialogs: [],
    buttons: [],
    links: [],
    formErrors: [],
    ...parts,
  };
}

/** An empty text field that is not required and has no error, apart from the given parts. */
export function outlineField(selector: string, label: string, parts: Partial<OutlineField> = {}): OutlineField {
  return { selector, label, type: 'text', required: false, filled: false, kind: null, hasError: false, ...parts };
}
