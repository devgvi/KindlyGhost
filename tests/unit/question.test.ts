// @vitest-environment jsdom
// Checks typed questions (task 23.1): grounding of the answer's target, the Local_Fallback's
// answer, the redaction and history in the request, and the bubble's "Ask the Ghost" box.
// Criteria: 4.1, 5.11, 5.15, 6.2, 7.5.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkAnswer } from '../../src/helper/answers.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { FALLBACK_QUESTION } from '../../src/helper/text.ts';
import { QUESTION_MAX_CHARS, REDACTED_TEXT, SAFETY_NOTES } from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage, HelpRequestMessage } from '../../src/shared/messages.ts';
import { cleanQuestion } from '../../src/shared/redact.ts';
import { answerText, startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { startShowMe } from '../../src/ui/show-me.ts';
import { ASK_LABEL, BUTTON_LABELS, MARKED_ON_PAGE, lookForLabel } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  title: 'Pay',
  forms: [{ selector: '#pay', fields: [outlineField('#card', 'Card number', { kind: 'payment' })], buttons: [{ selector: '#go', label: 'Pay now', submit: true }] }],
  dialogs: [{ selector: '#cookies', text: 'We use cookies.', cookie: true, buttons: [] }],
});

const ask = (history: { question: string; answer: string }[] = []): HelpRequestMessage =>
  ({ type: 'help-request', requestId: 'q1', pageKey: 'k', outline, task: 'question', question: 'Where do I pay?', history });

const answering = (answer: unknown) => ({ name: 'on-device' as const, run: async () => answer });

describe('the Helper side', () => {
  it('drops a target that is not an outline selector, and keeps one that is, with its label and Safety_Note (5.11)', async () => {
    const stray = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'Press the button.', target: '#nowhere', evidence: 'Pay now' })] });
    expect(stray).toMatchObject({ ok: true, task: 'question', answer: 'Press the button.' });
    expect('target' in stray).toBe(false);
    const card = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'Type it in the box.', target: '#card', evidence: 'Card number' })] });
    expect(card).toMatchObject({ target: { selector: '#card', label: 'Card number', safetyNote: SAFETY_NOTES.payment } });
    const dialog = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'Read the cookie message.', target: '#cookies', evidence: 'We use cookies.' })] });
    expect(dialog).toMatchObject({ target: { selector: '#cookies', label: '' } });
  });

  it('answers with the Local_Fallback text, which passes the answer checks (7.11)', async () => {
    const result = await answerHelp(ask(), { status: 'cannot run', chain: [localFallback] });
    expect(result).toMatchObject({ ok: true, task: 'question', answer: FALLBACK_QUESTION, answeredBy: 'local-fallback' });
    expect(FALLBACK_QUESTION).toBe('I can answer questions when Gemini or the AI on this computer is on. You can turn one on in Kindly Ghost settings.');
    expect(checkAnswer('question', { answer: FALLBACK_QUESTION, evidence: '' }, outline).ok).toBe(true);
  });

  it('rejects an answer with more than 3 sentences', () => {
    expect(checkAnswer('question', { answer: 'One. Two. Three. Four.', evidence: 'Pay now' }, outline)).toMatchObject({ ok: false, problem: 'sentence-count' });
  });

  it('cleans a question: trimmed, numbers hidden, and at most QUESTION_MAX_CHARS long (6.2)', () => {
    expect(cleanQuestion('  My card is 4111 1111 1111 1111.  ')).toBe(`My card is ${REDACTED_TEXT}.`);
    expect(cleanQuestion('a'.repeat(400))).toHaveLength(QUESTION_MAX_CHARS);
  });

  it('names the target label only when the answer does not', () => {
    expect(answerText('Press "Pay now".', { selector: '#go', label: 'Pay now' })).toBe('Press "Pay now".');
    expect(answerText('Press the button.', { selector: '#go', label: 'Pay now' })).toBe(`Press the button. ${lookForLabel('Pay now')}`);
    expect(answerText('Read the message.', { selector: '#c', label: '' })).toBe(`Read the message. ${MARKED_ON_PAGE}`);
  });
});

