// @vitest-environment jsdom
// Checks that Show_Me_Mode stays on a step while the page shows an error for the step's box
// (task 24.11; criteria 1.3, 4.5, 5.6, 5.7, 6.2). The User's change starts a wait of
// ERROR_SETTLE_MS, and the Ghost never types or clicks. No real AI is called.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ERROR_SETTLE_MS, REDACTED_TEXT } from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage, HelpRequestMessage } from '../../src/shared/messages.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import type { GuidanceStep } from '../../src/shared/types.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { startShowMe, type ShowMe } from '../../src/ui/show-me.ts';
import { ANSWERED_BY_LABELS, BUTTON_LABELS, ERROR_ADVICE, PAGE_ERROR_MAX_CHARS, pageSaysMessage } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const STEPS: GuidanceStep[] = [
  { selector: '#email', instruction: 'Type your email address in the "Email" box.', fieldKind: null },
  { selector: '#password', instruction: 'Type a password in the "Password" box.', fieldKind: 'sensitive' },
];
const TAKEN = 'That email is not available.';
const EXPLANATION = 'Someone already uses that email. Try a different one.';
let regions: OverlayRegions;
let bubble: SpeechBubble;
let showMe: ShowMe;
let questions: HelpRequestMessage[];
let replies: object[];
let aiOn: boolean;
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  document.body.innerHTML =
    '<label>Email <input id="email" aria-describedby="why"></label><p id="why"></p><label>Password <input id="password"></label>';
  const tree = buildOverlay(100);
  regions = tree.regions;
  document.body.append(tree.host);
  questions = [];
  replies = [];
  aiOn = false;
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const send = (message: ContentToWorkerMessage): Promise<unknown> => {
    if (message.type !== 'help-request') return Promise.reject(new Error('offline'));
    if (message.task === 'question') questions.push(message);
    const reply = replies.shift();
    return reply === undefined ? Promise.reject(new Error('offline')) : Promise.resolve({ requestId: message.requestId, ok: true, ...reply });
  };
  const help = helpRequester({ send, pageKey: () => 'http://localhost:3000/sign-up' });
  const overlay = { regions, reducedMotion: true, setGhost: () => undefined };
  bubble = startBubble({
    overlay,
    link,
    help,
    pageKey: () => 'http://localhost:3000/sign-up',
    onHelpOutcome: (outcome) => showMe.showSummary(outcome),
    onNextStep: () => showMe.next(),
    onShow: (state) => showMe.bubbleChanged(state),
    onAskSomeone: () => undefined,
  });
  showMe = startShowMe({ overlay, bubble, help, explainErrors: () => aiOn });
  replies.push({ task: 'summary', summary: { text: 'This page makes an account.' } }, { task: 'steps', steps: STEPS });
  bubble.summon('toolbar');
  await vi.advanceTimersByTimeAsync(0);
  press(BUTTON_LABELS.next);
  await vi.advanceTimersByTimeAsync(0);
});

afterEach(() => {
  bubble.stop();
  vi.useRealTimers();
});

const email = (): HTMLInputElement => document.getElementById('email') as HTMLInputElement;
const texts = (): string[] => [...regions.content.querySelectorAll('p')].map((node) => node.textContent ?? '');
const buttons = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
const press = (label: string): void => {
  [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label)?.click();
};
const wait = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms);
};

function showError(text: string): void {
  email().setAttribute('aria-invalid', 'true');
  (document.getElementById('why') as HTMLElement).textContent = text;
}

function clearError(): void {
  email().removeAttribute('aria-invalid');
  (document.getElementById('why') as HTMLElement).textContent = '';
}

/** The User types in the email box and leaves it. */
function typeEmail(): void {
  email().value = 'ada@example.com';
  dispatchTrusted(email(), new Event('change', { bubbles: true }));
}

