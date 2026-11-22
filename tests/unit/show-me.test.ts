// @vitest-environment jsdom
// Checks the page explanation and Show_Me_Mode (src/ui/show-me.ts) with the real Speech_Bubble
// and help requester. Criteria: 4.6, 4.8, 4.10, 5.1 to 5.3, 5.6 to 5.9, 5.13, 5.17, 5.18, 6.6.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ERROR_SETTLE_MS, SAFETY_NOTES } from '../../src/shared/constants.ts';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { checkPlainLanguage, splitSentences } from '../../src/shared/plain-language.ts';
import type { GuidanceStep } from '../../src/shared/types.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import type { GhostState } from '../../src/ui/ghost-sprite.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { placeGroup, startShowMe, type ShowMe } from '../../src/ui/show-me.ts';
import { ANSWERED_BY_LABELS, BUTTON_LABELS, COULD_NOT_READ_MESSAGE, NO_MORE_STEPS_MESSAGE, NO_STEP_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const pageKey = 'http://localhost:3000/form';
const STEPS: GuidanceStep[] = [
  { selector: '#name', instruction: 'Type your name in the "Name" box.', fieldKind: 'sensitive', safetyNote: SAFETY_NOTES.sensitive },
  { selector: '#go', instruction: 'Click "Go".', fieldKind: null },
];
let regions: OverlayRegions;
let bubble: SpeechBubble;
let showMe: ShowMe;
let ghost: (GhostState | null)[];
let sent: ContentToWorkerMessage[];
let replies: object[];                           // the next replies, without their requestId
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  document.body.innerHTML = '<label>Name <input id="name"></label><button id="go">Go</button>';
  const tree = buildOverlay(100);
  regions = tree.regions;
  document.body.append(tree.host);
  ghost = [];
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
  const overlay = { regions, reducedMotion: true, setGhost: (state: GhostState | null) => ghost.push(state) };
  bubble = startBubble({
    overlay,
    link,
    help,
    pageKey: () => pageKey,
    onHelpOutcome: (outcome) => showMe.showSummary(outcome),
    onNextStep: () => showMe.next(),
    onShow: (state) => showMe.bubbleChanged(state),
  });
  showMe = startShowMe({ overlay, bubble, help });
});

afterEach(() => {
  bubble.stop();
});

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
  expect(bubble.state).toEqual({ kind: 'waiting' });     // 5.19
  await settle();
}

it('shows the Page_Summary with its Safety_Note and the Next_Step_Button in place of the waiting message (4.6, 6.5)', async () => {
  replies.push({ task: 'summary', summary: { text: 'This page asks for your password.', safetyNote: SAFETY_NOTES.sensitive } });
  bubble.summon('toolbar');
  expect(bubble.state).toEqual({ kind: 'waiting' });
  await settle();
  expect(texts()).toEqual(['This page asks for your password.', SAFETY_NOTES.sensitive]);
  // The "Ask the Ghost" box's Send button follows a Page_Summary (task 23.1).
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.next, BUTTON_LABELS.close]);
});

it('shows a small label naming the helper under the summary and each step, and does not announce it (21.3)', async () => {
  for (const name of ['cloud', 'on-device', 'local-fallback'] as const) {
    replies.push({ task: 'summary', summary: { text: 'This page asks for your name.' }, answeredBy: name }, { task: 'steps', steps: STEPS, answeredBy: name });
    bubble.summon('toolbar');
    await settle();
    const label = regions.content.querySelector('.answered-by');
    expect([texts(), label?.textContent]).toEqual([['This page asks for your name.', ANSWERED_BY_LABELS[name]], ANSWERED_BY_LABELS[name]]);
    expect(regions.status.textContent).not.toContain(ANSWERED_BY_LABELS[name]);
    press(BUTTON_LABELS.next);
    await settle();
    expect(texts()).toEqual([STEPS[0]?.instruction, SAFETY_NOTES.sensitive, ANSWERED_BY_LABELS[name]]);
    press(BUTTON_LABELS.close);
  }
});

it('shows the could-not-read notice, whose try-again button asks again with the waiting message (4.1, 4.8)', async () => {
  bubble.summon('toolbar');
  await settle();
  expect(texts()).toEqual([COULD_NOT_READ_MESSAGE]);
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.tryAgain, BUTTON_LABELS.close]);
  replies.push({ task: 'summary', summary: { text: 'This page gives news.' } });
  press(BUTTON_LABELS.tryAgain);
  expect(bubble.state).toEqual({ kind: 'waiting' });
  await settle();
  expect(texts()).toEqual(['This page gives news.']);
  expect(sent.map((message) => (message.type === 'help-request' && message.task === 'summary' ? message.reason : ''))).toEqual(['summon', 'try-again']);
});

