// @vitest-environment jsdom
// Property 5: Redaction (design.md "Correctness Properties").
// Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.11.
//
// Each run builds a page whose fields hold unique marker values and whose visible text holds
// Luhn-valid card numbers and ID numbers. The Page_Outline that buildOutline() makes must hold
// none of them, must not change when a field's value changes but its filled state does not, and
// each Helper request built from it, the Gemini request body included, must hold only the fixed
// text and the outline JSON. A question request (task 23.1) also holds the typed question and
// earlier questions, with their card and ID numbers hidden. A transcription request (task 23.2)
// holds only the fixed instructions and the audio, and no page text at all. A speech request
// (task 23.3) holds only the shown answer text and fixed words.
// jsdom does no layout, so check-visibility.ts stands in for checkVisibility().
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCloudRequest, buildTranscribeRequest } from '../../src/helper/cloud.ts';
import { buildSpeechRequest, speechText } from '../../src/helper/cloud-request.ts';
import { TRANSCRIBE_INSTRUCTIONS } from '../../src/helper/text.ts';
import { helperPrompt, outlineJson } from '../../src/helper/prompt.ts';
import { REDACTED_TEXT, SPEECH_MAX_CHARS } from '../../src/shared/constants.ts';
import { redactNumbers } from '../../src/shared/redact.ts';
import type { HelpTask } from '../../src/shared/types.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { AnswerCache } from '../../src/background/answer-cache.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { installChromeFake } from '../support/chrome-fake.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { pageOutline } from '../support/page-outline.ts';

const PAGE_RUNS = { numRuns: 20 };
/** Contact details that no request may hold (task 27.4). */
const CAREGIVER = { email: 'caregiver.zq@example.net', phone: '+44 7700 900123' };
const TASKS: readonly HelpTask[] = ['summary', 'steps'];
/** One marker in each of the User's own details (task 27.6). No request, key, log, or message may hold one, except the one my-details reply. */
const MY_DETAILS = { fullName: 'zqdetailnamex', street: 'zqdetailstreetx', city: 'zqdetailcityx', postcode: 'ZQ9 9ZQ', phone: '+44 7700 900741', email: 'zqdetail.mail@example.net' };
const DETAIL_MARKERS = Object.values(MY_DETAILS);

// ---------------------------------------------------------------------------------------------
// Numbers and words

const digitsOf = (length: number): fc.Arbitrary<string> =>
  fc.array(fc.integer({ min: 0, max: 9 }), { minLength: length, maxLength: length }).map((d) => d.join(''));

/** The check digit that makes the digits pass the Luhn check when it goes after them. */
function luhnDigit(digits: string): string {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return String((10 - (sum % 10)) % 10);
}

/** A Luhn-valid 13 to 19 digit card number, written plain, or in groups of 4 split by spaces or hyphens. */
const cardArb = fc
  .tuple(fc.integer({ min: 12, max: 18 }).chain(digitsOf), fc.constantFrom('', ' ', '-'))
  .map(([body, split]) => {
    const card = body + luhnDigit(body);
    return split === '' ? card : (card.match(/\d{1,4}/g) ?? []).join(split);
  });

/** A social security number, a National Insurance number, or a passport number. */
const idArb = fc.oneof(
  fc.tuple(digitsOf(3), digitsOf(2), digitsOf(4), fc.constantFrom('-', ' ')).map(([a, b, c, s]) => `${a}${s}${b}${s}${c}`),
  fc.tuple(digitsOf(6), fc.constantFrom('A', 'B', 'C', 'D')).map(([d, end]) => `QQ${d}${end}`),
  fc.tuple(fc.constantFrom('K', 'P', 'X'), digitsOf(8)).map(([letter, d]) => letter + d),
);

const numberArb = fc.oneof(cardArb, idArb);

/** Everyday words with no digits, so the numbers are the only ones in the text. */
const wordsArb = fc
  .array(fc.constantFrom('your', 'card', 'number', 'is', 'here', 'please', 'check', 'Total:', '(id)'), {
    minLength: 0,
    maxLength: 4,
  })
  .map((words) => words.join(' '));

