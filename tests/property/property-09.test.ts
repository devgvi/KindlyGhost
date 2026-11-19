// @vitest-environment jsdom
// Property 9: Caregiver summaries are redacted (design.md "Correctness Properties").
// **Validates: Requirements 9.8, 9.9, 9.10, 9.14**
//
// Each run builds a Page with a form whose Sensitive_Fields (password, PIN, one-time code, card
// number, expiry date, security code, and ID number) and ordinary fields hold unique marker
// values, picks Caregiver contact details that validateSetting() accepts, and maybe a shown
// Scam_Warning. The real askSomeone() shows the Message_Preview in the real Speech_Bubble, and
// the real Copy button copies through a clipboard mock. No marker may appear in the preview, in
// the decoded address or body of a mailto: or sms: link, or in the copied text, and each decoded
// body and the copied text equal the preview's message exactly.
import fc from 'fast-check';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { validateSetting } from '../../src/shared/settings.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { askSomeone } from '../../src/ui/caregiver-message.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { BUTTON_LABELS } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

const RUNS = { numRuns: 20 };

/** Markup for each field kind. Sensitive ones first, then ordinary ones. */
const FIELDS = {
  password: { label: 'Password', attrs: { type: 'password', name: 'pw' } },
  pin: { label: 'PIN', attrs: { type: 'text', name: 'pin', inputmode: 'numeric' } },
  otp: { label: 'One time code', attrs: { type: 'text', autocomplete: 'one-time-code', name: 'code' } },
  card: { label: 'Card number', attrs: { type: 'text', autocomplete: 'cc-number', name: 'cardnumber' } },
  expiry: { label: 'Expiry date', attrs: { type: 'text', autocomplete: 'cc-exp', name: 'exp' } },
  csc: { label: 'Security code', attrs: { type: 'text', autocomplete: 'cc-csc', name: 'csc' } },
  id: { label: 'Passport number', attrs: { type: 'text', name: 'passport' } },
  name: { label: 'Full name', attrs: { type: 'text', name: 'fullname' } },
  city: { label: 'Town', attrs: { type: 'text', name: 'town' } },
  notes: { label: 'Notes', attrs: { type: 'text', name: 'notes' } },
} as const;
type FieldName = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as FieldName[];

// Markers use "zq", which no contact detail or fixed text below has, so a hit is a leak.
const markerArb = fc.stringMatching(/^[a-z0-9]{6,12}$/).map((tail) => `zq${tail}`);
const fieldsArb = fc.uniqueArray(fc.constantFrom(...NAMES), { minLength: 1, maxLength: NAMES.length }).chain((names) =>
  fc.tuple(fc.constant(names), fc.uniqueArray(markerArb, { minLength: names.length, maxLength: names.length })),
);
const letters = fc.stringMatching(/^[a-p]{2,8}$/);
const emailArb = fc.oneof(fc.constant(''), fc.tuple(letters, letters).map(([local, host]) => `${local}@${host}.org`));
const phoneArb = fc.oneof(fc.constant(''), fc.stringMatching(/^\+?[1-9][0-9]{6,12}$/));
const contactsArb = fc
  .record({ name: fc.oneof(fc.constant(''), letters), email: emailArb, phone: phoneArb })
  .filter(({ name, email, phone }) => validateSetting('name', name).ok && validateSetting('email', email).ok && validateSetting('phone', phone).ok);
const warningArb = fc.option(
  fc.oneof(
    fc.constant({ type: 'tech-support' as const }),
    fc.constantFrom('PayPal', 'Amazon', 'USPS').map((brand) => ({ type: 'lookalike-site' as const, brand })),
  ),
  { nil: undefined },
);

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});
afterAll(() => {
  removeCheckVisibility();
  Reflect.deleteProperty(window, 'isSecureContext');
  vi.unstubAllGlobals();
});

/** Builds the form, with each marker as the field's value attribute and value. */
function buildPage(names: readonly FieldName[], markers: readonly string[]): void {
  document.body.replaceChildren();
  const form = document.createElement('form');
  names.forEach((name, index) => {
    const { label, attrs } = FIELDS[name];
    const node = document.createElement('label');
    node.textContent = label;
    const input = document.createElement('input');
    for (const [key, value] of Object.entries(attrs)) input.setAttribute(key, value);
    input.setAttribute('value', markers[index] ?? '');
    input.value = markers[index] ?? '';
    node.append(input);
    form.append(node);
  });
  document.body.append(form);
}

/** The decoded address and query values of a mailto: or sms: link. */
function decodeLink(href: string): { address: string; params: Record<string, string> } {
  const [scheme, query = ''] = href.split('?');
  const address = decodeURIComponent((scheme ?? '').replace(/^(mailto|sms):/, ''));
  const params = Object.fromEntries(
    query.split('&').map((pair) => {
      const [key = '', value = ''] = pair.split('=');
      return [key, decodeURIComponent(value)];
    }),
  );
  return { address, params };
}

it('Property 9: Caregiver summaries are redacted', async () => {
  await fc.assert(
    fc.asyncProperty(fieldsArb, contactsArb, warningArb, async ([names, markers], contacts, warning) => {
      buildPage(names, markers);
      let copied: string | null = null;
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: (text: string) => ((copied = text), Promise.resolve()) } });
      const tree = buildOverlay(100);
      document.body.append(tree.host);
      const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
      const help = helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' });
      const bubble = startBubble({ overlay: { regions: tree.regions, setGhost: () => undefined, root: tree.root }, link, help, pageKey: () => 'k' });
      try {
        await askSomeone(document, () => Promise.resolve(contacts), (state) => bubble.show(state), warning);
        const content = tree.regions.content;
        const message = content.querySelector('p')?.textContent ?? '';
        expect(message.endsWith('Is it OK to go on?')).toBe(true);

        [...content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.copy)?.click();
        await vi.waitFor(() => expect(copied).not.toBeNull());

        const links = [...content.querySelectorAll('a')].map((node) => decodeLink(node.getAttribute('href') ?? ''));
        expect(links).toHaveLength((contacts.email === '' ? 0 : 1) + (contacts.phone === '' ? 0 : 1));
        const texts = [content.textContent ?? '', tree.regions.status.textContent ?? '', copied ?? '', ...links.flatMap((l) => [l.address, ...Object.values(l.params)])];
        for (const marker of markers) for (const text of texts) expect(text).not.toContain(marker);

        expect(copied).toBe(message);
        for (const decoded of links) expect(decoded.params.body).toBe(message);
      } finally {
        bubble.stop();
        tree.host.remove();
      }
    }),
    RUNS,
  );
});
