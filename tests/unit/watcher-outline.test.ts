// @vitest-environment jsdom
// Checks buildOutline() (design.md "Watcher", "Page_Key and Page_Outline", Data Models
// "PageOutline"): one walk in page order that skips hidden elements, the Ghost_UI host, scripts,
// styles, templates, and the text inside textareas, selects, and editable elements; fields
// described by selector, label, type, required state, isFilled(), kind, and error state; a
// selector for each field, button, link, and dialog that matches only that element; links kept
// as text and host name; every string redacted; and the OUTLINE_MAX_CHARS cap, which cuts body
// text first. Property 5 (task 6.3) covers redaction over generated documents.
// Criteria: 2.2, 4.1, 6.1, 6.2, 6.3, 6.11.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { outlineJson } from '../../src/helper/prompt.ts';
import { OUTLINE_MAX_CHARS, OUTLINE_MAX_CHARS_CLOUD, REDACTED_TEXT } from '../../src/shared/constants.ts';
import { trimOutline } from '../../src/shared/outline-cap.ts';
import { setGhostHost } from '../../src/shared/ghost-host.ts';
import { redactNumbers } from '../../src/shared/redact.ts';
import type { PageOutline } from '../../src/shared/types.ts';
import { buildOutline, cssEscape } from '../../src/watcher/outline.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

afterEach(() => {
  setGhostHost(null);
  document.title = '';
  vi.restoreAllMocks();
});

/** Builds the outline of a page with this title and body. */
function outlineOf(body: string, title = ''): PageOutline {
  document.title = title;
  document.body.innerHTML = body;
  return buildOutline(document);
}

function byId<T extends Element = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element as unknown as T;
}

/** Every selector in the outline. */
function selectorsOf(outline: PageOutline): string[] {
  return [
    ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons].map((control) => control.selector)),
    ...outline.dialogs.flatMap((dialog) => [dialog.selector, ...dialog.buttons.map((control) => control.selector)]),
    ...outline.buttons.map((control) => control.selector),
    ...outline.links.map((control) => control.selector),
  ];
}

/** Every string in the outline, at any depth. */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(stringsOf);
  return [];
}

