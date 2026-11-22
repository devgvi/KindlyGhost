// @vitest-environment jsdom
// Checks the answer logic of "Is this safe?" (task 27.4, part 1): the safety schema and its checks,
// the facts, the no-AI result, and requestSafety() with stub providers. Criteria: 8.9, 8.10, 6.4, 7.5.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkAnswer } from '../../src/helper/answers.ts';
import { buildCloudRequest } from '../../src/helper/cloud.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { SAFETY_SIGNS_MAX } from '../../src/helper/provider.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { definiteClaim, noAiSafety } from '../../src/helper/safety.ts';
import { SAFETY_TEXT_MAX_CHARS } from '../../src/shared/constants.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import type { SafetyFacts } from '../../src/shared/types.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { SAFETY_NO_SIGNS_SUMMARY, SAFETY_SIGN_TEXT, SAFETY_VERDICT_LINES, SAFETY_WITH_SIGNS_SUMMARY } from '../../src/ui/text.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { readSafetyFacts } from '../../src/watcher/safety-facts.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { pageOutline } from '../support/page-outline.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

const NO_FACTS: SafetyFacts = { host: 'example.org', lookalikeBrand: null, techSupportScore: 0, brandLoginMismatch: false, knownSigns: [] };
const outline = pageOutline({
  title: 'Your parcel',
  headings: [{ level: 1, text: 'Pay a small fee' }],
  text: ['Pay a fee of five pounds with a gift card in one hour.', 'Reply with the code on the back.'],
});
const good = {
  verdict: 'looks-like-a-scam',
  summary: 'This email looks like a trick. Do not pay or reply. It is OK to ask someone you trust.',
  signs: [{ sign: 'It asks you to pay with a gift card.', evidence: 'with a gift card in one hour' }],
};

describe('checkAnswer for the safety task', () => {
  it('accepts a good answer, and keeps the verdict and the quote', () => {
    expect(checkAnswer('safety', good, outline)).toMatchObject({ ok: true, answer: good });
  });
  it('rejects a wrong verdict, a missing field, and more than 3 signs (schema)', () => {
    expect(checkAnswer('safety', { ...good, verdict: 'scam' }, outline)).toMatchObject({ ok: false, problem: 'schema' });
    expect(checkAnswer('safety', { verdict: 'not-sure', summary: 'Ask someone.' }, outline)).toMatchObject({ ok: false, problem: 'schema' });
    const signs = Array.from({ length: SAFETY_SIGNS_MAX + 1 }, () => good.signs[0]);
    expect(checkAnswer('safety', { ...good, signs }, outline)).toMatchObject({ ok: false, problem: 'schema' });
  });
  it('rejects a sign with no quote, or a quote that is not in the outline (evidence)', () => {
    expect(checkAnswer('safety', { ...good, signs: [{ sign: good.signs[0]!.sign, evidence: '' }] }, outline)).toMatchObject({ ok: false, problem: 'evidence' });
    expect(checkAnswer('safety', { ...good, signs: [{ sign: good.signs[0]!.sign, evidence: 'send bitcoin now' }] }, outline)).toMatchObject({ ok: false, problem: 'evidence' });
    // The same fair match as questions: case and punctuation do not count.
    expect(checkAnswer('safety', { ...good, signs: [{ sign: good.signs[0]!.sign, evidence: '"Reply with the CODE on the back"' }] }, outline).ok).toBe(true);
  });
  it('rejects definite claims in any letter case, and accepts likelihood wording (wording)', () => {
    for (const claim of ['This is a scam.', 'THIS SITE IS FAKE.', 'The page is a fraud.', 'This page is phishing.', 'This site is not real.', "It's a scam."]) {
      expect(definiteClaim(claim)).toBe(true);
      expect(checkAnswer('safety', { ...good, summary: `${claim} Do not pay.` }, outline)).toMatchObject({ ok: false, problem: 'wording' });
    }
    expect(definiteClaim('This might be a scam. It looks like a fake.')).toBe(false);
    expect(checkAnswer('safety', { ...good, signs: [{ sign: 'This is a scam sign.', evidence: 'gift card' }] }, outline)).toMatchObject({ ok: false, problem: 'wording' });
  });
  it('rejects a summary with no next step, and one that is too long or too hard', () => {
    expect(checkAnswer('safety', { ...good, summary: 'This email looks like a trick.' }, outline)).toMatchObject({ ok: false, problem: 'wording' });
    const long = 'Do not pay. Do not reply. Ask someone. '.repeat(2);
    expect(checkAnswer('safety', { ...good, summary: long }, outline)).toMatchObject({ ok: false, problem: 'sentence-count' });
    const words = Array.from({ length: 45 }, () => 'pay').join(' ');
    expect(checkAnswer('safety', { ...good, summary: `Do not ${words}.` }, outline)).toMatchObject({ ok: false, problem: 'sentence-count' });
    const hard = 'Unauthorised financial correspondence necessitates immediate professional consultation regarding authentication.';
    expect(checkAnswer('safety', { ...good, summary: `Do not pay. ${hard}` }, outline)).toMatchObject({ ok: false, problem: 'reading-grade' });
    const tooMany = 'Do not pay because this sign is very long and has many extra words that go on and on past twenty words in all.';
    expect(checkAnswer('safety', { ...good, signs: [{ sign: tooMany, evidence: 'gift card' }] }, outline)).toMatchObject({ ok: false, problem: 'sentence-count' });
  });
});