it('walks the steps one at a time with the Next_Step_Button, then ends with the 5.8 message (5.1 to 5.3, 5.7, 5.8, 5.18, 6.6)', async () => {
  await startSteps();
  expect(showMe.active).toBe(true);
  expect(texts()).toEqual([STEPS[0]?.instruction, SAFETY_NOTES.sensitive]);
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.close]);   // with the "Ask the Ghost" box (task 24.9)
  expect(regions.spotlight.hidden).toBe(false);
  expect(ghost.at(-1)).toMatch(/^point-/);
  press(BUTTON_LABELS.next);
  expect(texts()).toEqual([STEPS[1]?.instruction]);
  press(BUTTON_LABELS.next);
  expect(texts()).toEqual([NO_MORE_STEPS_MESSAGE]);
  expect([showMe.active, regions.spotlight.hidden, regions.bubble.style.left]).toEqual([false, true, '']);
  expect(ghost.at(-1)).toBe('happy');
});

it('moves on at Step_Completion: the User filling the field, then clicking the control (5.6)', async () => {
  await startSteps();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const field = document.getElementById('name') as HTMLInputElement;
    dispatchTrusted(field, new Event('change', { bubbles: true }));
    vi.advanceTimersByTime(ERROR_SETTLE_MS);
    expect(texts()[0]).toBe(STEPS[0]?.instruction);       // still empty, so no Step_Completion
    field.value = 'Ada';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    vi.advanceTimersByTime(ERROR_SETTLE_MS);
    expect(texts()[0]).toBe(STEPS[0]?.instruction);       // not trusted, so not the User
    dispatchTrusted(field, new Event('change', { bubbles: true }));
    expect(texts()[0]).toBe(STEPS[0]?.instruction);       // waits ERROR_SETTLE_MS for a page error (task 24.11)
    vi.advanceTimersByTime(ERROR_SETTLE_MS);
    expect(texts()).toEqual([STEPS[1]?.instruction]);
    dispatchTrusted(document.getElementById('go') as HTMLElement, new MouseEvent('click', { bubbles: true }));
    vi.advanceTimersByTime(ERROR_SETTLE_MS);
    expect(texts()).toEqual([NO_MORE_STEPS_MESSAGE]);
  } finally {
    vi.useRealTimers();
  }
});

it('ends Show_Me_Mode and removes the Spotlight on the stop button or Esc (5.9, 5.18)', async () => {
  await startSteps();
  press(BUTTON_LABELS.stop);
  expect([bubble.state, showMe.active, regions.spotlight.hidden]).toEqual([null, false, true]);
  await startSteps();
  expect(showMe.active).toBe(true);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect([bubble.state, showMe.active, regions.spotlight.hidden]).toEqual([null, false, true]);
});

it('tells the User it cannot find a next step when no step comes back (5.13)', async () => {
  replies.push({ task: 'summary', summary: { text: 'This page gives news.' } }, { task: 'steps', steps: [{ ...STEPS[1], selector: '#gone' }] });
  bubble.summon('toolbar');
  await settle();
  press(BUTTON_LABELS.next);
  await settle();
  expect([texts(), showMe.active]).toEqual([[NO_STEP_MESSAGE], false]);
});

it('places the Ghost and bubble beside the Target_Element, never on it (5.2)', () => {
  const viewport = { width: 1000, height: 800 };
  const size = { width: 300, height: 200 };
  const targets = [
    { left: 100, top: 100, width: 200, height: 40 },    // room on the right
    { left: 650, top: 300, width: 330, height: 40 },    // room only on the left
    { left: 0, top: 50, width: 1000, height: 100 },     // full width: below
    { left: 0, top: 580, width: 1000, height: 200 },    // full width at the bottom: above
  ];
  const points = targets.map((target) => {
    const spot = placeGroup(target, size, viewport);
    const apart =
      spot.left >= target.left + target.width || spot.left + size.width <= target.left ||
      spot.top >= target.top + target.height || spot.top + size.height <= target.top;
    expect(apart).toBe(true);
    expect(spot.left >= 0 && spot.top >= 0 && spot.left + size.width <= viewport.width && spot.top + size.height <= viewport.height).toBe(true);
    return spot.point;
  });
  expect(points).toEqual(['point-left', 'point-right', 'point-up', 'point-down']);
});

it('keeps its new Built_In_Text in Plain_Language', () => {
  for (const text of [COULD_NOT_READ_MESSAGE, NO_STEP_MESSAGE, NO_MORE_STEPS_MESSAGE, BUTTON_LABELS.next, BUTTON_LABELS.stop, BUTTON_LABELS.tryAgain]) {
    for (const sentence of splitSentences(text)) expect(checkPlainLanguage(sentence).ok, sentence).toBe(true);
  }
});