describe('buildOutline', () => {
  it('describes a page in page order, with fields, buttons, links, and text in their own places (2.2, 4.1, 6.2)', () => {
    const outline = outlineOf(
      `
      <header><p>Example County Council</p><a href="/">Home</a></header>
      <main>
        <h1>Apply for a bus pass</h1>
        <p>It takes about <b>5 minutes</b>. Read our <a href="https://help.example.org/guide?id=9#top">guide</a> first.</p>
        <form id="apply">
          <label for="name">Full name</label><input id="name" required>
          <label for="age">Age</label><input id="age" type="number" aria-required="true">
          <button id="send">Continue</button>
        </form>
        <input type="search" id="find" aria-label="Search this site">
        <button id="print" type="button">Print this page</button>
      </main>`,
      'Apply - Example',
    );
    expect(outline).toEqual({
      domain: 'localhost',
      title: 'Apply - Example',
      headings: [{ level: 1, text: 'Apply for a bus pass' }],
      text: ['Example County Council', 'It takes about 5 minutes . Read our guide first.'],
      forms: [
        {
          selector: '#apply',
          fields: [
            { selector: '#name', label: 'Full name', type: 'text', required: true, filled: false, kind: null, hasError: false },
            { selector: '#age', label: 'Age', type: 'number', required: true, filled: false, kind: null, hasError: false },
          ],
          buttons: [{ selector: '#send', label: 'Continue', submit: true }],
        },
        {
          selector: null,
          fields: [
            { selector: '#find', label: 'Search this site', type: 'search', required: false, filled: false, kind: null, hasError: false, search: true },
          ],
          buttons: [],
        },
      ],
      dialogs: [],
      buttons: [{ selector: '#print', label: 'Print this page' }],
      links: [
        { selector: ':root > body > header > a', label: 'Home', host: 'localhost', header: true },
        { selector: ':root > body > main > p > a', label: 'guide', host: 'help.example.org' },
      ],
      formErrors: [],
    });
  });

  it('skips hidden elements, the Ghost_UI host, scripts, styles, templates, and what fields and editable elements hold', () => {
    const host = document.createElement('div');
    host.attachShadow({ mode: 'closed' }).innerHTML = '<p>Ghost text</p><button>Ghost button</button>';
    const outline = outlineOf(`
      <p>Shown text</p>
      <p hidden>Hidden attribute</p>
      <div style="display: none"><p>Display none</p><button>Hidden button</button></div>
      <p style="visibility: hidden">Invisible <span style="visibility: visible">but this shows</span></p>
      <div style="display: contents"><p>Contents text</p></div>
      <script>var scriptText = 1;</script><style>p { color: red }</style><noscript>No script</noscript>
      <template><p>Template text</p><button>Template button</button></template>
      <label for="story">Your story</label><textarea id="story">Typed words</textarea>
      <label for="pick">Colour</label><select id="pick"><option>Red option</option></select>
      <div contenteditable="true"><p>Edited words</p></div>
      <details><summary>More help</summary><p>Closed details text</p></details>
      <input type="hidden" id="token">
      <button id="gone" style="visibility: hidden">Invisible button</button>`);
    document.body.append(host);
    setGhostHost(host);
    const again = buildOutline(document);
    expect(again).toEqual(outline);
    expect(outline.text).toEqual(['Shown text', 'but this shows', 'Contents text']);
    expect(outline.buttons).toEqual([{ selector: ':root > body > details > summary', label: 'More help' }]);
    expect(outline.forms[0]?.fields.map((field) => [field.label, field.type])).toEqual([
      ['Your story', 'textarea'],
      ['Colour', 'select-one'],
    ]);
    const json = JSON.stringify(outline);
    for (const unseen of ['Hidden', 'Display none', 'Invisible', 'scriptText', 'color', 'No script', 'Template', 'Typed', 'Red option', 'Edited', 'Closed details', 'token', 'Ghost']) {
      expect(json).not.toContain(unseen);
    }
  });

  it('takes field labels from label, aria-labelledby, aria-label, placeholder, title, and then name', () => {
    const outline = outlineOf(`
      <form>
        <label for="a">From a label</label><input id="a" aria-label="Not this" placeholder="Nor this">
        <p id="words">From <span>labelledby</span></p><input id="b" aria-labelledby="words" aria-label="Not this">
        <input id="c" aria-label="From aria-label" placeholder="Not this">
        <input id="d" placeholder="From placeholder" title="Not this">
        <input id="e" title="From title" name="not-this">
        <input id="f" name="from-name">
        <label>Around it <select id="g"><option>Not an option</option></select></label>
      </form>`);
    expect(outline.forms[0]?.fields.map((field) => field.label)).toEqual([
      'From a label',
      'From labelledby',
      'From aria-label',
      'From placeholder',
      'From title',
      'from-name',
      'Around it',
    ]);
  });

  it('describes each field by isFilled(), its kind, and its required and error states, never by its value (6.1, 6.2)', () => {
    const outline = outlineOf(`
      <form id="form">
        <div class="form-group form-group--error">
          <label for="plate">Number plate</label><p class="error-message">Enter your number plate</p><input id="plate">
        </div>
        <label for="phone">Phone</label><input id="phone" aria-invalid="true">
        <label for="email">Email</label><input id="email" aria-describedby="email-error"><span id="email-error" class="field-error">Enter a real email</span>
        <label for="pin">PIN</label><input id="pin" class="is-invalid" type="password">
        <label for="sort">Sort code</label><input id="sort" value="12-34-56">
        <label><input type="radio" name="permit" id="resident" required> Resident</label>
        <label><input type="radio" name="permit" id="visitor"> Visitor</label>
        <label><input type="checkbox" id="agree" checked> I agree</label>
        <label for="when">Day</label><select id="when"><option value="">Choose</option><option>Monday</option></select>
      </form>`);
    byId<HTMLInputElement>('visitor').checked = true;
    byId<HTMLInputElement>('plate').value = 'AB12 CDE';
    const fields = buildOutline(document).forms[0]?.fields ?? [];
    expect(fields.map(({ label, type, required, filled, kind, hasError }) => [label, type, required, filled, kind, hasError])).toEqual([
      ['Number plate', 'text', false, true, null, true],
      ['Phone', 'text', false, false, null, true],
      ['Email', 'text', false, false, null, true],
      ['PIN', 'password', false, false, 'sensitive', false],   // an error class with no text shows no Form_Error
      ['Sort code', 'text', false, true, 'payment', false],
      ['Resident', 'radio', true, true, null, false],
      ['Visitor', 'radio', false, true, null, false],
      ['I agree', 'checkbox', false, true, null, false],
      ['Day', 'select-one', false, false, null, false],
    ]);
    expect(outline.formErrors).toEqual(['Number plate Enter your number plate', 'Enter a real email']);
    expect(JSON.stringify(buildOutline(document))).not.toMatch(/AB12|12-34-56|Monday|Choose/);
  });

  it('gives each field, button, link, and dialog a selector that matches only that element', () => {
    const outline = outlineOf(`
      <div id="twice"><button>One</button></div><div id="twice"><button>Two</button></div>
      <ul id="menu"><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>
      <form><input id="1st:name" aria-label="First name"><input id="a12345678" aria-label="Reference"></form>
      <div role="dialog"><p>Are you sure?</p><button>Yes</button></div>`);
    const selectors = selectorsOf(outline);
    expect(selectors).toHaveLength(9);
    for (const selector of selectors) expect(document.querySelectorAll(selector)).toHaveLength(1);
    expect(outline.buttons.map((control) => control.selector)).toEqual([
      ':root > body > div:nth-of-type(1) > button',
      ':root > body > div:nth-of-type(2) > button',
    ]);
    expect(outline.links.map((control) => control.selector)).toEqual([
      '#menu > li:nth-of-type(1) > a',
      '#menu > li:nth-of-type(2) > a',
      '#menu > li:nth-of-type(3) > a',
    ]);
    // An id that redactNumbers() would change is left out, so the selector still matches after redaction.
    expect(outline.forms[0]?.fields.map((field) => field.selector)).toEqual(['#\\31 st\\:name', ':root > body > form > input:nth-of-type(2)']);
    expect(cssEscape('-1a')).toBe('-\\31 a');
    expect(cssEscape('-')).toBe('\\-');
  });

  it('keeps only the host name of each link (6.3)', () => {
    const outline = outlineOf(`
      <a href="https://sam:secret@bank.example.com:8443/reset?token=abc123#step-2">Reset your password</a>
      <a href="mailto:sam@example.com">Email us</a>
      <a href="javascript:void(0)"><img src="x.png" alt="Menu"></a>
      <a href="#main" role="button">Skip</a>`);
    expect(outline.links.map(({ label, host }) => [label, host])).toEqual([
      ['Reset your password', 'bank.example.com'],
      ['Email us', ''],
      ['Menu', ''],
    ]);
    expect(outline.buttons.map((control) => control.label)).toEqual(['Skip']);
    expect(JSON.stringify(outline)).not.toMatch(/secret|token|abc123|step-2|8443|sam@/);
  });

  it('marks cookie banners, joins nested dialogs, and keeps dialog buttons and text in the dialog', () => {
    const outline = outlineOf(`
      <h1>News</h1>
      <div id="wall" style="position: fixed">
        <div role="dialog" aria-modal="true"><h2>Your privacy</h2><p>We use cookies.</p>
          <button id="accept">Accept all</button><button id="reject">Reject all</button></div>
      </div>
      <dialog id="ask" open><p>Stay signed in?</p><form method="dialog"><button id="stay">Stay</button></form></dialog>
      <div id="promo" style="position: fixed"><p>Free delivery today</p><button>Shop</button></div>`);
    expect(outline.dialogs).toEqual([
      {
        selector: '#wall',
        text: 'Your privacy We use cookies.',
        cookie: true,
        visible: true,
        buttons: [
          { selector: '#accept', label: 'Accept all' },
          { selector: '#reject', label: 'Reject all' },
        ],
      },
      { selector: '#ask', text: 'Stay signed in?', cookie: false, visible: true, buttons: [{ selector: '#stay', label: 'Stay', submit: true }] },
    ]);
    expect(outline.headings).toEqual([{ level: 1, text: 'News' }]);
    expect(outline.forms).toEqual([{ selector: '#ask > form', fields: [], buttons: [{ selector: '#stay', label: 'Stay', submit: true }] }]);
    expect(outline.buttons).toEqual([{ selector: '#promo > button', label: 'Shop' }]);
  });

  it('marks a fixed chat box as a widget, not a cookie banner, and keeps finding real cookie banners (21.5)', () => {
    const outline = outlineOf(`
      <h1>Careers</h1><p>See our open jobs.</p>
      <div id="chat" style="position: fixed"><p>We track chats with your consent.</p><button id="ask">Ask Hiring Assistant</button></div>
      <div id="banner" style="position: fixed"><p>We use cookies.</p><button id="ok">Accept all</button></div>
      <div id="promo" style="position: fixed"><p>We use cookies to show deals.</p><button id="shop">Shop</button></div>`);
    expect(outline.dialogs).toEqual([
      { selector: '#chat', text: 'We track chats with your consent.', cookie: false, widget: true, visible: true, buttons: [{ selector: '#ask', label: 'Ask Hiring Assistant' }] },
      { selector: '#banner', text: 'We use cookies.', cookie: true, visible: true, buttons: [{ selector: '#ok', label: 'Accept all' }] },
    ]);
    expect(outline.buttons).toEqual([{ selector: '#shop', label: 'Shop' }]);
  });

  it('hides card and ID numbers in every string (6.11)', () => {
    const card = '4111 1111 1111 1111';
    const outline = outlineOf(
      `
      <h2>Card ${card}</h2>
      <p>Your SSN is <span>123-45-6789</span>, and passport A12345678.</p>
      <form>
        <label for="ref">Reference QQ 12 34 56 C</label><input id="ref">
        <button>Pay with 5555-5555-5555-4444</button>
        <div role="alert">The card ${card} was declined.</div>
      </form>
      <div role="dialog"><p>Card 4111111111111111 saved</p><button>OK</button></div>
      <a href="/cards">Card 378282246310005</a>`,
      `Order for ${card}`,
    );
    expect(outline.title).toBe(`Order for ${REDACTED_TEXT}`);
    expect(outline.text).toEqual([`Your SSN is ${REDACTED_TEXT} , and passport ${REDACTED_TEXT}.`, `The card ${REDACTED_TEXT} was declined.`]);
    expect(outline.formErrors).toEqual([`The card ${REDACTED_TEXT} was declined.`]);
    for (const text of stringsOf(outline)) expect(redactNumbers(text)).toBe(text);
    expect(JSON.stringify(outline)).not.toMatch(/\d{4}[ -]?\d{4}|\d{3}-\d{2}-\d{4}|A12345678|12 34 56|\d{9}/);
  });
});

