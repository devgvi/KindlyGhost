// @vitest-environment jsdom
// Checks the fixes from the third evidence run (task 23.9): a long quote that is in the outline
// passes, a quote that looks like the outline's own data gets the retry, a question answer a bit
// too hard is kept with the "kept" note up to AI_GRADE_LIMIT_QUESTION, a slow Gemini says so
// plainly and keeps the question in the box, and the Local_Fallback's sentence about turning an
// AI on shows only with no AI. The providers are stand-ins; no model is called.
// Criteria: 4.3, 4.6, 5.11, 7.14.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAnswer } from '../../src/helper/answers.ts';
import { cloudError } from '../../src/helper/cloud-problem.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import type { ModelProvider, QuestionInput } from '../../src/helper/provider.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { runChain } from '../../src/helper/run-chain.ts';
import { CANT_FIND, FALLBACK_QUESTION } from '../../src/helper/text.ts';
import type { ContentToWorkerMessage, HelpRequestMessage } from '../../src/shared/messages.ts';
import { answeredByText } from '../../src/ui/answered-by.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { ANSWER_NOTE_TEXT, BUTTON_LABELS, QUESTION_BUSY_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

/** An 18-word title, as on the BBC page in the run. */
const TITLE = 'Latest news from across the country and the world with live updates on politics business health and weather';
const outline = pageOutline({
  domain: 'www.bbc.co.uk',
  title: TITLE,
  forms: [{ selector: '#f', fields: [outlineField('#email', 'Email', { required: true })], buttons: [] }],
  buttons: [{ selector: '#start', label: 'Start now' }],
});
const noRequired = pageOutline({ title: 'News', text: ['Read the news.'] });

/** A provider with no rewrite, which gives each answer in turn and notes each question input. */
function answers(...replies: unknown[]): ModelProvider & { inputs: (QuestionInput | undefined)[] } {
  const inputs: (QuestionInput | undefined)[] = [];
  return { name: 'cloud', inputs, run: vi.fn(async (_task, _outline, _signal, _onModel, question?: QuestionInput) => (inputs.push(question), replies[inputs.length - 1])) };
}
const failing = (name: ModelProvider['name'], error: Error): ModelProvider => ({ name, run: () => Promise.reject(error) });
const ask: HelpRequestMessage = { type: 'help-request', requestId: 'q', pageKey: 'k', outline, task: 'question', question: 'What is this page for?', history: [] };

describe('the evidence check', () => {
  it('accepts an 18-word quote that is in the outline whole', () => {
    expect(TITLE.split(' ')).toHaveLength(18);
    expect(checkAnswer('question', { answer: 'This page gives the latest news.', evidence: TITLE }, outline).ok).toBe(true);
  });

  it('turns down a long quote whose first 12 words are not in the outline', () => {
    const madeUp = 'You can read all of the latest news here for free with no account needed at all';
    expect(checkAnswer('question', { answer: 'This page gives the latest news.', evidence: madeUp }, outline)).toEqual({ ok: false, problem: 'evidence' });
  });

  it('turns down a quote that looks like outline data and retries it, and allows an empty quote for nothing to fill in only with no required field', async () => {
    const json = { answer: 'You must fill in "Email".', evidence: '"required":false' };
    expect(checkAnswer('question', json, outline)).toEqual({ ok: false, problem: 'evidence' });
    const cloud = answers(json, { answer: 'You must fill in "Email".', evidence: 'Email' });
    expect(await runChain('question', outline, [cloud], Date.now() + 10_000)).toMatchObject({ answer: { evidence: 'Email' }, provider: 'cloud' });
    expect(cloud.inputs.map((input) => input?.retry)).toEqual([undefined, 'evidence']);
    const nothing = { answer: 'Nothing needs filling in on this page.', evidence: '' };
    expect(checkAnswer('question', nothing, noRequired).ok).toBe(true);
    expect(checkAnswer('question', nothing, outline)).toEqual({ ok: false, problem: 'evidence' });
  });

  it('skips the retry when less than 6 seconds are left', async () => {
    const late = answers({ answer: 'You can pay by card.', evidence: 'Pay by card' });
    expect(await runChain('question', outline, [late], Date.now() + 5_000)).toMatchObject({ answer: { answer: CANT_FIND }, unchecked: true });
    expect(late.inputs).toHaveLength(1);
  });
});

