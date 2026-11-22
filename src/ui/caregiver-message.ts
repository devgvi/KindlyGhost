// Ask someone I trust (design.md "Ask someone I trust" and Key Decision 5; 9.1 to 9.15). The
// Caregiver_Message is built from the redacted domain, the kinds of the editable fields, and a
// shown Scam_Warning. No label, title, URL path, or field value reaches it. The send choices are
// real mailto: and sms: links that the User clicks, and Copy puts the message on the clipboard.
// The Ghost never sends anything: the User presses Send in the User's own app.
import { CONCERN_SENTENCE, EMAIL_SUBJECT, SENSITIVE_AUTOCOMPLETE } from '../shared/constants.ts';
import type { ContactsMessage, ContactsReply } from '../shared/messages.ts';
import { readSettings } from '../shared/settings.ts';
import type { CaregiverMessage, BuiltWarningType } from '../shared/types.ts';
import { matchesWordList } from '../shared/words.ts';
import { autocompleteTokens, classifyField, fieldTexts } from '../watcher/classify.ts';
import type { FieldElement } from '../watcher/fields.ts';
import { buildOutline } from '../watcher/outline.ts';
import type { BubbleState } from './bubble.ts';
import { BUTTON_LABELS, PHONE_PASTE_NOTE } from './text.ts';

export type KindWord = 'a password' | 'card details' | 'an ID number' | 'bank details' | 'other details';

export interface MessageInput {
  domain: string;
  kinds: ReadonlySet<KindWord>;
  warning?: { type: BuiltWarningType; brand?: string };
  /** A likelihood sentence from an "Is this safe?" verdict, used when no Scam_Warning card is shown (task 27.4). */
  concern?: string;
}

/** The order in which the first sentence names the kinds. */
const KIND_ORDER: readonly KindWord[] = ['a password', 'card details', 'an ID number', 'bank details', 'other details'];

/** The SENSITIVE_PATTERNS and SENSITIVE_AUTOCOMPLETE entries that mean card details or an ID number. */
const CARD_PATTERNS: readonly string[] = ['card number', 'cc number', 'expiry', 'expiration', 'cvv', 'cvc', 'csc', 'security code'];
const ID_PATTERNS: readonly string[] = ['ssn', 'social security', 'national insurance', 'passport'];
const CARD_AUTOCOMPLETE = SENSITIVE_AUTOCOMPLETE.filter((token) => token.startsWith('cc-'));

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

/**
 * The word for a field's kind (9.9). It uses classifyField() and the same type, autocomplete,
 * and word-list groups, so it never reads what the field holds.
 */
export function kindWord(field: FieldElement): KindWord {
  const kind = classifyField(field);
  if (kind === 'payment') return 'bank details';
  if (kind === null) return 'other details';
  const texts = fieldTexts(field);
  if (field.type !== 'password' && autocompleteTokens(field).some((token) => CARD_AUTOCOMPLETE.includes(token))) return 'card details';
  if (field.type !== 'password' && texts.some((text) => matchesWordList(text, CARD_PATTERNS))) return 'card details';
  if (field.type !== 'password' && texts.some((text) => matchesWordList(text, ID_PATTERNS))) return 'an ID number';
  return 'a password';
}

/** "a", "a and b", or "a, b, and c". */
function listOf(words: readonly string[]): string {
  if (words.length <= 2) return words.join(' and ');
  return `${words.slice(0, -1).join(', ')}, and ${words.at(-1) ?? ''}`;
}

/** The Caregiver_Message: at most 3 sentences and 40 words, in the User's voice, ending with the question (9.11). */
export function caregiverMessage({ domain, kinds, warning, concern: safetyConcern }: MessageInput): string {
  const named = KIND_ORDER.filter((kind) => kinds.has(kind));
  const where = named.length === 0 ? `I'm on ${domain}.` : `I'm on ${domain} and it asks for ${listOf(named)}.`;
  const concern = warning !== undefined ? [CONCERN_SENTENCE[warning.type].replace('<brand>', warning.brand ?? '')] : safetyConcern === undefined ? [] : [safetyConcern];
  return [where, ...concern, 'Is it OK to go on?'].join(' ');
}

/** A mailto: link with the fixed subject and the message as the body, spaces as %20 (RFC 6068). */
export function mailtoUrl(email: string, body: string): string {
  const at = email.lastIndexOf('@');
  const address = `${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`;
  return `mailto:${address}?subject=${encodeURIComponent(EMAIL_SUBJECT)}&body=${encodeURIComponent(body)}`;
}

/** An sms: link to the phone number's digits and any leading "+", with the message as the body (RFC 5724). */
export function smsUrl(phone: string, body: string): string {
  const number = `${phone.trim().startsWith('+') ? '+' : ''}${phone.replace(/\D/g, '')}`;
  return `sms:${number}?body=${encodeURIComponent(body)}`;
}