describe('the order and the icon labels (23.5)', () => {
  it('lists dialogs, forms, buttons, and links before headings and text, header and navigation controls first', () => {
    const outline = outlineOf(`
      <main><h1>Welcome</h1><p>Read about us.</p><a id="more" href="/more">More</a><button id="print">Print</button></main>
      <div role="banner"><button id="menu">Menu</button></div>
      <footer><a id="help" href="/help">Help</a></footer>
      <header><a id="account" href="/account">Sign in</a></header>
      <nav><a id="news" href="/news">News</a></nav>`);
    expect(Object.keys(outline)).toEqual(['domain', 'title', 'dialogs', 'forms', 'formErrors', 'buttons', 'links', 'headings', 'text']);
    expect(Object.keys(JSON.parse(outlineJson(outline)) as object)).toEqual(Object.keys(outline));
    expect(outline.links.map((link) => link.selector)).toEqual(['#account', '#news', '#more', '#help']);
    expect(outline.buttons.map((control) => control.selector)).toEqual(['#menu', '#print']);
  });

  it('labels icon-only buttons and links from aria-label, title, aria-labelledby, an img alt, or an svg title', () => {
    const outline = outlineOf(`
      <span id="find-words" hidden>Find</span>
      <button id="a" aria-label="Search"><svg></svg></button>
      <button id="b" title="Close"><svg></svg></button>
      <button id="c" aria-labelledby="find-words"><svg></svg></button>
      <a id="d" href="/basket"><img src="cart.png" alt="Basket"></a>
      <a id="e" href="/account"><svg><title>Your account</title><path d=""></path></svg></a>
      <button id="f"><svg aria-label="Menu"></svg></button>`);
    expect(outline.buttons.map((control) => [control.selector, control.label])).toEqual([
      ['#a', 'Search'],
      ['#b', 'Close'],
      ['#c', 'Find'],
      ['#f', 'Menu'],
    ]);
    expect(outline.links.map((link) => [link.selector, link.label])).toEqual([
      ['#d', 'Basket'],
      ['#e', 'Your account'],
    ]);
  });
});