describe('the reading grade of a question answer', () => {
  it('keeps a grade-11 answer with the "kept" note', async () => {
    const hard = { answer: 'Press "Start now" to begin your passport renewal application process online today.', evidence: 'Start now' };
    expect(await runChain('question', outline, [answers(hard)], Date.now() + 10_000)).toMatchObject({ answer: { answer: hard.answer }, note: 'kept', hardGrade: 'kept' });
    const result = await answerHelp(ask, { status: 'cannot run', chain: [answers(hard), localFallback] });
    expect(result).toMatchObject({ ok: true, answer: hard.answer, answeredBy: 'cloud', answerNote: 'kept' });
    expect(answeredByText('cloud', undefined, 'kept')).toContain(ANSWER_NOTE_TEXT.kept.cloud);
  });

  it('says it can not find it for a grade-14 answer, with no error', async () => {
    const tooHard = { answer: 'Press "Start now" to begin your international passport renewal application.', evidence: 'Start now' };
    const onError = vi.fn();
    expect(await runChain('question', outline, [answers(tooHard)], Date.now() + 10_000, onError)).toEqual({ answer: { answer: CANT_FIND, evidence: '' }, provider: 'cloud', hardGrade: 'too-hard' });
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('a question that no AI answered', () => {
  it('shows the turn-an-AI-on sentence only when no AI is in the chain', async () => {
    const slow = await answerHelp(ask, { status: 'cannot run', chain: [failing('cloud', cloudError('Timeout', { kind: 'timeout' })), localFallback] });
    expect(slow).toMatchObject({ ok: false, slow: true });
    const busy = await answerHelp(ask, { status: 'cannot run', chain: [failing('cloud', cloudError('Busy', { kind: 'http', code: 503 })), localFallback] });
    expect(busy).toMatchObject({ ok: false, slow: true });
    const onDevice = await answerHelp(ask, { status: 'ready', chain: [failing('on-device', new Error('Down')), localFallback] });
    expect(onDevice).toEqual({ type: 'help-result', requestId: 'q', ok: false });
    expect(await answerHelp(ask, { status: 'cannot run', chain: [localFallback] })).toMatchObject({ ok: true, answer: FALLBACK_QUESTION });
  });

  describe('in the bubble', () => {
    let stop: (() => void) | undefined;
    afterEach(() => {
      stop?.();
      document.body.replaceChildren();
    });

    it('says Gemini is slow, with no error code, and keeps the question for one press of Send', async () => {
      const removeCheckVisibility = installCheckVisibility();
      const tree = buildOverlay(100);
      document.body.append(tree.host);
      const sent: string[] = [];
      const send = async (message: ContentToWorkerMessage): Promise<unknown> => {
        if (message.type !== 'help-request') return undefined;
        if (message.task === 'summary') return { requestId: message.requestId, ok: true, task: 'summary', summary: { text: 'This page is for news.' } };
        if (message.task !== 'question') return undefined;
        sent.push(message.question);
        return { requestId: message.requestId, ok: false, slow: true, cloudProblem: { kind: 'timeout' } };
      };
      const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
      const bubble = startBubble({
        overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined },
        link,
        help: helpRequester({ send, pageKey: () => 'k' }),
        pageKey: () => 'k',
        onHelpOutcome: (outcome) => {
          if (typeof outcome === 'object' && outcome.task === 'summary') bubble.show({ kind: 'summary', text: outcome.summary.text });
        },
      });
      stop = () => {
        bubble.stop();
        removeCheckVisibility();
      };
      const settle = async (): Promise<void> => {
        for (let i = 0; i < 5; i++) await Promise.resolve();
      };
      const input = (): HTMLInputElement => tree.regions.content.querySelector('input') as HTMLInputElement;
      bubble.summon('toolbar');
      await settle();
      input().value = 'Where is the weather?';
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
      await settle();
      expect(bubble.state).toMatchObject({ kind: 'notice', text: QUESTION_BUSY_MESSAGE, question: 'Where is the weather?' });
      expect(tree.regions.content.textContent).not.toMatch(/\d{3}|error/i);
      expect(input().value).toBe('Where is the weather?');
      const sendButton = [...tree.regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.send);
      sendButton?.click();
      await settle();
      expect(sent).toEqual(['Where is the weather?', 'Where is the weather?']);
    });
  });
});
