// @vitest-environment jsdom
// Checks "Ask someone I trust" (src/ui/caregiver-message.ts and the Message_Preview in
// src/ui/bubble.ts). Criteria: 9.1 to 9.7, 9.9, 9.11, 9.15.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { askSomeone, caregiverMessage, copyText, kindWord, mailtoUrl, messageInput, onWindows, previewOf, smsUrl } from '../../src/ui/caregiver-message.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { BUTTON_LABELS, COPIED_MESSAGE, PHONE_PASTE_NOTE, PRESS_SEND_NOTE, missingContactMessage } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

let removeCheckVisibility: () => void;
let regions: OverlayRegions;
let root: ShadowRoot;
let bubble: SpeechBubble;
let asked: number;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  document.body.innerHTML = '';
  const tree = buildOverlay(100);
  ({ regions, root } = tree);
  document.body.append(tree.host);
  asked = 0;
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const help = helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' });
  bubble = startBubble({ overlay: { regions, setGhost: () => undefined, root }, link, help, pageKey: () => 'k', onAskSomeone: () => (asked += 1) });
});

afterEach(() => {
  bubble.stop();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'isSecureContext');
});

function field(html: string): HTMLInputElement {
  document.body.insertAdjacentHTML('afterbegin', html);
  return document.body.firstElementChild as HTMLInputElement;
}

it('builds the message in the User voice, within the limits, ending with the question (9.9, 9.11)', () => {
  const all = new Set(['a password', 'card details', 'an ID number', 'bank details', 'other details'] as const);
  const text = caregiverMessage({ domain: 'paypa1-login.example.com', kinds: all, warning: { type: 'lookalike-site', brand: 'Bank of America' } });
  expect(text).toBe(
    "I'm on paypa1-login.example.com and it asks for a password, card details, an ID number, bank details, and other details. It might not be the real Bank of America. Is it OK to go on?",
  );
  const result = checkPlainLanguage(text, { domain: 'paypa1-login.example.com' });
  expect(result.ok).toBe(true);
  expect(result.sentences).toHaveLength(3);
  expect(result.wordCount).toBeLessThanOrEqual(40);
  expect(caregiverMessage({ domain: 'example.com', kinds: new Set() })).toBe("I'm on example.com. Is it OK to go on?");
  expect(caregiverMessage({ domain: 'example.com', kinds: new Set(['bank details', 'a password']) })).toBe(
    "I'm on example.com and it asks for a password and bank details. Is it OK to go on?",
  );
});

it('names field kinds from markup, never values (9.9, 9.14)', () => {
  expect(kindWord(field('<input type="password" name="x">'))).toBe('a password');
  expect(kindWord(field('<input autocomplete="cc-number" name="n">'))).toBe('card details');
  expect(kindWord(field('<input aria-label="Security code" name="s1">'))).toBe('card details');
  expect(kindWord(field('<input aria-label="Passport" name="p1">'))).toBe('an ID number');
  expect(kindWord(field('<input aria-label="IBAN" name="b1">'))).toBe('bank details');
  expect(kindWord(field('<input aria-label="City" name="c1" value="4111 1111 1111 1111">'))).toBe('other details');
  expect(messageInput(document).domain).toBe(location.hostname);
});

it('builds mailto: and sms: links with %20 spaces, the subject, and only digits and a leading + (9.3, 9.4)', () => {
  const body = "I'm on example.com. Is it OK to go on?";
  expect(mailtoUrl('ann.lee+help@example.org', body)).toBe(
    `mailto:ann.lee%2Bhelp@example.org?subject=Can%20you%20check%20a%20website%20for%20me%3F&body=I'm%20on%20example.com.%20Is%20it%20OK%20to%20go%20on%3F`,
  );
  expect(smsUrl('+44 (20) 7946-0000', body)).toBe(`sms:+442079460000?body=${encodeURIComponent(body)}`);
  expect(smsUrl('020 7946 0000', 'Hi')).toBe('sms:02079460000?body=Hi');
});