/** The platform fields that the Windows check reads. The real navigator satisfies this type. */
export interface PlatformInfo {
  userAgent?: string;
  platform?: string;
  userAgentData?: { platform?: string };
}

/**
 * Whether the computer runs Windows (9.3). It reads userAgentData first, then navigator.platform,
 * then the user agent. Windows has no reliable app for sms: links, so the text-message link is left out.
 */
export function onWindows(nav: PlatformInfo = navigator): boolean {
  const fromData = nav.userAgentData?.platform;
  if (fromData) return fromData === 'Windows';
  if (nav.platform) return nav.platform.startsWith('Win');
  return /Windows/.test(nav.userAgent ?? '');
}

/**
 * The Message_Preview for a message and the saved contact details: one link per detail, and the
 * missing ones. On Windows the sms: link is left out, so a phone number is never linked (9.3, 9.4).
 */
export function previewOf(text: string, contacts: ContactsReply, windows: boolean = onWindows()): CaregiverMessage {
  const links: CaregiverMessage['links'] = [];
  const missing: CaregiverMessage['missing'] = [];
  if (contacts.email === '') missing.push('email address');
  else links.push({ via: 'email', href: mailtoUrl(contacts.email, text) });
  if (contacts.phone === '') missing.push('phone number');
  else if (!windows) links.push({ via: 'sms', href: smsUrl(contacts.phone, text) });
  return { text, links, missing };
}

/**
 * The message input for the Page now (9.8 to 9.10, 9.14): the domain from a fresh Page_Outline,
 * which is the redacted host name, and the kind of each editable field that it lists.
 */
export function messageInput(doc: Document, warning?: MessageInput['warning'], concern?: string): MessageInput {
  const outline = buildOutline(doc);
  const kinds = new Set<KindWord>();
  for (const field of outline.forms.flatMap((form) => form.fields)) {
    const element = doc.querySelector(field.selector);
    const isField = element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;
    if (isField) kinds.add(kindWord(element));
    else kinds.add(field.kind === 'payment' ? 'bank details' : field.kind === 'sensitive' ? 'a password' : 'other details');
  }
  return { domain: outline.domain, kinds, ...(warning === undefined ? {} : { warning }), ...(concern === undefined ? {} : { concern }) };
}

/**
 * Copies the text (9.5, 9.15). navigator.clipboard needs a secure Page, so on an http: Page, or
 * when it rejects, a hidden textarea in the Ghost_UI's own root is copied with execCommand.
 * Resolves to whether either way worked.
 */
export async function copyText(text: string, root: ShadowRoot | Document): Promise<boolean> {
  const doc = root instanceof Document ? root : root.ownerDocument;
  const view = doc.defaultView;
  if (view?.isSecureContext && view.navigator.clipboard !== undefined) {
    try {
      await view.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Falls through to execCommand.
    }
  }
  const area = doc.createElementNS(HTML_NAMESPACE, 'textarea') as HTMLTextAreaElement;
  area.value = text;                             // the Ghost_UI's own textarea, never a Page field
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  const parent = root instanceof Document ? root.body : root;
  const focused = root.activeElement;
  parent.append(area);
  try {
    area.select();
    // execCommand is deprecated, but it is the only copy that works without a secure Page.
    return doc.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    // Focus stays on the Copy button, which select() may have moved.
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  }
}

/** The contacts reply checked with the Caregiver_Panel's own rules; anything else counts as none saved. */
export function readContacts(reply: unknown): ContactsReply {
  return readSettings({ caregiver: reply }).caregiver;
}

/**
 * What the Ask_Someone_Button does (9.1, 9.2): builds the message for the Page now, asks the
 * service worker for the saved contact details, and shows the Message_Preview. A lost reply
 * counts as no contact details saved, so Copy still works. On Windows with only a phone number
 * saved, the preview adds a note to paste the message into a text on the phone (9.3, 9.4).
 */
export async function askSomeone(
  doc: Document,
  send: (message: ContactsMessage) => Promise<unknown>,
  show: (state: BubbleState) => void,
  warning?: MessageInput['warning'],
  concern?: string,
): Promise<void> {
  const text = caregiverMessage(messageInput(doc, warning, concern));
  const contacts = readContacts(await send({ type: 'contacts' }).catch(() => undefined));
  const windows = onWindows();
  const { links, missing } = previewOf(text, contacts, windows);
  const phoneOnly = windows && contacts.phone !== '' && contacts.email === '';
  show({
    kind: 'message-preview',
    message: text,
    links,
    missing,
    name: contacts.name,
    ...(phoneOnly ? { note: PHONE_PASTE_NOTE } : {}),
  });
}

/** The Ask_Someone_Button for a Scam_Warning card's actions row. */
export function askButton(doc: Document, onClick: () => void): HTMLButtonElement {
  const node = doc.createElementNS(HTML_NAMESPACE, 'button') as HTMLButtonElement;
  node.type = 'button';
  node.textContent = BUTTON_LABELS.askSomeone;
  node.addEventListener('click', onClick);
  return node;
}