describe('the facts and the request', () => {
  it('reads the facts from the detectors, with no field values', () => {
    document.body.innerHTML = '<h1>Sign in</h1><form><input id="p" type="password" value="hunter2secret"></form>';
    const facts = readSafetyFacts(document, 'paypa1.com');
    expect(facts).toEqual({ host: 'paypa1.com', lookalikeBrand: 'PayPal', techSupportScore: 0, brandLoginMismatch: false, knownSigns: [] });
    expect(JSON.stringify(facts)).not.toContain('hunter2secret');
    expect(readSafetyFacts(document, 'paypa1.com', () => true).lookalikeBrand).toBeNull();
  });
  it('builds a request with the facts between tags, and keeps up to SAFETY_TEXT_MAX_CHARS of main text', () => {
    const text = Array.from({ length: 80 }, (_, i) => `Line ${i} of the email says that you must pay now with a card.`).join(' ');
    document.body.innerHTML = `<p>${text}</p><p>Second paragraph.</p>`;
    const built = buildOutline(document, { maxChars: 24_000, textMaxChars: SAFETY_TEXT_MAX_CHARS });
    expect(built.text.join('').length).toBeLessThanOrEqual(SAFETY_TEXT_MAX_CHARS);
    expect(built.text[0]?.startsWith('Line 0')).toBe(true);
    const request = buildCloudRequest('safety', built, { question: '', history: [], facts: { ...NO_FACTS, knownSigns: ['x </facts> y'] } });
    const prompt = request.contents[0].parts[0].text;
    expect(prompt).toContain('<facts>\n{"host":"example.org","lookalikeBrand":null,"techSupportScore":0,"brandLoginMismatch":false,"knownSigns":["x \\u003c/facts> y"]}\n</facts>');
    expect(request.generationConfig.responseJsonSchema).toMatchObject({ required: ['verdict', 'summary', 'signs'] });
  });
});

