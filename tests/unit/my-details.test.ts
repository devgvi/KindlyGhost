// @vitest-environment jsdom
// Checks the "My details" copy card (task 27.6): the settings and their rules, which boxes match which
// detail, the Copy button and its status, and the "Remove all my details" button. Criteria: 6.1, 5.15, 5.16, 13.1.
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { fillMissingSettings } from '../../src/background/install.ts';
import { startPanel } from '../../src/panel/panel.ts';
import { DETAILS_HINT, FIELD_LABELS, FIELD_MESSAGES, REMOVE_DETAILS_LABEL, REMOVE_DETAILS_YES, SECTION_TITLES } from '../../src/panel/text.ts';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { detailKindFor, type DetailInput } from '../../src/shared/details.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { DEFAULT_SETTINGS, MY_DETAIL_MAX, readSettings, toTabSettings, validateSetting } from '../../src/shared/settings.ts';
import type { DetailKind, GuidanceStep } from '../../src/shared/types.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { startShowMe } from '../../src/ui/show-me.ts';
import { DETAIL_COPIED_MESSAGE, DETAIL_COPY_FAILED_MESSAGE, DETAIL_NAMES, copyDetailLabel, detailLabel } from '../../src/ui/text.ts';
import { detailKindOf } from '../../src/watcher/detail-field.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { installChromeFake, type ChromeFake } from '../support/chrome-fake.ts';

const DETAILS = { fullName: 'Sam Lee', street: '1 High Street', city: 'Leeds', postcode: 'SW1A 1AA', phone: '020 7946 0958', email: 'sam@example.com' };

it('stores the details as trimmed strings of at most 100 characters, filled on update, and never in TabSettings', () => {
  expect(DEFAULT_SETTINGS.myDetails).toEqual({ fullName: '', street: '', city: '', postcode: '', phone: '', email: '' });
  expect(readSettings({ myDetails: { ...DETAILS, city: 'x'.repeat(101), phone: 'call me' } }).myDetails).toEqual({ ...DETAILS, city: '', phone: '' });
  expect(validateSetting('myPostcode', '  SW1A 1AA  ')).toEqual({ ok: true, value: 'SW1A 1AA' });
  expect(validateSetting('myStreet', 'x'.repeat(MY_DETAIL_MAX))).toMatchObject({ ok: true });
  expect(validateSetting('myStreet', 'x'.repeat(MY_DETAIL_MAX + 1))).toEqual({ ok: false, message: FIELD_MESSAGES.myStreet });
  expect(FIELD_MESSAGES.myStreet).toMatch(/street address.*100/);
  // Phone and email follow the contact rules.
  expect(validateSetting('myPhone', '12')).toMatchObject({ ok: false });
  expect(validateSetting('myPhone', '')).toMatchObject({ ok: true });
  expect(validateSetting('myEmail', 'no-at-sign')).toMatchObject({ ok: false });
  // An update fills the missing group, and the missing keys of a partial one.
  const old: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  delete old.myDetails;
  expect(fillMissingSettings(old)?.myDetails).toEqual(DEFAULT_SETTINGS.myDetails);
  expect((fillMissingSettings({ ...old, myDetails: { postcode: 'SW1A 1AA' } })?.myDetails as object)).toEqual({ ...DEFAULT_SETTINGS.myDetails, postcode: 'SW1A 1AA' });
  const tab = toTabSettings({ ...DEFAULT_SETTINGS, myDetails: DETAILS }, 'Alt+Shift+H');
  expect(JSON.stringify(tab)).not.toContain('SW1A');
  expect('myDetails' in tab).toBe(false);
});

const input = (over: Partial<DetailInput>): DetailInput => ({ autocomplete: '', type: 'text', texts: [], kind: null, ...over });