it('lists one link per saved contact detail, and the missing ones (9.2, 9.7)', () => {
  expect(previewOf('Hi', { name: 'Ann', email: 'ann@example.org', phone: '' })).toEqual({
    text: 'Hi',
    links: [{ via: 'email', href: mailtoUrl('ann@example.org', 'Hi') }],
    missing: ['phone number'],
  });
  expect(previewOf('Hi', { name: '', email: '', phone: '' }).missing).toEqual(['email address', 'phone number']);
  for (const missing of [['email address'], ['phone number'], ['email address', 'phone number']] as const) {
    expect(checkPlainLanguage(missingContactMessage(missing)).ok).toBe(true);
  }
});

it('shows the preview with Copy and named links, and notes Copy and Send without closing (9.2, 9.5, 9.13)', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const send = vi.fn(() => Promise.resolve({ name: 'Ann', email: 'ann@example.org', phone: '+1 555 0100' }));
  await askSomeone(document, send, (state) => bubble.show(state), { type: 'tech-support' });
  expect(send).toHaveBeenCalledWith({ type: 'contacts' });
  const message = regions.content.querySelector('p')?.textContent ?? '';
  expect(message).toBe(`I'm on ${location.hostname}. It looks like a fake computer warning. Is it OK to go on?`);
  const links = [...regions.content.querySelectorAll('a')];
  expect(links.map((link) => link.textContent)).toEqual(['Send by email to Ann', 'Send by text message to Ann']);
  expect(links[1]?.getAttribute('href')).toBe(smsUrl('+1 555 0100', message));

  const copy = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.copy);
  copy?.click();
  await vi.waitFor(() => expect(regions.content.textContent).toContain(COPIED_MESSAGE));
  expect(writeText).toHaveBeenCalledWith(message);

  links[0]?.addEventListener('click', (event) => event.preventDefault()); // jsdom cannot open mail apps
  links[0]?.click();
  expect(regions.content.textContent).toContain(PRESS_SEND_NOTE);
  expect(bubble.state?.kind).toBe('message-preview');
});

it('copies with execCommand on a hidden textarea when the clipboard API fails (9.15)', async () => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
  let copied = '';
  const execCommand = vi.fn(() => {
    copied = (root.querySelector('textarea') as HTMLTextAreaElement).value;
    return true;
  });
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  expect(await copyText('Is it OK to go on?', root)).toBe(true);
  expect(execCommand).toHaveBeenCalledWith('copy');
  expect(copied).toBe('Is it OK to go on?');
  expect(root.querySelector('textarea')).toBeNull();
  Reflect.deleteProperty(document, 'execCommand');
});

it('shows the Ask_Someone_Button in Summon bubbles, and not on the offer (9.1)', () => {
  bubble.showOffer();
  const labels = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
  expect(labels()).not.toContain(BUTTON_LABELS.askSomeone);
  bubble.show(null);
  bubble.summon('toolbar');
  expect(labels()).toContain(BUTTON_LABELS.askSomeone);
  [...regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.askSomeone)?.click();
  expect(asked).toBe(1);
});

it('leaves out the text-message link on Windows and keeps Copy and email (9.3, 9.4)', () => {
  const windows = { userAgentData: { platform: 'Windows' }, platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0)' };
  expect(onWindows(windows)).toBe(true);
  const both = previewOf('Hi', { name: '', email: 'ann@example.org', phone: '+1 555 0100' }, true);
  expect(both.links.map((link) => link.via)).toEqual(['email']);
  const phoneOnly = previewOf('Hi', { name: '', email: '', phone: '+1 555 0100' }, true);
  expect(phoneOnly.links).toEqual([]);
  expect(phoneOnly.missing).toEqual(['email address']);
  expect(checkPlainLanguage(PHONE_PASTE_NOTE).ok).toBe(true);
});

it('keeps the text-message link on a Mac (9.3)', () => {
  const mac = { userAgentData: { platform: 'macOS' }, platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh)' };
  expect(onWindows(mac)).toBe(false);
  expect(previewOf('Hi', { name: '', email: '', phone: '+1 555 0100' }, false).links.map((link) => link.via)).toEqual(['sms']);
});

it('falls back to navigator.platform, then the user agent, and treats unknown platforms as not Windows (9.3)', () => {
  expect(onWindows({ platform: 'Win32' })).toBe(true);
  expect(onWindows({ platform: 'MacIntel', userAgent: 'Windows NT' })).toBe(false);
  expect(onWindows({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)' })).toBe(true);
  expect(onWindows({ platform: '', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(false);
  expect(onWindows({})).toBe(false);
});
