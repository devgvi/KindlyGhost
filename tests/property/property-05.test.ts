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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCloudRequest, buildTranscribeRequest } from '../../src/helper/cloud.ts';
import { buildSpeechRequest, speechText } from '../../src/helper/cloud-request.ts';
import { TRANSCRIBE_INSTRUCTIONS } from '../../src/helper/text.ts';
import { helperPrompt, outlineJson } from '../../src/helper/prompt.ts';
import { REDACTED_TEXT, SPEECH_MAX_CHARS } from '../../src/shared/constants.ts';
import { redactNumbers } from '../../src/shared/redact.ts';
import type { HelpTask } from '../../src/shared/types.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { pageOutline } from '../support/page-outline.ts';

const PAGE_RUNS = { numRuns: 20 };
const TASKS: readonly HelpTask[] = ['summary', 'steps'];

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