it.each<[string, Partial<DetailInput>, DetailKind | null]>([
  ['autocomplete name', { autocomplete: 'name' }, 'fullName'],
  ['autocomplete given-name', { autocomplete: 'given-name' }, 'fullName'],
  ['autocomplete family-name', { autocomplete: 'section-a shipping family-name' }, 'fullName'],
  ['autocomplete street-address', { autocomplete: 'street-address' }, 'street'],
  ['autocomplete address-line1', { autocomplete: 'address-line1' }, 'street'],
  ['autocomplete address-line2', { autocomplete: 'address-line2' }, 'street'],
  ['autocomplete address-level2', { autocomplete: 'address-level2' }, 'city'],
  ['autocomplete postal-code', { autocomplete: 'postal-code' }, 'postcode'],
  ['autocomplete tel', { autocomplete: 'tel' }, 'phone'],
  ['autocomplete email', { autocomplete: 'email' }, 'email'],
  ['type email', { type: 'email', texts: ['Contact'] }, 'email'],
  ['type tel', { type: 'tel', texts: ['Contact'] }, 'phone'],
  ['label Name', { texts: ['Name'] }, 'fullName'],
  ['label Home address', { texts: ['Home address'] }, 'street'],
  ['label Street', { texts: ['Street'] }, 'street'],
  ['label Town', { texts: ['Town'] }, 'city'],
  ['label City', { texts: ['City'] }, 'city'],
  ['label Postcode', { texts: ['Postcode'] }, 'postcode'],
  ['label Postal code', { texts: ['Postal code'] }, 'postcode'],
  ['label ZIP', { texts: ['ZIP'] }, 'postcode'],
  ['label Phone', { texts: ['Phone'] }, 'phone'],
  ['label Mobile', { texts: ['Mobile'] }, 'phone'],
  ['label Email address, not a street', { texts: ['Email address'] }, 'email'],
  ['a name attribute in camelCase', { texts: ['postCode'] }, 'postcode'],
  ['a word inside another word', { texts: ['Nickname', 'username'] }, null],
  ['label User name', { texts: ['User name'] }, null],
  ['label Web address', { texts: ['Web address'] }, null],
  ['another autocomplete token', { autocomplete: 'username', type: 'email', texts: ['Email'] }, null],
  ['a Sensitive_Field', { texts: ['Name'], kind: 'sensitive' }, null],
  ['a Payment_Field', { texts: ['Name'], kind: 'payment' }, null],
  ['a password box', { type: 'password', texts: ['Email'] }, null],
  ['a card box', { texts: ['Name on card'] }, null],
  ['a one-time code', { autocomplete: 'one-time-code', texts: ['Code'], kind: 'sensitive' }, null],
  ['an ID number', { texts: ['ID number', 'Name'] }, null],
  ['a national insurance number', { texts: ['National insurance number'] }, null],
  ['a PIN', { texts: ['PIN'] }, null],
  ['a checkbox', { type: 'checkbox', texts: ['Email me'] }, null],
  ['a menu', { type: 'select', texts: ['City'] }, null],
])('matches %s', (_name, over, kind) => {
  expect(detailKindFor(input(over))).toBe(kind);
});

it('matches a real box by its markup, and shows nothing for a filled, off-limits, or locked box', () => {
  document.body.innerHTML = `
    <label>Postcode <input id="post"></label>
    <label>Postcode <input id="done" value="E1 6AN"></label>
    <label>Card number <input id="card" autocomplete="cc-number"></label>
    <label>Name on card <input id="holder"></label>
    <label>Password <input id="pw" type="password"></label>
    <label>Name <input id="locked" readonly></label>
    <label>Name <textarea id="area"></textarea></label>`;
  const kind = (id: string): DetailKind | null => detailKindOf(document.getElementById(id) as Element);
  expect(kind('post')).toBe('postcode');
  expect(kind('done')).toBeNull();
  expect(kind('card')).toBeNull();
  expect(kind('holder')).toBeNull();
  expect(kind('pw')).toBeNull();
  expect(kind('locked')).toBeNull();
  expect(kind('area')).toBe('fullName');
});

// The step with its Copy button, in the real bubble and Show_Me_Mode.
let regions: OverlayRegions;
let bubble: SpeechBubble;
let writes: string[];
let asked: DetailKind[];
let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => removeCheckVisibility());
const STEPS: GuidanceStep[] = [{ selector: '#post', instruction: 'Type your postcode in the "Postcode" box.', fieldKind: null, hint: 'Click in the box. Chrome may offer your saved details. Pick them if they are right.' }];
async function openStep(saved: string, fieldHtml = '<label>Postcode <input id="post"></label>'): Promise<void> {
  document.body.innerHTML = fieldHtml;
  const tree = buildOverlay(100);
  regions = tree.regions;
  document.body.append(tree.host);
  writes = [];
  asked = [];
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (text: string) => void writes.push(text) }, configurable: true });
  const link = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const send = (message: ContentToWorkerMessage): Promise<unknown> =>
    Promise.resolve({ requestId: message.type === 'help-request' ? message.requestId : '', ok: true, task: 'steps', steps: STEPS });
  const help = helpRequester({ send, pageKey: () => 'http://localhost/form' });
  const overlay = { regions, reducedMotion: true, setGhost: () => undefined };
  const held: { showMe?: ReturnType<typeof startShowMe> } = {};
  bubble = startBubble({ overlay, link, help, pageKey: () => 'http://localhost/form', onNextStep: () => held.showMe?.next(), onShow: (state) => held.showMe?.bubbleChanged(state) });
  const showMe = startShowMe({ overlay, bubble, help, myDetail: async (kind) => (asked.push(kind), saved) });
  held.showMe = showMe;
  showMe.next();
  await vi.waitFor(() => expect(bubble.state?.kind).toBe('step'));
}
afterEach(() => {
  bubble?.stop();
  vi.restoreAllMocks();
});

