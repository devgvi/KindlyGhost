// @vitest-environment jsdom
// Checks that every help bubble shows both kinds of help, and the "Back to:" label (task 24.10).
// Criteria: 9.1, 9.2, 4.1, 5.3, 14.2, 14.3.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { startBubble, type BubbleState, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { ASK_LABEL, BUTTON_LABELS, backToLabel } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

const INSTRUCTION = 'Type your email address in the "Email" box on this page.';
let regions: OverlayRegions;
let bubble: SpeechBubble;
let asked: number;
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => removeCheckVisibility());

beforeEach(() => {
  document.body.innerHTML = '';
  const tree = buildOverlay(100);
  regions = tree.regions;
  document.body.append(tree.host);
  asked = 0;
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const send = async (message: ContentToWorkerMessage): Promise<unknown> => {
    if (message.type !== 'help-request' || message.task !== 'question') return undefined;
    asked += 1;
    return { requestId: message.requestId, ok: true, task: 'question', answer: 'Yes, you can.' };
  };
  bubble = startBubble({
    overlay: { regions, root: tree.root, setGhost: () => undefined },
    link,
    help: helpRequester({ send, pageKey: () => 'k' }),
    pageKey: () => 'k',
    onAskSomeone: () => undefined,
    onResumeSteps: () => undefined,
    voice: { listen: () => new Promise(() => undefined), stop: () => undefined, cancel: () => undefined },
    settings: { voiceOutput: false, summonShortcut: '', talkToMe: true, modelLocation: 'cloud' },
  });
});
afterEach(() => bubble.stop());

const buttons = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
const STEP: BubbleState = { kind: 'step', step: { selector: '#e', instruction: INSTRUCTION, fieldKind: null } };
const HELP_BUBBLES: [string, BubbleState][] = [
  ['summary', { kind: 'summary', text: 'This page asks for your email address.' }],
  ['step', STEP],
  ['answer', { kind: 'answer', text: 'Yes, you can.' }],
  ['notice', { kind: 'notice', text: 'I could not read this page.', tryAgain: true }],
  ['no-step notice', { kind: 'notice', text: 'I found no steps here.', tryAgain: false }],
];

describe('both kinds of help', () => {
  it.each(HELP_BUBBLES)('shows the question box and "Ask someone I trust" on a %s bubble', (_name, state) => {
    bubble.show(state);
    expect(regions.content.querySelector('label')?.textContent).toBe(ASK_LABEL);
    expect(buttons()).toContain(BUTTON_LABELS.send);
    expect(buttons()).toContain(BUTTON_LABELS.askSomeone);
  });

  it('shows both after a Summon, once its summary is shown', () => {
    bubble.summon('toolbar');
    bubble.show({ kind: 'summary', text: 'This page asks for your email address.' });
    expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.talk, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.close]);
  });

  it('shows neither on the offer or the Message_Preview', () => {
    bubble.showOffer();
    expect(regions.content.querySelector('input')).toBeNull();
    expect(buttons()).toEqual([BUTTON_LABELS.accept, BUTTON_LABELS.dismiss]);
    bubble.show({ kind: 'message-preview', message: 'I am on example.com. Is it OK to go on?' });
    expect(regions.content.querySelector('input')).toBeNull();
    expect(buttons()).not.toContain(BUTTON_LABELS.askSomeone);
  });

  it('puts the box, Send, and the microphone in one row, then "Ask someone I trust" with the step buttons (task 24.10, 26.1)', () => {
    bubble.show(STEP);
    const row = regions.content.querySelector('.ask-row') as HTMLElement;
    expect([...row.querySelectorAll('input, button')].map((node) => node.textContent || node.tagName)).toEqual(['INPUT', BUTTON_LABELS.send, BUTTON_LABELS.talk]);
    const actions = regions.content.querySelector('.actions') as HTMLElement;
    expect([...actions.querySelectorAll('button')].map((node) => node.textContent)).toEqual([BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);
    expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.talk, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);
  });

  it('keeps the text in a main part before a lower part with the question group and the buttons (task 26.1)', () => {
    bubble.show(STEP);
    const parts = [...regions.content.children];
    expect(parts.map((part) => part.className)).toEqual(['main', 'lower']);
    expect(parts[0]?.querySelector('p')?.textContent).toBe(INSTRUCTION);
    expect(parts[0]?.querySelector('button, input')).toBeNull();
    expect([...(parts[1]?.children ?? [])].map((node) => node.className)).toEqual(['ask', 'actions']);
  });
});

describe('"Back to:"', () => {
  it('uses the whole instruction when it has 8 words or fewer, and 8 words and "…" otherwise', () => {
    expect(backToLabel('Type your email address')).toBe('Back to: Type your email address');
    expect(backToLabel('one two three four five six seven eight')).toBe('Back to: one two three four five six seven eight');
    expect(backToLabel(INSTRUCTION)).toBe('Back to: Type your email address in the "Email" box…');
    expect(checkPlainLanguage(backToLabel(INSTRUCTION)).ok).toBe(true);
  });

  it('shows after a question during a step, with the full instruction as its description', async () => {
    bubble.show(STEP);
    (regions.content.querySelector('input') as HTMLInputElement).value = 'Is it free?';
    (regions.content.querySelector('.ask button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toBe(1);
    const back = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === backToLabel(INSTRUCTION));
    expect(back).toBeDefined();
    const description = back?.getAttribute('aria-describedby') ?? '';
    expect(regions.content.querySelector(`#${description}`)?.textContent).toBe(INSTRUCTION);
  });
});