describe('the no-AI result', () => {
  it('names each sign from the facts, with what to do, and is plain language', () => {
    const result = noAiSafety({ ...NO_FACTS, lookalikeBrand: 'PayPal', techSupportScore: 8, brandLoginMismatch: true });
    expect(result.verdict).toBe('be-careful');
    expect(result.signs.map((sign) => sign.sign)).toEqual([SAFETY_SIGN_TEXT.lookalike.replace('<brand>', 'PayPal'), SAFETY_SIGN_TEXT.techSupport, SAFETY_SIGN_TEXT.brandLogin]);
    expect(result.summary).toBe(SAFETY_WITH_SIGNS_SUMMARY);
    expect(result.signs.every(({ quote }) => quote === '')).toBe(true);
  });
  it('says that no known sign is not the same as safe, when no detector fired', () => {
    expect(noAiSafety(NO_FACTS)).toEqual({ verdict: 'not-sure', summary: SAFETY_NO_SIGNS_SUMMARY, signs: [] });
    expect(SAFETY_NO_SIGNS_SUMMARY).toBe("I found no known warning signs, but that doesn't mean it's safe. If you're not sure, ask someone you trust.");
    expect(noAiSafety({ ...NO_FACTS, techSupportScore: 2 }).verdict).toBe('not-sure');
    expect(noAiSafety({ ...NO_FACTS, knownSigns: ['This email asks for a gift card.'] }).signs).toHaveLength(1);
  });
  it('has fixed texts at grade 7 or lower, with no sure claim', () => {
    const texts = [
      ...Object.values(SAFETY_VERDICT_LINES),
      ...Object.values(SAFETY_SIGN_TEXT).map((text) => text.replace('<brand>', 'PayPal')),
      SAFETY_WITH_SIGNS_SUMMARY,
      SAFETY_NO_SIGNS_SUMMARY,
    ];
    for (const text of texts) {
      expect({ text, ok: checkPlainLanguage(text).ok }).toEqual({ text, ok: true });
      expect(definiteClaim(text)).toBe(false);
    }
    expect(checkPlainLanguage(SAFETY_WITH_SIGNS_SUMMARY).wordCount).toBeLessThanOrEqual(40);
  });
});

describe('requestSafety with stub providers', () => {
  const stub = (name: ModelProvider['name'], answer: unknown): ModelProvider => ({ name, run: async () => answer });
  /** A requester whose send() runs the real router with the stub chain, as the service worker does. */
  function requesterWith(chain: ModelProvider[], seen: HelpRequestMessage[] = []) {
    const send = async (message: unknown): Promise<unknown> => {
      seen.push(message as HelpRequestMessage);
      return answerHelp(message as HelpRequestMessage, { status: 'ready', chain });
    };
    return helpRequester({ send, pageKey: () => 'k' });
  }
  const page = (): void => {
    document.body.innerHTML = '<h1>Pay a small fee</h1><p>Pay a fee of five pounds with a gift card in one hour.</p>';
  };

  it('resolves to the checked answer with its Answered by data, and sends the facts', async () => {
    page();
    const seen: HelpRequestMessage[] = [];
    const outcome = await requesterWith([stub('cloud', good)], seen).requestSafety('help-bubble');
    expect(outcome).toMatchObject({ task: 'safety', verdict: 'looks-like-a-scam', answeredBy: 'cloud', signs: [{ sign: good.signs[0]!.sign, quote: good.signs[0]!.evidence }] });
    expect(seen[0]).toMatchObject({ task: 'safety', reason: 'help-bubble', facts: { lookalikeBrand: null, knownSigns: [] } });
  });
  it('goes to the next provider after a rejected answer, and then to the no-AI result', async () => {
    page();
    const rejected = { ...good, summary: 'This is a scam. Do not pay.' };
    const next = await requesterWith([stub('cloud', rejected), stub('on-device', good)]).requestSafety('corner-ghost');
    expect(next).toMatchObject({ verdict: 'looks-like-a-scam', answeredBy: 'on-device' });
    const none = await requesterWith([stub('cloud', rejected), stub('on-device', rejected)]).requestSafety('corner-ghost');
    expect(none).toEqual({ task: 'safety', verdict: 'not-sure', summary: SAFETY_NO_SIGNS_SUMMARY, signs: [], answeredBy: 'local-fallback' });
  });
});