it('stays on the step with the quote and the fixed hint when the page already shows an error', async () => {
  showError(TAKEN);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  expect(texts()).toEqual([STEPS[0]?.instruction, pageSaysMessage(TAKEN), ERROR_ADVICE]);
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.askSomeone, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);
  expect(questions).toEqual([]);                  // no AI is on
  expect(checkPlainLanguage(ERROR_ADVICE).ok).toBe(true);
});

it('stays on the step when the page shows the error a moment later', async () => {
  typeEmail();
  await wait(300);
  expect(texts()[0]).toBe(STEPS[0]?.instruction);
  showError(TAKEN);
  await wait(0);
  expect(texts()).toEqual([STEPS[0]?.instruction, pageSaysMessage(TAKEN), ERROR_ADVICE]);
  await wait(ERROR_SETTLE_MS);
  expect(texts()[0]).toBe(STEPS[0]?.instruction);
});

it('hides numbers in the quote and cuts it to about 120 characters', async () => {
  showError(`The card 4111 1111 1111 1111 is not on file. ${'Please read this long message again. '.repeat(8)}`);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  const quote = texts()[1] ?? '';
  expect(quote.startsWith('The page says: "The card ')).toBe(true);
  expect(quote).toContain(REDACTED_TEXT);
  expect(quote).not.toMatch(/4111/);
  expect(quote.endsWith('…"')).toBe(true);
  expect(quote.length).toBeLessThanOrEqual(pageSaysMessage('').length + PAGE_ERROR_MAX_CHARS + 2);
});

it('asks the AI what the error means with the error text and a fresh outline, and shows its answer under the quote', async () => {
  aiOn = true;
  replies.push({ task: 'question', answer: EXPLANATION, answeredBy: 'cloud' });
  showError(TAKEN);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  await wait(0);
  expect(questions).toHaveLength(1);
  const [asked] = questions;
  expect(asked?.task === 'question' && asked.question).toBe(
    `The page shows this message next to the box: "${TAKEN}". What does it mean, and what can I do?`,
  );
  expect(asked?.outline.formErrors).toEqual([TAKEN]);
  expect(texts()).toEqual([STEPS[0]?.instruction, pageSaysMessage(TAKEN), EXPLANATION, ANSWERED_BY_LABELS.cloud]);
});

it('keeps the fixed hint when the AI gives no answer', async () => {
  aiOn = true;
  showError(TAKEN);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  await wait(0);
  expect(questions).toHaveLength(1);
  expect(texts()).toEqual([STEPS[0]?.instruction, pageSaysMessage(TAKEN), ERROR_ADVICE]);
});

it('moves on once the User changes the field and the error is gone after the wait', async () => {
  showError(TAKEN);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  expect(texts()[0]).toBe(STEPS[0]?.instruction);
  clearError();
  email().value = 'ada.l@example.com';
  dispatchTrusted(email(), new Event('change', { bubbles: true }));
  await wait(ERROR_SETTLE_MS - 1);
  expect(texts()[0]).toBe(STEPS[0]?.instruction);
  await wait(1);
  expect(texts()[0]).toBe(STEPS[1]?.instruction);
});

it('asks about the same error text once, and again when the text changes', async () => {
  aiOn = true;
  replies.push({ task: 'question', answer: EXPLANATION, answeredBy: 'cloud' }, { task: 'question', answer: 'Use at least 8 letters.', answeredBy: 'cloud' });
  showError(TAKEN);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  await wait(0);
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  await wait(0);
  expect(questions).toHaveLength(1);
  expect(texts()[2]).toBe(EXPLANATION);          // the answer shows again without a new request
  showError('Use a longer email.');
  typeEmail();
  await wait(ERROR_SETTLE_MS);
  await wait(0);
  expect(questions).toHaveLength(2);
  expect(texts()).toEqual([STEPS[0]?.instruction, pageSaysMessage('Use a longer email.'), 'Use at least 8 letters.', ANSWERED_BY_LABELS.cloud]);
});