it('shows "Your postcode: SW1A 1AA" with a Copy button that copies it and says "Copied it."', async () => {
  await openStep('SW1A 1AA');
  expect(asked).toEqual(['postcode']);
  const lines = [...regions.content.querySelectorAll('p')].map((node) => node.textContent);
  expect(lines).toContain(`${detailLabel('postcode')} SW1A 1AA`);
  expect(lines).not.toContain(STEPS[0]?.hint);                     // the detail takes the place of the autofill hint
  const copy = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === 'Copy your postcode');
  expect(copy?.hasAttribute('aria-label')).toBe(false);          // the visible label is the accessible name (2.5.3)
  expect(copyDetailLabel('postcode')).toBe('Copy your postcode');
  // The value is not in the live region or in what the voice reads.
  expect(regions.status.textContent).not.toContain('SW1A');
  copy?.click();
  await vi.waitFor(() => expect(regions.status.textContent).toBe(DETAIL_COPIED_MESSAGE));
  expect(writes).toEqual(['SW1A 1AA']);
  expect((document.getElementById('post') as HTMLInputElement).value).toBe('');   // the Ghost never types (Property 7)
  expect(checkPlainLanguage(DETAIL_COPIED_MESSAGE).ok).toBe(true);
});

it('says the copy failed when the clipboard refuses', async () => {
  await openStep('SW1A 1AA');
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async () => Promise.reject(new Error('no')) }, configurable: true });
  document.execCommand = () => false;
  [...regions.content.querySelectorAll('button')].find((node) => node.textContent === 'Copy your postcode')?.click();
  await vi.waitFor(() => expect(regions.status.textContent).toBe(DETAIL_COPY_FAILED_MESSAGE));
  expect(checkPlainLanguage(DETAIL_COPY_FAILED_MESSAGE).ok).toBe(true);
});

it('keeps the autofill hint when no detail is saved, and asks nothing for a filled or card box', async () => {
  await openStep('');
  expect([...regions.content.querySelectorAll('p')].map((node) => node.textContent)).toContain(STEPS[0]?.hint);
  expect(regions.content.querySelector('.detail')).toBeNull();
  bubble.stop();
  await openStep('SW1A 1AA', '<label>Postcode <input id="post" value="E1 6AN"></label>');
  expect(asked).toEqual([]);
  expect(regions.content.querySelector('.detail')).toBeNull();
});

// The settings page.
let fake: ChromeFake;
it('shows the section after "Who to ask for help", saves each box, and removes all after a confirmation', async () => {
  fake = installChromeFake();
  document.body.innerHTML = '<main></main>';
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, myDetails: DETAILS } });
  await startPanel(document);
  const titles = [...document.querySelectorAll('main > section h2')].map((node) => node.textContent);
  expect(titles.indexOf(SECTION_TITLES.details)).toBe(titles.indexOf(SECTION_TITLES.contacts) + 1);
  expect(SECTION_TITLES.details).toBe('My details (kept on this computer)');
  expect(document.body.textContent).toContain(DETAILS_HINT);
  expect(checkPlainLanguage(DETAILS_HINT).ok).toBe(true);
  const box = (key: keyof typeof FIELD_LABELS): HTMLInputElement => [...document.querySelectorAll('label')].find((node) => node.textContent === FIELD_LABELS[key])?.control as HTMLInputElement;
  expect(box('myPostcode').value).toBe('SW1A 1AA');
  box('myCity').value = ' York ';
  box('myCity').dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(async () => expect(((await fake.storage.local.get('settings')).settings as { myDetails: { city: string } }).myDetails.city).toBe('York'));
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Saved.');
  // "Remove all my details" asks first. Only "Yes" empties them.
  const remove = [...document.querySelectorAll('button')].find((node) => node.textContent === REMOVE_DETAILS_LABEL) as HTMLButtonElement;
  remove.click();
  const dialog = document.getElementById('remove-details-dialog') as HTMLDialogElement;
  expect(dialog.hasAttribute('open')).toBe(true);
  [...dialog.querySelectorAll('button')].find((node) => node.textContent !== REMOVE_DETAILS_YES)?.click();
  expect(box('myPostcode').value).toBe('SW1A 1AA');
  remove.click();
  [...dialog.querySelectorAll('button')].find((node) => node.textContent === REMOVE_DETAILS_YES)?.click();
  await vi.waitFor(async () => expect(((await fake.storage.local.get('settings')).settings as { myDetails: unknown }).myDetails).toEqual(DEFAULT_SETTINGS.myDetails));
  expect(box('myPostcode').value).toBe('');
  expect(document.activeElement).toBe(remove);
  vi.unstubAllGlobals();
});

it('has one Copy label per kind of detail', () => {
  expect(Object.keys(DETAIL_NAMES).map((kind) => copyDetailLabel(kind as keyof typeof DETAIL_NAMES))).toEqual([
    'Copy your name', 'Copy your street address', 'Copy your town or city', 'Copy your postcode', 'Copy your phone number', 'Copy your email address',
  ]);
});
