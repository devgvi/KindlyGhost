// Matching a box to one of the User's own details (task 27.6; 5.15, 5.16, 6.1). The match is pure:
// it reads only what the box's markup says about it (its autocomplete tokens, its type, and its
// name, id, and label texts), never what it holds. A Sensitive_Field or a Payment_Field never
// matches, so the Ghost never offers a detail for a card, a password, an ID or national insurance
// number, a one-time code, or a PIN. The caller says whether the box is one of those.
import type { DetailKind, FieldKind } from './types.ts';
import { matchesWordList } from './words.ts';

/** What the markup of a box says about it. */
export interface DetailInput {
  /** The autocomplete attribute, as written. */
  autocomplete: string;
  /** The input's type, or "textarea" or "select". */
  type: string;
  /** The box's name, id, and label texts. */
  texts: readonly string[];
  /** The kind that classifyField() gave the box. Anything but null means no match. */
  kind: FieldKind;
}

const AUTOCOMPLETE_KINDS: Readonly<Record<string, DetailKind>> = {
  name: 'fullName',
  'given-name': 'fullName',
  'family-name': 'fullName',
  'street-address': 'street',
  'address-line1': 'street',
  'address-line2': 'street',
  'address-level2': 'city',
  'postal-code': 'postcode',
  tel: 'phone',
  email: 'email',
};

/** The types of box that take typed words. A box with another type, such as a checkbox or a menu, never matches. */
const TEXT_TYPES: readonly string[] = ['', 'text', 'search', 'email', 'tel', 'textarea'];

/** The label words of each detail, tried in this order, so "Email address" is an email and not a street. */
const LABEL_WORDS: readonly (readonly [DetailKind, readonly string[]])[] = [
  ['email', ['email', 'e mail']],
  ['phone', ['phone', 'mobile', 'telephone']],
  ['postcode', ['postcode', 'post code', 'postal', 'zip']],
  ['city', ['city', 'town']],
  ['street', ['street', 'address']],
  ['fullName', ['name']],
];

/** Words that turn a label into something else: "User name" is not the User's name, and "Web address" is not a street. */
const NOT_DETAIL_WORDS: Readonly<Record<string, readonly string[]>> = {
  street: ['web', 'website', 'ip', 'url', 'site', 'email', 'mail'],
  fullName: ['user', 'username', 'company', 'business', 'organisation', 'organization', 'site', 'domain', 'file', 'project', 'display', 'nickname', 'pet'],
};

/**
 * Words that mark a box as one for a card, a secret, or an ID number, such as "Name on card". classifyField() marks
 * most of these as Sensitive_Field or Payment_Field. These words are a second guard, so a box that is not marked
 * but says one of them still matches nothing.
 */
const NEVER_WORDS: readonly string[] = ['card', 'cardholder', 'cc', 'cvv', 'cvc', 'password', 'passcode', 'pin', 'otp', 'id', 'ssn', 'passport', 'national insurance', 'iban', 'account number'];

/** The autocomplete tokens that say nothing about the box. */
const NO_INFORMATION: readonly string[] = ['', 'on', 'off'];

/**
 * The kind of detail that a box asks for, or null for none. The autocomplete token decides first,
 * then the type, then the label words. A box that names another autocomplete token, such as
 * "username", matches nothing.
 */
export function detailKindFor({ autocomplete, type, texts, kind }: DetailInput): DetailKind | null {
  if (kind !== null || type === 'password' || !TEXT_TYPES.includes(type)) return null;
  if (texts.some((text) => matchesWordList(text, NEVER_WORDS))) return null;
  const tokens = autocomplete.toLowerCase().split(/\s+/).filter((token) => token !== '');
  const token = tokens.at(-1) ?? '';
  if (!NO_INFORMATION.includes(token)) return Object.hasOwn(AUTOCOMPLETE_KINDS, token) ? (AUTOCOMPLETE_KINDS[token] ?? null) : null;
  if (type === 'email') return 'email';
  if (type === 'tel') return 'phone';
  for (const [detail, words] of LABEL_WORDS) {
    const blocked = NOT_DETAIL_WORDS[detail] ?? [];
    if (texts.some((text) => matchesWordList(text, words) && !(blocked.length > 0 && matchesWordList(text, blocked)))) return detail;
  }
  return null;
}
