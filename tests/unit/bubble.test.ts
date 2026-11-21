// @vitest-environment jsdom
// Checks the Speech_Bubble's offer and Summon states (src/ui/bubble.ts) on the overlay's regions.
// Criteria: 1.11, 2.1, 2.3 to 2.5, 3.10, 4.2, 14.8.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { SLOW_WAIT_MS } from '../../src/shared/constants.ts';
import { checkPlainLanguage, splitSentences } from '../../src/shared/plain-language.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayRegions } from '../../src/ui/overlay.ts';
import { BUTTON_LABELS, OFFER_MESSAGE, SLOW_WAIT_MESSAGE, WAITING_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

const pageKey = 'http://localhost:3000/form';
let regions: OverlayRegions;
let root: ShadowRoot;
let bubble: SpeechBubble;
let reports: string[];                           // what the bubble told the link, in order
let sent: ContentToWorkerMessage[];
let removeCheckVisibility: () => void;

beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});

afterAll(() => {
  removeCheckVisibility();
});

beforeEach(() => {
  document.body.innerHTML = '<input id="name" aria-label="Name">';
  const tree = buildOverlay(100);
  regions = tree.regions;
  root = tree.root;
  document.body.append(tree.host);
  reports = [];
  sent = [];
  let shown = false;
  const link: SpeechBubbleLink = {
    get bubbleShown() {
      return shown;
    },
    setBubbleShown(next) {
      if (next === shown) return;
      shown = next;
      reports.push(`bubble:${next}`);
    },
    reportOffer: (outcome) => reports.push(`offer:${outcome}`),
    setOfferHandler: () => undefined,
  };
  const send = (message: ContentToWorkerMessage): Promise<unknown> => {
    sent.push(message);
    return new Promise(() => undefined);
  };
  const help = helpRequester({ send, pageKey: () => pageKey });
  bubble = startBubble({ overlay: { regions, setGhost: () => undefined }, link, help, pageKey: () => pageKey });
});

afterEach(() => {
  bubble.stop();
  vi.useRealTimers();
});

const buttons = (): string[] => [...regions.content.querySelectorAll('button')].map((node) => node.textContent ?? '');
const reasons = (): unknown[] => sent.map((message) => (message.type === 'help-request' && message.task === 'summary' ? message.reason : message.type));

it('shows the offer with its two buttons, and moves no focus (2.1, 3.10)', () => {
  const field = document.getElementById('name') as HTMLInputElement;
  field.focus();
  expect(bubble.showOffer()).toBe(true);
  expect(regions.bubble.hidden).toBe(false);
  expect(regions.content.querySelector('p')?.textContent).toBe(OFFER_MESSAGE);
  expect(buttons()).toEqual([BUTTON_LABELS.accept, BUTTON_LABELS.dismiss]);
  expect(document.activeElement).toBe(field);
  expect(reports).toEqual(['bubble:true']);
  // A second offer is not shown over the first.
  expect(bubble.showOffer()).toBe(false);
});

it('replaces the offer with the waiting message on accept, and sends the help-request (2.5)', () => {
  bubble.showOffer();
  (regions.content.querySelector('button') as HTMLButtonElement).click();
  expect(bubble.state).toEqual({ kind: 'waiting' });
  expect(regions.content.querySelector('p')?.textContent).toBe(WAITING_MESSAGE);
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.close]);
  expect(reports).toEqual(['bubble:true', 'offer:accepted']);
  expect(reasons()).toEqual(['accept']);
});

it('adds "Still working on it." once after SLOW_WAIT_MS, keeping the close button and Esc (22.7)', async () => {
  vi.useFakeTimers();
  bubble.showOffer();
  (regions.content.querySelector('button') as HTMLButtonElement).click();
  const lines = (): string[] => [...regions.content.querySelectorAll('p')].map((node) => node.textContent ?? '');
  await vi.advanceTimersByTimeAsync(SLOW_WAIT_MS - 1);
  expect(lines()).toEqual([WAITING_MESSAGE]);
  await vi.advanceTimersByTimeAsync(1);
  expect(lines()).toEqual([WAITING_MESSAGE, SLOW_WAIT_MESSAGE]);
  expect(regions.status.textContent).toBe(SLOW_WAIT_MESSAGE);
  await vi.advanceTimersByTimeAsync(SLOW_WAIT_MS * 2);
  expect(lines()).toEqual([WAITING_MESSAGE, SLOW_WAIT_MESSAGE]);   // once, never again or flashing
  expect(buttons()).toEqual([BUTTON_LABELS.send, BUTTON_LABELS.close]);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(bubble.state).toBeNull();
});

it('closes the offer from the dismiss button, reporting the Dismissal before the close (2.3, 1.11)', () => {
  bubble.showOffer();
  (regions.content.querySelectorAll('button')[1] as HTMLButtonElement).click();
  expect(bubble.state).toBeNull();
  expect(regions.bubble.hidden).toBe(true);
  expect(regions.content.childElementCount).toBe(0);
  expect(reports).toEqual(['bubble:true', 'offer:dismissed', 'bubble:false']);
});

it('closes the offer on Esc as a Dismissal, and leaves the Page its own Esc handling (2.4)', () => {
  bubble.showOffer();
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  let reachedPage = false;
  document.body.addEventListener('keydown', () => (reachedPage = true));
  document.body.dispatchEvent(event);
  expect(bubble.state).toBeNull();
  expect(reports).toEqual(['bubble:true', 'offer:dismissed', 'bubble:false']);
  expect([event.defaultPrevented, reachedPage]).toEqual([false, true]);
});

it('opens the waiting message from a toolbar Summon without moving focus, replacing a shown offer (4.2)', () => {
  expect(bubble.summon('toolbar')).toEqual({ summoned: true, pageKey });
  expect(bubble.state).toEqual({ kind: 'waiting' });
  expect(document.activeElement).toBe(document.body);
  bubble.show(null);
  bubble.showOffer();
  expect(bubble.summon('toolbar')).toEqual({ summoned: true, pageKey });
  expect(reports.at(-1)).toBe('offer:accepted');
  expect(reasons()).toEqual(['summon', 'summon']);
});

it('focuses the bubble on a shortcut Summon, but only focuses a shown offer and asks for nothing (14.8, 14.11)', () => {
  bubble.showOffer();
  expect(bubble.summon('shortcut')).toEqual({ summoned: false, pageKey });
  expect(bubble.state).toEqual({ kind: 'offer' });
  expect(sent).toEqual([]);
  expect(root.activeElement?.textContent).toBe(BUTTON_LABELS.accept);
  bubble.show(null);
  expect(bubble.summon('shortcut')).toEqual({ summoned: true, pageKey });
  expect(root.activeElement).toBe(regions.content);
  expect(reasons()).toEqual(['summon']);
});

it('keeps its Built_In_Text calm Plain_Language with no Microsoft_Mark', () => {
  for (const text of [OFFER_MESSAGE, WAITING_MESSAGE, ...Object.values(BUTTON_LABELS)]) {
    for (const sentence of splitSentences(text)) expect(checkPlainLanguage(sentence).ok, sentence).toBe(true);
    expect(text).not.toContain('!');
    expect(findMicrosoftMarks(text)).toEqual([]);
  }
});