/** Words, then a number, then words, split by a space or punctuation. */
const numberTextArb = fc
  .tuple(wordsArb, fc.constantFrom(' ', ': ', ' (', ' #'), numberArb, fc.constantFrom('', '.', ',', ')'), wordsArb)
  .map(([before, lead, number, tail, after]) => ({ number, text: `${before}${lead}${number}${tail} ${after}` }));

// ---------------------------------------------------------------------------------------------
// Generated pages

type FieldKind = 'text' | 'email' | 'password' | 'tel' | 'textarea' | 'select' | 'checkbox' | 'editable';

interface Page {
  texts: { number: string; text: string }[];
  fields: FieldKind[];
}

const pageArb: fc.Arbitrary<Page> = fc.record({
  texts: fc.array(numberTextArb, { minLength: 1, maxLength: 4 }),
  fields: fc.array(fc.constantFrom<FieldKind>('text', 'email', 'password', 'tel', 'textarea', 'select', 'checkbox', 'editable'), {
    minLength: 1,
    maxLength: 5,
  }),
});

/** A marker that no page text or outline name holds by chance. */
const marker = (n: number, round: string): string => `zqmark${round}${'abcdefghij'.charAt(n)}x`;

/**
 * Builds the page in the document. Numbers go into a heading, paragraphs, labels, a button, and
 * a link; markers go into field values, value attributes, options, the editable element, and the
 * link's path. Returns the markers, and a function that gives every filled text field a new value.
 */
function buildPage(page: Page): { markers: string[]; refill: () => string[] } {
  document.body.replaceChildren();
  const form = document.createElement('form');
  const markers: string[] = [];
  const texts = page.texts.map((entry) => entry.text);
  const heading = document.createElement('h1');
  heading.textContent = texts[0] ?? '';
  document.body.append(heading);
  for (const text of texts.slice(1)) {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    document.body.append(paragraph);
  }
  const textFields: (HTMLInputElement | HTMLTextAreaElement)[] = [];
  page.fields.forEach((kind, index) => {
    const value = marker(index, 'a');
    markers.push(value);
    const label = document.createElement('label');
    label.htmlFor = `f${index}`;
    label.textContent = `Field ${'abcdefghij'.charAt(index)} ${texts[index % texts.length] ?? ''}`;
    let field: HTMLElement;
    if (kind === 'textarea') {
      const area = document.createElement('textarea');
      area.textContent = value;
      area.value = value;
      textFields.push(area);
      field = area;
    } else if (kind === 'select') {
      const select = document.createElement('select');
      select.append(new Option('', ''), new Option(value, value, true, true));
      field = select;
    } else if (kind === 'editable') {
      const editable = document.createElement('div');
      editable.setAttribute('contenteditable', 'true'); // jsdom has no contentEditable property
      editable.setAttribute('role', 'textbox');
      editable.textContent = value;
      field = editable;
    } else {
      const input = document.createElement('input');
      input.type = kind;
      input.setAttribute('value', value);
      if (kind === 'checkbox') input.checked = true;
      else {
        input.value = value;
        textFields.push(input);
      }
      field = input;
    }
    field.id = `f${index}`;
    form.append(label, field);
  });
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = `Pay ${page.texts[0]?.number ?? ''}`;
  const link = document.createElement('a');
  link.href = `https://example.com/account/${marker(9, 'a')}?ref=${marker(9, 'b')}`;
  link.textContent = `Help ${texts.at(-1) ?? ''}`;
  markers.push(marker(9, 'a'), marker(9, 'b'));
  form.append(button);
  document.body.append(form, link);
  const refill = (): string[] =>
    textFields.map((field, index) => {
      field.value = marker(index, 'b');
      return field.value;
    });
  return { markers, refill };
}

// ---------------------------------------------------------------------------------------------
// Properties