describe('the OUTLINE_MAX_CHARS cap', () => {
  const paragraphs = (count: number): string =>
    Array.from({ length: count }, (_, index) => `<p>Paragraph ${index} tells you about the service in plain words.</p>`).join('');
  const links = (count: number): string =>
    Array.from({ length: count }, (_, index) => `<a id="link-${index}" href="https://site${index}.example.com/">Link ${index}</a>`).join('');
  const form = `
    <form id="form"><label for="name">Name</label><input id="name" required>
      <div role="alert">Enter your name</div><button id="go">Continue</button></form>
    <div role="dialog" id="box"><p>We use cookies.</p><button id="ok">OK</button></div>`;

  it('cuts body text from the end first, so the fields, buttons, dialogs, Form_Errors, and links fit (4.1)', () => {
    const outline = outlineOf(`<h1>Title</h1>${paragraphs(400)}<nav>${links(40)}</nav>${form}`);
    expect(JSON.stringify(outline).length).toBeLessThanOrEqual(OUTLINE_MAX_CHARS);
    expect(outline.text.length).toBeGreaterThan(0);
    expect(outline.text.length).toBeLessThan(400);
    expect(outline.text).toEqual(outline.text.map((_, index) => `Paragraph ${index} tells you about the service in plain words.`));
    expect(outline.links).toHaveLength(40);
    expect(outline.headings).toEqual([{ level: 1, text: 'Title' }]);
    expect(outline.forms[0]?.fields.map((field) => field.selector)).toEqual(['#name']);
    expect(outline.forms[0]?.buttons.map((control) => control.selector)).toEqual(['#go']);
    expect(outline.dialogs.map((dialog) => dialog.selector)).toEqual(['#box']);
    expect(outline.formErrors).toEqual(['Enter your name']);
  });

  it('cuts headings next, then links, and keeps the start of each list (23.5)', () => {
    const outline = outlineOf(`<h1>Title</h1>${paragraphs(50)}<nav>${links(120)}</nav>${form}`);
    expect(JSON.stringify(outline).length).toBeLessThanOrEqual(OUTLINE_MAX_CHARS);
    expect(outline.text).toEqual([]);
    expect(outline.headings).toEqual([]);
    expect(outline.links.length).toBeGreaterThan(0);
    expect(outline.links.map((link) => link.label)).toEqual(outline.links.map((_, index) => `Link ${index}`));
    expect(outline.dialogs).toHaveLength(1);
  });

  it('keeps more with the cloud cap, and trimOutline() brings it back under OUTLINE_MAX_CHARS with the controls kept (23.5)', () => {
    const body = `<h1>Title</h1>${paragraphs(400)}<nav>${links(40)}</nav>${form}`;
    const small = outlineOf(body);
    const large = buildOutline(document, { maxChars: OUTLINE_MAX_CHARS_CLOUD });
    const size = JSON.stringify(large).length;
    expect(size).toBeGreaterThan(OUTLINE_MAX_CHARS);
    expect(size).toBeLessThanOrEqual(OUTLINE_MAX_CHARS_CLOUD);
    expect(large.text.length).toBeGreaterThan(small.text.length);
    const trimmed = trimOutline(large, OUTLINE_MAX_CHARS);
    expect(JSON.stringify(trimmed).length).toBeLessThanOrEqual(OUTLINE_MAX_CHARS);
    expect(trimmed).toEqual(small);
    expect(JSON.stringify(large).length).toBe(size);                     // the copy is trimmed, not the outline
  });

  it('stays under the cap when the fields alone are too long, keeping the first ones and a short dialog text', () => {
    const fields = Array.from({ length: 150 }, (_, index) => `<label for="f${index}">Question ${index}</label><input id="f${index}">`).join('');
    const outline = outlineOf(`<div role="dialog"><p>${'Please read this. '.repeat(2000)}</p><button>Close</button></div><form>${fields}</form>`, 'Survey');
    expect(JSON.stringify(outline).length).toBeLessThanOrEqual(OUTLINE_MAX_CHARS);
    expect(outline.title).toBe('Survey');
    const kept = outline.forms[0]?.fields ?? [];
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.map((field) => field.label)).toEqual(kept.map((_, index) => `Question ${index}`));
    expect(outline.dialogs[0]?.buttons).toEqual([{ selector: ':root > body > div > button', label: 'Close' }]);
    expect(outline.dialogs[0]?.text.length).toBeLessThan(2000 * 18);
  });
});

