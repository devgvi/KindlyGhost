// @vitest-environment jsdom
// Checks the "Is this safe?" button and the safety bubble state (task 27.4, part 2; 6.4, 8.9, 8.10,
// 9.1, 14.2, 14.4). The help requester is the real one, with a send() that the test answers.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { SLOW_WAIT_MS } from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { caregiverMessage } from '../../src/ui/caregiver-message.ts';
import { startBubble, safetyMessageConcern, shownText, type BubbleState, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { startWarningCards } from '../../src/ui/warning-card.ts';
import { BUTTON_LABELS, SAFETY_VERDICT_LINES, SAFETY_WAITING_MESSAGE, SLOW_WAIT_MESSAGE } from '../../src/ui/text.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

const pageKey = 'http://localhost:3000/mail';
let regions: OverlayRegions;
let root: ShadowRoot;
let bubble: SpeechBubble;
let sent: ContentToWorkerMessage[];
let asked: string[];                             // what "Ask someone I trust" was given
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

const REPORT = {
  verdict: 'looks-like-a-scam',
  summary: "Don't pay. Close this page and ask someone you trust.",
  signs: [{ sign: 'It asks for gift cards.', quote: 'pay with gift cards' }, { sign: 'It sets a short deadline.', quote: 'in 24 hours' }],
} as const;

/** The safety request that the bubble sent last, and a way to answer it. */
function lastSafety(): { requestId: string } {
  const message = sent.filter((each) => each.type === 'help-request' && each.task === 'safety').at(-1);
  if (message?.type !== 'help-request') throw new Error('No safety request was sent.');
  return { requestId: message.requestId };
}
const answer = async (extra: object = {}): Promise<void> => {
  await vi.waitFor(() => lastSafety());
  const { requestId } = lastSafety();
  resolveReply({ requestId, ok: true, task: 'safety', answeredBy: 'cloud', ...REPORT, ...extra });
  await vi.waitFor(() => expect(bubble.state).toMatchObject({ kind: 'safety', report: expect.anything() as unknown }));
};
let resolveReply: (reply: unknown) => void;

beforeEach(() => {
  document.body.innerHTML = '<input id="name" aria-label="Name"><p>You must pay with gift cards. Your parcel goes back in 24 hours.</p>';
  const tree = buildOverlay(100);
  regions = tree.regions;
  root = tree.root;
  document.body.append(tree.host);
  sent = [];
  asked = [];
  const send = (message: ContentToWorkerMessage): Promise<unknown> => {
    sent.push(message);
    return new Promise((resolve) => {
      resolveReply = resolve;
    });
  };
  const help = helpRequester({ send, pageKey: () => pageKey });
  bubble = startBubble({
    overlay: { regions, setGhost: () => undefined, root },
    link: { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined },
    help,
    pageKey: () => pageKey,
    onAskSomeone: (concern) => asked.push(concern ?? ''),
    isThisSafe: true,
  });
});
afterEach(() => {
  bubble.stop();
  vi.useRealTimers();
});

const buttons = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
const press = (label: string): void => (([...regions.content.querySelectorAll('button')].find((node) => node.textContent === label)) as HTMLButtonElement).click();
const step = { instruction: 'Type your name in the "Name" box.', selector: '#name', label: 'Name', kind: 'text' } as unknown as Extract<BubbleState, { kind: 'step' }>['step'];
const HELP_STATES: BubbleState[] = [
  { kind: 'summary', text: 'This page wants a payment.' },
  { kind: 'step', step },
  { kind: 'answer', text: 'Type it in the box.' },
  { kind: 'notice', text: 'I could not answer that.', tryAgain: false },
  { kind: 'waiting' },
  { kind: 'heard', text: 'Is this a trick', sending: false },
];

it('shows "Is this safe?" on every help bubble, and not on the offer, the preview, or a warning card', () => {
  for (const state of HELP_STATES) {
    bubble.show(state);
    expect(buttons(), state.kind).toContain(BUTTON_LABELS.safe);
  }
  bubble.show({ kind: 'offer' });
  expect(buttons()).not.toContain(BUTTON_LABELS.safe);
  bubble.show({ kind: 'message-preview', message: 'I am on example.com. Is it OK to go on?' });
  expect(buttons()).not.toContain(BUTTON_LABELS.safe);
  const cards = startWarningCards({ regions, summonShortcut: () => '' });
  cards.show({ type: 'tech-support' });
  expect([...regions.warnings.querySelectorAll('button')].map((node) => node.textContent)).not.toContain(BUTTON_LABELS.safe);
});

it('puts "Is this safe?" after the question box, Send, and "Ask someone I trust" after it, before the bubble\'s own buttons', () => {
  bubble.show({ kind: 'summary', text: 'This page wants a payment.' });
  const order = [...regions.content.querySelectorAll('input, button')].map((node) => (node instanceof HTMLInputElement ? 'box' : node.textContent));
  expect(order).toEqual(['box', BUTTON_LABELS.send, BUTTON_LABELS.safe, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.close]);
});

it('shows the waiting message, with "Still working on it." after SLOW_WAIT_MS, then the verdict first in the live region', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  bubble.show({ kind: 'summary', text: 'This page wants a payment.' });
  press(BUTTON_LABELS.safe);
  expect(regions.content.querySelector('p')?.textContent).toBe(SAFETY_WAITING_MESSAGE);
  expect(regions.status.textContent).toBe(SAFETY_WAITING_MESSAGE);
  expect(sent.at(-1)).toMatchObject({ type: 'help-request', task: 'safety', reason: 'help-bubble' });
  await vi.advanceTimersByTimeAsync(SLOW_WAIT_MS);
  expect(regions.status.textContent).toBe(SLOW_WAIT_MESSAGE);
  expect([...regions.content.querySelectorAll('p')].map((node) => node.textContent)).toEqual([SAFETY_WAITING_MESSAGE, SLOW_WAIT_MESSAGE]);
  await answer();
  expect(regions.status.textContent).toBe(`${SAFETY_VERDICT_LINES['looks-like-a-scam']} ${REPORT.summary}`);
  expect(regions.content.querySelector('.verdict')?.textContent).toBe('This looks like a scam.');
  expect(regions.content.querySelector('.answered-by')?.textContent).toMatch(/Gemini/);
  // The help group again, with no second "Is this safe?".
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.askSomeone, BUTTON_LABELS.back, BUTTON_LABELS.close]);
});

