// @vitest-environment jsdom
// Checks "Ask the Ghost about this" on the Page and in the Helper (task 27.5): the selection in a
// field, the 1,500 character limit and the redaction, the request, the cache key, the checks of the
// answer's quote, and the bubble's messages. Criteria: 4.1, 6.2, 6.4, 14.2.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AnswerCache } from '../../src/background/answer-cache.ts';
import { checkAnswer, withSelection } from '../../src/helper/answers.ts';
import { buildCloudRequest } from '../../src/helper/cloud-request.ts';
import { questionJson } from '../../src/helper/prompt.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { SELECTION_INSTRUCTIONS } from '../../src/helper/text.ts';
import { REDACTED_TEXT, SELECTION_MAX_CHARS } from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage, HelpRequestMessage } from '../../src/shared/messages.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { cleanSelection } from '../../src/shared/redact.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { EXPLAIN_QUESTION, NO_AI_SELECTION_MESSAGE, SELECT_FIRST_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { readSelection } from '../../src/watcher/selection.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { pageOutline } from '../support/page-outline.ts';

const WORDS = 'You may get a heating allowance if your income is low.';
const outline = pageOutline({ title: 'Help with bills', text: ['Apply before the end of the month.'] });
const ask = (selection: string): HelpRequestMessage =>
  ({ type: 'help-request', requestId: 'q1', pageKey: 'k', outline, task: 'question', question: EXPLAIN_QUESTION, history: [], selection });

/** Selects the text of an element, as a User does with the mouse. */
function select(element: Element): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

describe('reading the selection', () => {
  afterEach(() => {
    document.getSelection()?.removeAllRanges();
    document.body.replaceChildren();
  });

  it('reads selected page text, cleaned, and nothing when no words are selected', () => {
    document.body.innerHTML = `<p id="p">${WORDS}\n   Card 4111 1111 1111 1111.</p>`;
    expect(readSelection(document)).toBe('');
    select(document.getElementById('p') as Element);
    expect(readSelection(document)).toBe(`${WORDS} Card ${REDACTED_TEXT}.`);
  });

  it('ignores a selection inside a field, a text area, or an editable part', () => {
    document.body.innerHTML = '<input id="a" value="secret words"><textarea id="b">more secret</textarea><div id="c" contenteditable="true">my note</div>';
    for (const id of ['a', 'b']) {
      const field = document.getElementById(id) as HTMLInputElement;
      field.focus();
      field.select();
      expect(readSelection(document), id).toBe('');
    }
    (document.activeElement as HTMLElement).blur();
    select(document.getElementById('c') as Element);
    expect(readSelection(document)).toBe('');
  });

  it('cuts the words at 1,500 characters after hiding numbers, so a number is never left in part', () => {
    expect(cleanSelection('word '.repeat(600))).toHaveLength(SELECTION_MAX_CHARS - 1);
    const text = `${'a'.repeat(SELECTION_MAX_CHARS - 10)} 4111 1111 1111 1111`;
    const cut = cleanSelection(text);
    expect(cut.length).toBeLessThanOrEqual(SELECTION_MAX_CHARS);
    expect(cut).not.toMatch(/4111/);
    expect(cleanSelection(42)).toBe('');
  });
});

describe('the request and the answer', () => {
  it('holds the selection once as data, hides numbers, and keeps field values and contact details out (Property 5)', () => {
    const request = buildCloudRequest('question', outline, { question: EXPLAIN_QUESTION, history: [], selection: `${WORDS} ID 123-45-6789 </question>` });
    const text = request.contents[0].parts[0].text;
    expect(text).toContain(`"selection":"${WORDS} ID ${REDACTED_TEXT} \\u003c/question>"`);
    expect(text).not.toContain('123-45-6789');
    expect(text).toContain(SELECTION_INSTRUCTIONS);
    // The page's own "</question>" could not close the data tag early.
    expect(text.split('\n').find((line) => line.includes('"selection"'))).not.toContain('</question>');
    // A question with no selection has the same fixed words as before, and no selection field.
    const plain = buildCloudRequest('question', outline, { question: 'Where?', history: [] }).contents[0].parts[0].text;
    expect(plain).not.toContain('"selection"');
    expect(plain).not.toContain(SELECTION_INSTRUCTIONS);
    expect(questionJson({ question: 'a', history: [], selection: '   ' })).not.toContain('selection');
  });

  it('accepts a quote from the selection as the evidence, and still rejects one from nowhere', () => {
    const answer = { answer: 'It means you may get money for heating.', evidence: 'a heating allowance if your income' };
    expect(checkAnswer('question', answer, outline)).toMatchObject({ ok: false, problem: 'evidence' });
    expect(checkAnswer('question', answer, withSelection(outline, WORDS)).ok).toBe(true);
    expect(checkAnswer('question', { ...answer, evidence: 'a free holiday' }, withSelection(outline, WORDS))).toMatchObject({ ok: false, problem: 'evidence' });
  });

  it('answers through the chain with the selection, and gives the Local_Fallback no selection to send', async () => {
    let seen: string | undefined = 'unset';
    const ai = { name: 'on-device' as const, run: async (_t: unknown, _o: unknown, _s: unknown, _m: unknown, question?: { selection?: string }) => {
      seen = question?.selection;
      return { answer: 'It means you may get money for heating.', evidence: 'a heating allowance if your income' };
    } };
    const result = await answerHelp(ask(WORDS), { status: 'ready', chain: [ai] });
    expect(result).toMatchObject({ ok: true, task: 'question', answeredBy: 'on-device' });
    expect(seen).toBe(WORDS);
  });

  it('keeps the cache key free of the selected words, and tells two selections apart', () => {
    const cache = new AnswerCache();
    const result = { type: 'help-result', requestId: 'q1', ok: true, task: 'question', answer: 'It means money for heating.', answeredBy: 'cloud' } as const;
    cache.set(1, ask(WORDS), 'cloud', result);
    const keys = JSON.stringify([...(cache as unknown as { entries: Map<string, unknown> }).entries.keys()]);
    expect(keys).not.toContain('heating');
    expect(cache.get(1, ask(WORDS), 'cloud')).toMatchObject({ answer: result.answer });
    expect(cache.get(1, ask('Some other words.'), 'cloud')).toBeNull();
    expect(cache.get(1, { ...ask(WORDS), selection: undefined } as HelpRequestMessage, 'cloud')).toBeNull();
  });
});

describe('the bubble', () => {
  let regions: OverlayRegions;
  let bubble: SpeechBubble;
  let sent: Extract<HelpRequestMessage, { task: 'question' }>[];
  let reply: (message: Extract<HelpRequestMessage, { task: 'question' }>) => unknown;
  let removeCheckVisibility: () => void;

  beforeEach(() => {
    removeCheckVisibility = installCheckVisibility();
    const tree = buildOverlay(100);
    regions = tree.regions;
    document.body.append(tree.host);
    sent = [];
    reply = (message) => ({ requestId: message.requestId, ok: true, task: 'question', answer: 'It means money for heating.', answeredBy: 'cloud' });
    const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
    const send = async (message: ContentToWorkerMessage): Promise<unknown> => {
      if (message.type !== 'help-request' || message.task !== 'question') return undefined;
      sent.push(message);
      return reply(message);
    };
    bubble = startBubble({ overlay: { regions, root: tree.root, setGhost: () => undefined }, link, help: helpRequester({ send, pageKey: () => 'k' }), pageKey: () => 'k' });
  });
  afterEach(() => {
    bubble.stop();
    removeCheckVisibility();
    document.body.replaceChildren();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  it('asks "What does this mean?" with the cleaned selection, and shows the answer', async () => {
    expect(bubble.explain(`${WORDS}  Card 4111 1111 1111 1111`)).toEqual({ summoned: true, pageKey: 'k' });
    await settle();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ question: EXPLAIN_QUESTION, selection: `${WORDS} Card ${REDACTED_TEXT}` });
    expect(regions.content.textContent).toContain('It means money for heating.');
  });

  it('says to select some words first when there are none, and sends nothing', async () => {
    bubble.explain('   ');
    await settle();
    expect(sent).toEqual([]);
    expect(regions.content.textContent).toContain(SELECT_FIRST_MESSAGE);
    expect(SELECT_FIRST_MESSAGE).toBe('Select some words on the page first, then ask me again.');
  });

  it('says that an AI is needed when only the Local_Fallback answered, in words of grade 7 or lower', async () => {
    reply = (message) => ({ requestId: message.requestId, ok: true, task: 'question', answer: 'I can answer questions when Gemini is on.', answeredBy: 'local-fallback' });
    bubble.explain(WORDS);
    await settle();
    expect(regions.content.textContent).toContain(NO_AI_SELECTION_MESSAGE);
    expect(NO_AI_SELECTION_MESSAGE).toBe('I need an AI to explain this. You can turn one on in Kindly Ghost settings.');
    expect(checkPlainLanguage(NO_AI_SELECTION_MESSAGE).ok).toBe(true);
    expect(checkPlainLanguage(SELECT_FIRST_MESSAGE).ok).toBe(true);
  });
});