describe('privacy', () => {
  it('reads what fields hold only in isFilled(), and makes no network request (6.1, 6.3)', () => {
    document.body.innerHTML = `
      <form>
        <label for="name">Name</label><input id="name" value="Sam">
        <label for="notes">Notes</label><textarea id="notes">Private</textarea>
        <label for="country">Country</label><select id="country"><option>Wales</option></select>
        <label><input type="checkbox" id="agree"> I agree</label>
        <input type="radio" id="yes" name="answer" aria-label="Yes">
        <label for="photo">Photo</label><input type="file" id="photo">
        <input type="submit" value="Send">
      </form>`;
    const readers = new Set<string>();
    const getters: [prototype: object, property: string][] = [
      [HTMLInputElement.prototype, 'value'],
      [HTMLInputElement.prototype, 'checked'],
      [HTMLInputElement.prototype, 'files'],
      [HTMLTextAreaElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'value'],
      [HTMLSelectElement.prototype, 'selectedIndex'],
    ];
    for (const [prototype, property] of getters) {
      const read = Object.getOwnPropertyDescriptor(prototype, property)?.get;
      if (!read) throw new Error(`${property} is not a getter.`);
      vi.spyOn(prototype as Record<string, unknown>, property, 'get').mockImplementation(function (this: unknown) {
        const reader = /[\\/]src[\\/]watcher[\\/]([\w.-]+)/.exec(new Error().stack ?? '')?.[1];
        if (reader !== undefined) readers.add(reader);
        return read.call(this);
      });
    }
    const requests = [vi.spyOn(globalThis, 'fetch'), vi.spyOn(XMLHttpRequest.prototype, 'open')];
    const outline = buildOutline(document);
    expect(outline.forms[0]?.buttons).toEqual([{ selector: ':root > body > form > input:nth-of-type(4)', label: 'Send', submit: true }]);
    expect(readers).toEqual(new Set(['fields.ts']));
    for (const request of requests) expect(request).not.toHaveBeenCalled();
    expect(JSON.stringify(outline)).not.toMatch(/Sam|Private|Wales/);
  });
});
