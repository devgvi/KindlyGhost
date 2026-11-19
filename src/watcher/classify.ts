// Field kinds (design.md "Watcher", "Field kinds", Requirement 6 criterion 9). classifyField()
// marks a form field as a Sensitive_Field ('sensitive'), a Payment_Field ('payment'), or
// neither (null), from what the field's markup says about it: its type, its autocomplete
// attribute, its name and id, and its label texts. It never reads what the field holds, so a
// kind tells nothing about a value (6.1). Word lists match whole words in any letter case,
// through matchesWordList(). buildOutline() gives each field's kind to the Helper (task 6.2),
// and the Caregiver_Message names the kinds (task 17.1).
import { PAYMENT_PATTERNS, SENSITIVE_AUTOCOMPLETE, SENSITIVE_PATTERNS } from '../shared/constants.ts';
import type { FieldKind } from '../shared/types.ts';
import { matchesWordList } from '../shared/words.ts';
import { isEditableField } from './events.ts';
import type { FieldElement } from './fields.ts';

/** Elements whose text is not label text: scripts and styles, and what fields hold, as in a textarea or a select. */
const NOT_LABEL_TEXT = 'script, style, template, noscript, textarea, select, datalist';

/**
 * The kind that each field has had since classifyField() first marked it. The content script
 * lasts as long as the document, so a field keeps its kind for at least the Page's life.
 */
const knownKinds = new WeakMap<FieldElement, NonNullable<FieldKind>>();

/**
 * The text inside the element, with a space between the texts of its parts. It leaves out the
 * text in scripts and styles, and what fields and editable elements hold, such as the text in a
 * textarea or the options of a select, so no value counts toward a kind. Hidden text counts,
 * because many Pages hide a field's label from sight and keep it for screen readers.
 */
function textOf(element: Element): string {
  const parts: string[] = [];
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || parent.closest(NOT_LABEL_TEXT) !== null || isEditableField(parent)) continue;
    parts.push(node.nodeValue ?? '');
  }
  return parts.join(' ');
}

/** The elements that the field's aria-labelledby names by id, in the field's document or shadow root. */
function labelledBy(field: FieldElement): Element[] {
  const root = field.getRootNode();
  if (!(root instanceof Document || root instanceof DocumentFragment)) return [];
  return (field.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .filter((id) => id !== '')
    .map((id) => root.getElementById(id))
    .filter((element): element is HTMLElement => element !== null);
}

/**
 * The field's label texts, one from each label source that design.md "Page_Key and
 * Page_Outline" lists before the name: its label elements, the elements that aria-labelledby
 * names, aria-label, placeholder, and title. Each source counts on its own, so a field labelled
 * "Number" with the placeholder "Card number" is a card field.
 */
function labelTexts(field: FieldElement): string[] {
  return [
    ...Array.from(field.labels ?? [], (label) => textOf(label)),
    ...labelledBy(field).map((element) => textOf(element)),
    field.getAttribute('aria-label') ?? '',
    field.getAttribute('placeholder') ?? '',
    field.getAttribute('title') ?? '',
  ];
}

/**
 * The texts that the word lists are matched against: the field's name, id, and label texts.
 * None of them is what the field holds. The Caregiver_Message names kinds from them too.
 */
export function fieldTexts(field: FieldElement): string[] {
  return [field.name, field.id, ...labelTexts(field)];
}

/** The field's autocomplete tokens, in lower case. */
export function autocompleteTokens(field: FieldElement): string[] {
  return (field.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);
}

/** Whether the field's type is password, or its autocomplete attribute has a token in SENSITIVE_AUTOCOMPLETE. */
function hasSensitiveType(field: FieldElement): boolean {
  if (field.type === 'password') return true;
  return autocompleteTokens(field).some((token) => SENSITIVE_AUTOCOMPLETE.includes(token));
}

/** The kind that the field's markup gives it now, with a Sensitive_Field match winning over a Payment_Field one. */
function currentKind(field: FieldElement): FieldKind {
  if (hasSensitiveType(field)) return 'sensitive';
  const texts = fieldTexts(field);
  if (texts.some((text) => matchesWordList(text, SENSITIVE_PATTERNS))) return 'sensitive';
  if (texts.some((text) => matchesWordList(text, PAYMENT_PATTERNS))) return 'payment';
  return null;
}

/**
 * The field's kind (Requirement 6 criterion 9). A field is a Sensitive_Field when its type is
 * password, when its autocomplete attribute has a token in SENSITIVE_AUTOCOMPLETE, or when its
 * name, id, or any of its label texts matches SENSITIVE_PATTERNS. It is a Payment_Field when its
 * name, id, or any label text matches PAYMENT_PATTERNS. One match is enough, whatever the other
 * attributes say, and a field that matches both lists is a Sensitive_Field.
 *
 * A field never loses its kind on this Page: once marked, it stays marked when the Page changes
 * it, as a show-password button does when it changes the type to text. A Payment_Field becomes
 * a Sensitive_Field if it later matches as one. A field with no kind yet gets one as soon as its
 * markup matches.
 */
export function classifyField(field: FieldElement): FieldKind {
  const known = knownKinds.get(field);
  if (known === 'sensitive') return known;
  const now = currentKind(field);
  const kind = now === 'sensitive' ? now : (known ?? now);
  if (kind !== null) knownKinds.set(field, kind);
  return kind;
}