describe('Feature: kindly-ghost, Property 5: Redaction', () => {
  let removeCheckVisibility: () => void = () => undefined;
  beforeAll(() => {
    removeCheckVisibility = installCheckVisibility();
  });
  afterAll(() => {
    removeCheckVisibility();
  });

  it('redactNumbers() hides every generated card and ID number and keeps text without digits', () => {
    fc.assert(
      fc.property(numberTextArb, wordsArb, ({ number, text }, plain) => {
        const result = redactNumbers(text);
        expect(result).not.toContain(number);
        expect(result).toContain(REDACTED_TEXT);
        expect(redactNumbers(plain)).toBe(plain);
      }),
    );
  });

  it('the outline holds no field values or numbers, ignores value changes, and is all the page in each request', () => {
    fc.assert(
      fc.property(pageArb, (page) => {
        const { markers, refill } = buildPage(page);
        const outline = buildOutline(document);
        const json = outlineJson(outline);
        const raw = JSON.stringify(outline);
        for (const value of [...markers, ...page.texts.map((entry) => entry.number)]) {
          expect(raw).not.toContain(value);
        }
        expect(outline.forms.flatMap((form) => form.fields)).toHaveLength(
          page.fields.filter((kind) => kind !== 'editable').length, // an editable element is not an outline field
        );

        const newValues = refill();
        const again = buildOutline(document);
        for (const value of newValues) expect(JSON.stringify(again)).not.toContain(value);
        expect(again).toEqual(outline);

        const empty = pageOutline();
        for (const task of TASKS) {
          const prompt = helperPrompt(task, outline);
          expect(prompt.split(json)).toHaveLength(2);
          const fixed = helperPrompt(task, empty).replace(outlineJson(empty), '');
          expect(prompt.replace(json, '')).toBe(fixed);
          // The Gemini request is the same fixed request for any outline, with only the prompt
          // text changed, so its body holds the outline JSON once and no field values.
          const request = buildCloudRequest(task, outline);
          expect(request.contents[0].parts[0].text).toBe(prompt);
          const fixedRequest = buildCloudRequest(task, empty);
          fixedRequest.contents[0].parts[0].text = prompt;
          expect(request).toEqual(fixedRequest);
          const body = JSON.stringify(request);
          for (const value of [...markers, ...page.texts.map((entry) => entry.number)]) expect(body).not.toContain(value);
        }
        // The question request (task 23.1): the typed question and the earlier questions hold the
        // page's numbers, which cleanQuestion() hides, and the body holds no field value.
        const asked = {
          question: page.texts[0]?.text ?? '',
          history: page.texts.slice(1).map((entry) => ({ question: entry.text, answer: 'OK.' })),
        };
        const request = buildCloudRequest('question', outline, asked);
        const text = request.contents[0].parts[0].text;
        expect(text.split(json)).toHaveLength(2);
        expect(text.replace(json, '')).toBe(helperPrompt('question', empty, asked).replace(outlineJson(empty), ''));
        const fixedRequest = buildCloudRequest('question', empty, asked);
        fixedRequest.contents[0].parts[0].text = text;
        expect(request).toEqual(fixedRequest);
        const body = JSON.stringify(request);
        for (const value of [...markers, ...page.texts.map((entry) => entry.number)]) expect(body).not.toContain(value);
        expect(body).toContain(REDACTED_TEXT);
        expect(JSON.parse(json)).toEqual(JSON.parse(raw));
        // The selection request (task 27.5) holds the selected words once, with the page's numbers hidden,
        // and no field value, contact detail, or "My details" text.
        const picked = { question: 'What does this mean?', history: [], selection: page.texts.map((entry) => entry.text).join(' ') };
        const selected = buildCloudRequest('question', outline, picked);
        const selectedBody = JSON.stringify(selected);
        expect(selected.contents[0].parts[0].text.replace(json, '')).toBe(helperPrompt('question', empty, picked).replace(outlineJson(empty), ''));
        for (const value of [...markers, ...page.texts.map((entry) => entry.number), CAREGIVER.email, CAREGIVER.phone, 'My details']) expect(selectedBody).not.toContain(value);
        expect(selectedBody).toContain(REDACTED_TEXT);
        // The safety request (task 27.4) holds the outline JSON once, the five facts, and fixed words:
        // no field value, no contact detail, no "My details" text, and the page's numbers stay hidden.
        const facts = { host: 'example.com', lookalikeBrand: 'PayPal', techSupportScore: 4, brandLoginMismatch: false, knownSigns: [] };
        const safe = buildCloudRequest('safety', outline, { question: '', history: [], facts });
        const safeText = safe.contents[0].parts[0].text;
        expect(safeText.split(json)).toHaveLength(2);
        expect(safeText.replace(json, '')).toBe(helperPrompt('safety', empty, { question: '', history: [], facts }).replace(outlineJson(empty), ''));
        const safeBody = JSON.stringify(safe);
        for (const value of [...markers, ...page.texts.map((entry) => entry.number), CAREGIVER.email, CAREGIVER.phone, 'My details']) expect(safeBody).not.toContain(value);
        // Even a fact that holds a number or a caregiver detail is cleaned before it is sent.
        const dirty = buildCloudRequest('safety', outline, { question: '', history: [], facts: { ...facts, knownSigns: [`Pay to ${page.texts[0]?.number ?? ''}`] } });
        for (const value of page.texts.map((entry) => entry.number)) expect(JSON.stringify(dirty)).not.toContain(value);
        // The transcription request (task 23.2) is built from the audio alone, so no page text can reach it.
        const voice = JSON.stringify(buildTranscribeRequest('UklGRg==', 'audio/webm'));
        for (const value of [json, ...markers, ...page.texts.map((entry) => entry.number)]) expect(voice).not.toContain(value);
        // The speech request (task 23.3) is built from the shown answer alone, so no other page text can reach it.
        const speech = JSON.stringify(buildSpeechRequest('This page is for signing in.'));
        for (const value of [json, ...markers, ...page.texts.map((entry) => entry.number)]) expect(speech).not.toContain(value);
      }),
      PAGE_RUNS,
    );
  });

  it('a marker in every one of "My details" is in no outline, request, cache key, log, or message but the one my-details reply (task 27.6)', async () => {
    const fake = installChromeFake();
    const logs = ['log', 'info', 'warn', 'error', 'debug'].map((name) => vi.spyOn(console, name as 'log').mockImplementation(() => undefined));
    try {
      vi.resetModules();
      await import('../../src/background/index.ts');
      await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, myDetails: MY_DETAILS } });
      await fake.storage.session.set({ tabs: { 7: { pageKey: 'https://example.com/form', typing: false, bubbleShown: true, consentPageKey: null, guiding: false, errorPrints: [], formSent: false } } });
      fake.tabs.open({ id: 7, windowId: 1, url: 'https://example.com/form', active: true });
      const sender = { id: fake.runtime.id, frameId: 0, url: 'https://example.com/form', tab: { id: 7 } as chrome.tabs.Tab };
      const replies: unknown[] = [];
      const send = async (message: unknown): Promise<void> => void replies.push(await fake.runtime.sendMessage(message, sender));

      await fc.assert(
        fc.asyncProperty(pageArb, async (page) => {
          buildPage(page);
          const outline = buildOutline(document);
          const requests: HelpRequestMessage[] = [
            { type: 'help-request', requestId: 'a', pageKey: 'https://example.com/form', outline, task: 'summary', reason: 'summon' },
            { type: 'help-request', requestId: 'b', pageKey: 'https://example.com/form', outline, task: 'steps' },
            { type: 'help-request', requestId: 'c', pageKey: 'https://example.com/form', outline, task: 'question', question: 'Where do I type my postcode?', history: [{ question: 'Hi', answer: 'Hello.' }], selection: 'Postcode' },
            { type: 'help-request', requestId: 'd', pageKey: 'https://example.com/form', outline, task: 'safety', reason: 'help-bubble', facts: { host: 'example.com', lookalikeBrand: null, techSupportScore: 0, brandLoginMismatch: false, knownSigns: [] } },
          ];
          // The Page_Outline, and every request built from it, the Gemini bodies included.
          const built = [JSON.stringify(outline), outlineJson(outline), JSON.stringify(buildTranscribeRequest('UklGRg==', 'audio/webm')), JSON.stringify(buildSpeechRequest('This page is for signing in.'))];
          for (const request of requests) {
            built.push(JSON.stringify(request));
            if (request.task === 'summary' || request.task === 'steps') built.push(JSON.stringify(buildCloudRequest(request.task, outline)));
            if (request.task === 'question') built.push(JSON.stringify(buildCloudRequest('question', outline, { question: request.question, history: request.history, selection: request.selection })));
          }
          // The cache keys of those requests.
          const cache = new AnswerCache();
          for (const request of requests) cache.set(7, request, 'on-device', { type: 'help-result', requestId: request.requestId, ok: true, task: 'steps', steps: [], answeredBy: 'on-device' });
          built.push(JSON.stringify([...(cache as unknown as { entries: Map<string, unknown> }).entries.keys()]));
          for (const text of built) for (const value of DETAIL_MARKERS) expect(text).not.toContain(value);
          // The worker's replies to the same requests, and to a page start.
          replies.length = 0;
          await send({ type: 'page-start', pageKey: 'https://example.com/form', domain: 'example.com' });
          for (const request of requests) await send(request);
          await send({ type: 'contacts' });
          for (const reply of replies) for (const value of DETAIL_MARKERS) expect(JSON.stringify(reply) ?? '').not.toContain(value);
        }),
        { numRuns: 3 },
      );

      // A settings change reaches every tab, and no message it sends holds a marker.
      await fake.storage.local.set({ settings: { ...DEFAULT_SETTINGS, myDetails: MY_DETAILS, offerBudget: 7 } });
      await vi.waitFor(() => expect(fake.tabs.sent.some(({ message }) => (message as { type?: string }).type === 'settings-changed')).toBe(true));
      for (const { message } of fake.tabs.sent) for (const value of DETAIL_MARKERS) expect(JSON.stringify(message)).not.toContain(value);

      // The one reply that holds a detail is the my-details reply, and it holds only the one asked for.
      await send({ type: 'watch-event', kind: 'bubble', pageKey: 'https://example.com/form', shown: true });   // the User is being helped
      replies.length = 0;
      await send({ type: 'my-details', kind: 'postcode' });
      expect(replies).toEqual([MY_DETAILS.postcode]);
      for (const output of logs.flatMap((spy) => spy.mock.calls)) for (const value of DETAIL_MARKERS) expect(JSON.stringify(output)).not.toContain(value);
    } finally {
      for (const spy of logs) spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('a transcription request holds only the fixed instructions and the audio (task 23.2)', () => {
    fc.assert(
      fc.property(fc.base64String({ minLength: 4, maxLength: 200 }), fc.constantFrom('audio/webm', 'audio/ogg', 'audio/mp4'), (audio, mimeType) => {
        const request = buildTranscribeRequest(audio, mimeType);
        expect(request.systemInstruction.parts).toEqual([{ text: TRANSCRIBE_INSTRUCTIONS }]);
        expect(request.contents).toEqual([{ role: 'user', parts: [{ inlineData: { mimeType, data: audio } }] }]);
        // Everything but the audio is the same fixed request.
        const fixed = buildTranscribeRequest('', mimeType);
        fixed.contents[0].parts[0].inlineData.data = audio;
        expect(request).toEqual(fixed);
      }),
    );
  });

  it('a speech request holds only the shown answer text, at most SPEECH_MAX_CHARS, and fixed words (task 23.3)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 900 }), (answer) => {
        const request = buildSpeechRequest(answer);
        const text = request.contents[0].parts[0].text;
        expect(text).toBe(speechText(answer));
        expect(text.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
        expect(answer.replace(/\s+/g, ' ')).toContain(text);
        // Everything but the text is the same fixed request.
        const fixed = buildSpeechRequest('');
        fixed.contents[0].parts[0].text = text;
        expect(request).toEqual(fixed);
      }),
    );
  });
});