it('sets the signs and their quotes with textContent, so page words stay text', async () => {
  bubble.show({ kind: 'summary', text: 'This page wants a payment.' });
  press(BUTTON_LABELS.safe);
  await answer({ signs: [{ sign: 'It asks for gift cards.', quote: '<img src=x onerror=alert(1)>' }] });
  const items = [...regions.content.querySelectorAll('ul.signs > li')];
  expect(items.map((node) => node.textContent)).toEqual(['It asks for gift cards. "<img src=x onerror=alert(1)>"']);
  expect(regions.content.querySelector('img')).toBeNull();
  expect(shownText(bubble.state as BubbleState)).not.toContain('onerror');
});

it('goes Back to the bubble the User came from, with focus on "Is this safe?"', async () => {
  const state: BubbleState = { kind: 'answer', text: 'Type it in the box.' };
  bubble.show(state);
  (regions.content.querySelector('button') as HTMLButtonElement).focus();
  press(BUTTON_LABELS.safe);
  await answer();
  press(BUTTON_LABELS.back);
  expect(bubble.state).toEqual(state);
  expect(root.activeElement?.textContent).toBe(BUTTON_LABELS.safe);
});

it('drops a late result after Close, and after Esc', async () => {
  bubble.show({ kind: 'summary', text: 'This page wants a payment.' });
  press(BUTTON_LABELS.safe);
  await vi.waitFor(() => lastSafety());
  const first = resolveReply;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(bubble.state).toBeNull();
  first({ requestId: lastSafety().requestId, ok: true, task: 'safety', answeredBy: 'cloud', ...REPORT });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(bubble.state).toBeNull();
  expect(regions.content.childElementCount).toBe(0);
});

it('gives "Ask someone I trust" a clear concern for the two risky verdicts, and none for the others', async () => {
  const concerns: [string, string][] = [
    ['be-careful', 'It might not be safe because it asks for gift cards.'],
    ['looks-like-a-scam', 'It looks like it might be a scam because it asks for gift cards.'],
    ['looks-ok', ''],
    ['not-sure', ''],
  ];
  for (const [verdict, concern] of concerns) {
    asked.length = 0;
    bubble.show({ kind: 'summary', text: 'This page wants a payment.' });
    press(BUTTON_LABELS.safe);
    await answer({ verdict });
    press(BUTTON_LABELS.askSomeone);
    expect(asked, verdict).toEqual([concern]);
  }
  // The Caregiver_Message states why the User worries, still as a likelihood and within 3 sentences.
  const concern = safetyMessageConcern({ ...REPORT, verdict: 'looks-like-a-scam' });
  expect(concern).toBe('It looks like it might be a scam because it asks for gift cards.');
  const message = caregiverMessage({ domain: 'parcel-fee.example', kinds: new Set(), concern });
  expect(message).toBe("I'm on parcel-fee.example. It looks like it might be a scam because it asks for gift cards. Is it OK to go on?");
});
