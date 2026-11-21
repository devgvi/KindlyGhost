// @vitest-environment jsdom
// Checks that the User can ask a question during the steps and go back to them (task 24.9):
// the real Speech_Bubble, Show_Me_Mode, and help requester, with a fake service worker.
// Criteria: 4.1, 5.1, 5.3, 5.9.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import type { GuidanceStep } from '../../src/shared/types.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { startShowMe, type ShowMe } from '../../src/ui/show-me.ts';
import { ASK_LABEL, BUTTON_LABELS, backToLabel } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const pageKey = 'http://localhost:3000/mail';
const STEPS: GuidanceStep[] = [
  { selector: '#name', instruction: 'Type your name in the "Name" box.', fieldKind: null },
  { selector: '#go', instruction: 'Click "Go".', fieldKind: null },
];
let regions: OverlayRegions;
let bubble: SpeechBubble;
let showMe: ShowMe;
let sent: ContentToWorkerMessage[];
let replies: object[];
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => removeCheckVisibility());

beforeEach(() => {
  document.body.innerHTML = '<label>Name <input id="name"></label><button id="go">Go</button><a id="join" href="#">Join</a>';
  const tree = buildOverlay(100);
  regions = tree.regions;
  document.body.append(tree.host);
  sent = [];
  replies = [];
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const send = (message: ContentToWorkerMessage): Promise<unknown> => {
    sent.push(message);
    const reply = replies.shift();
    const requestId = message.type === 'help-request' ? message.requestId : '';
    return reply === undefined ? Promise.reject(new Error('offline')) : Promise.resolve({ requestId, ok: true, ...reply });
  };
  const help = helpRequester({ send, pageKey: () => pageKey });
  const overlay = { regions, reducedMotion: true, setGhost: () => undefined };
  bubble = startBubble({
    overlay,
    link,
    help,
    pageKey: () => pageKey,
    onHelpOutcome: (outcome) => showMe.showSummary(outcome),
    onNextStep: () => showMe.next(),
    onShow: (state) => showMe.bubbleChanged(state),
    onAnswerTarget: (target, state) => showMe.pointAt(target, state),
    onPauseSteps: () => showMe.pause(),
    onResumeSteps: () => showMe.resume(),
    onAskSomeone: () => undefined,
  });
  showMe = startShowMe({ overlay, bubble, help });
});

afterEach(() => bubble.stop());

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const texts = (): string[] => [...regions.content.querySelectorAll('p')].map((node) => node.textContent ?? '');
const buttons = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
const press = (label: string): void => {
  const node = [...regions.content.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  if (node === undefined) throw new Error(`no ${label} button`);
  node.click();
};

async function startSteps(): Promise<void> {
  replies.push({ task: 'summary', summary: { text: 'This page asks for your name.' } }, { task: 'steps', steps: STEPS });
  bubble.summon('toolbar');
  await settle();
  press(BUTTON_LABELS.next);
  await settle();
}

async function ask(question: string, reply: object): Promise<void> {
  replies.push({ task: 'question', ...reply });
  const input = regions.content.querySelector('input') as HTMLInputElement;
  input.value = question;
  press(BUTTON_LABELS.send);
  await settle();
}

const back = (index: number): string => backToLabel(STEPS[index]?.instruction ?? '');

it('shows the "Ask the Ghost" box and "Ask someone I trust" first on a step, then Next step, Stop, and Close', async () => {
  await startSteps();
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);
  expect(regions.content.querySelector('label')?.textContent).toBe(ASK_LABEL);
});

it('pauses the steps while the answer shows, with no step Spotlight unless the answer has its own', async () => {
  await startSteps();
  expect(regions.spotlight.hidden).toBe(false);
  await ask('Can I create an account here?', { answer: 'Yes. You can join on this page.' });
  expect([texts()[0], showMe.active, regions.spotlight.hidden]).toEqual(['Yes. You can join on this page.', true, true]);
  expect(buttons()).toContain(back(0));
  await ask('Where do I join?', { answer: 'Press "Join".', target: { selector: '#join', label: 'Join' } });
  expect([showMe.active, regions.spotlight.hidden]).toEqual([true, false]);
});

it('goes back to the same step with its Spotlight, and puts focus on "Next step"', async () => {
  await startSteps();
  press(BUTTON_LABELS.next);                     // the second step
  await ask('Where do I join?', { answer: 'Press "Join".', target: { selector: '#join', label: 'Join' } });
  press(back(1));
  expect(texts()).toEqual([STEPS[1]?.instruction]);
  expect([showMe.active, regions.spotlight.hidden]).toEqual([true, false]);
  const root = regions.content.getRootNode() as ShadowRoot;
  expect(root.activeElement?.textContent).toBe(BUTTON_LABELS.next);
  press(BUTTON_LABELS.next);                     // the cursor goes on from the same place
  expect(showMe.active).toBe(false);
  expect(checkPlainLanguage(back(1)).ok).toBe(true);
});

it('skips a step that the User finished while the answer showed', async () => {
  await startSteps();
  await ask('Can I create an account here?', { answer: 'Yes. You can join on this page.' });
  const field = document.getElementById('name') as HTMLInputElement;
  field.value = 'Ada';
  dispatchTrusted(field, new Event('change', { bubbles: true }));
  expect(texts()[0]).toBe('Yes. You can join on this page.');   // the answer stays
  press(back(0));
  expect(texts()).toEqual([STEPS[1]?.instruction]);
});

it('ends the answer and the steps on Close and on Esc', async () => {
  await startSteps();
  await ask('Can I create an account here?', { answer: 'Yes. You can join on this page.', target: { selector: '#join', label: 'Join' } });
  press(BUTTON_LABELS.close);
  expect([bubble.state, showMe.active, regions.spotlight.hidden]).toEqual([null, false, true]);
  await startSteps();
  await ask('Can I create an account here?', { answer: 'Yes. You can join on this page.' });
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect([bubble.state, showMe.active, regions.spotlight.hidden]).toEqual([null, false, true]);
});

it('keeps the question history across the steps and answers until the bubble closes', async () => {
  await startSteps();
  await ask('Can I create an account here?', { answer: 'Yes. You can join on this page.' });
  press(back(0));
  await ask('Is it free?', { answer: 'I do not know.' });
  const asked = sent.filter((message) => message.type === 'help-request' && message.task === 'question');
  expect(asked.at(-1)).toMatchObject({ history: [{ question: 'Can I create an account here?', answer: 'Yes. You can join on this page.' }] });
  expect(bubble.history.map((turn) => turn.question)).toEqual(['Can I create an account here?', 'Is it free?']);
  press(BUTTON_LABELS.close);
  expect(bubble.history).toEqual([]);
});