describe('the "Ask the Ghost" box', () => {
  let regions: OverlayRegions;
  let root: ShadowRoot;
  let bubble: SpeechBubble;
  let sent: Extract<HelpRequestMessage, { task: 'question' }>[];
  let removeCheckVisibility: () => void;

  beforeEach(() => {
    removeCheckVisibility = installCheckVisibility();
    document.body.innerHTML = '<button id="go">Pay now</button>';
    const tree = buildOverlay(100);
    regions = tree.regions;
    root = tree.root;
    document.body.append(tree.host);
    sent = [];
    const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
    const send = async (message: ContentToWorkerMessage): Promise<unknown> => {
      if (message.type !== 'help-request') return undefined;
      if (message.task === 'summary') return { requestId: message.requestId, ok: true, task: 'summary', summary: { text: 'This page is for paying.' } };
      if (message.task !== 'question') return undefined;
      sent.push(message);
      return { requestId: message.requestId, ok: true, task: 'question', answer: `Answer ${sent.length}.`, target: { selector: '#go', label: 'Pay now' }, answeredBy: 'cloud' };
    };
    const help = helpRequester({ send, pageKey: () => 'k' });
    bubble = startBubble({
      overlay: { regions, root, setGhost: () => undefined },
      link,
      help,
      pageKey: () => 'k',
      onHelpOutcome: (outcome) => {
        if (typeof outcome === 'object' && outcome.task === 'summary') bubble.show({ kind: 'summary', text: outcome.summary.text });
      },
    });
  });
  afterEach(() => {
    bubble.stop();
    removeCheckVisibility();
    document.body.replaceChildren();
  });

  const input = (): HTMLInputElement => regions.content.querySelector('input') as HTMLInputElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  async function askByEnter(text: string): Promise<void> {
    const box = input();
    box.focus();
    box.value = text;
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
    await settle();
  }

  it('shows a labelled box and a Send button in a Summon bubble, and Enter sends with focus back on the box after the answer', async () => {
    bubble.summon('toolbar');
    await settle();
    expect(bubble.state?.kind).toBe('summary');
    expect(input().labels?.[0]?.textContent).toBe(ASK_LABEL);
    expect([...regions.content.querySelectorAll('button')].map((node) => node.textContent)).toContain(BUTTON_LABELS.send);
    await askByEnter('  Where is 4111 1111 1111 1111?  ');
    expect(sent[0]).toMatchObject({ question: `Where is ${REDACTED_TEXT}?`, history: [] });
    expect(bubble.state).toMatchObject({ kind: 'answer', text: `Answer 1. ${lookForLabel('Pay now')}`, answeredBy: 'cloud' });
    expect(root.activeElement).toBe(input());
    // An empty question sends nothing.
    await askByEnter('   ');
    expect(sent).toHaveLength(1);
  });

  it('sends at most the last 3 turns, and forgets them when the bubble closes', async () => {
    bubble.summon('toolbar');
    await settle();
    for (const n of [1, 2, 3, 4, 5]) await askByEnter(`Question ${n}?`);
    expect(sent[4]?.history.map((turn) => turn.question)).toEqual(['Question 2?', 'Question 3?', 'Question 4?']);
    expect(bubble.history).toHaveLength(3);
    const close = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.close);
    close?.click();
    expect(bubble.state).toBeNull();
    expect(bubble.history).toEqual([]);
    bubble.summon('toolbar');
    await settle();
    await askByEnter('Again?');
    expect(sent.at(-1)?.history).toEqual([]);
  });

  it('draws the Spotlight on the grounded target while the answer shows, and removes it on close (5.2)', () => {
    const showMe = startShowMe({ overlay: { regions, setGhost: () => undefined, reducedMotion: true }, bubble, help: helpRequester({ send: async () => undefined, pageKey: () => 'k' }) });
    const state = { kind: 'answer' as const, text: 'Press "Pay now".' };
    bubble.show(state);
    showMe.pointAt({ selector: '#go', label: 'Pay now' }, state);
    expect(regions.spotlight.hidden).toBe(false);
    showMe.bubbleChanged(null);
    expect(regions.spotlight.hidden).toBe(true);
    // A target that matches no element draws nothing.
    bubble.show(state);
    showMe.pointAt({ selector: '#nowhere', label: 'Pay now' }, state);
    expect(regions.spotlight.hidden).toBe(true);
  });

  it('is not shown in an Unsolicited_Offer', () => {
    bubble.showOffer();
    expect(input()).toBeNull();
  });
});
