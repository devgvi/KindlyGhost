// @vitest-environment jsdom
// Property 7: No actions (design.md "Correctness Properties").
// Validates: Requirements 5.15, 5.16.
//
// Each run builds a Page with a form of fields and buttons, starts the real Watcher, Speech_Bubble,
// Show_Me_Mode, and Speaker, and plays a random sequence of User actions: offers, Summons, presses
// on the Ghost_UI's buttons, typed questions whose answers point at a control (task 23.1), Esc,
// Message_Previews, scrolling, waiting, and the User's own clicks and typing on the Page. Spies on dispatchEvent, click(), submit(), requestSubmit(), the value,
// checked, and selectedIndex setters, and window.close() record each call aimed at the host Page.
// The User's events go through saved original references (dispatchTrusted and the original
// setters), so the spies see only the extension's calls. There must be none, and the Page's
// fields and URL must not change except through the User's own actions.
import fc from 'fast-check';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ContentToWorkerMessage } from '../../src/shared/messages.ts';
import { startBubble } from '../../src/ui/bubble.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { startShowMe, type ShowMe } from '../../src/ui/show-me.ts';
import { createSpeaker } from '../../src/ui/speaker.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';
import { startWatcher } from '../../src/watcher/index.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { createMemoryFingerprintStore } from '../support/fingerprint-store.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const RUNS = { numRuns: 20 };
const KINDS = ['text', 'password', 'checkbox', 'select', 'textarea', 'button'] as const;
type Kind = (typeof KINDS)[number];

type Action =
  | { t: 'offer' | 'esc' | 'preview' | 'scroll' }
  | { t: 'summon'; source: 'toolbar' | 'shortcut' }
  | { t: 'ghost'; i: number }
  | { t: 'wait'; ms: number }
  | { t: 'page-click' | 'type' | 'focusout'; i: number }
  | { t: 'ask'; enter: boolean };

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  fc.constantFrom<Action>({ t: 'offer' }, { t: 'esc' }, { t: 'preview' }, { t: 'scroll' }),
  fc.record({ t: fc.constant('summon' as const), source: fc.constantFrom('toolbar' as const, 'shortcut' as const) }),
  { arbitrary: fc.record({ t: fc.constant('ghost' as const), i: fc.nat(5) }), weight: 2 },
  fc.record({ t: fc.constant('wait' as const), ms: fc.integer({ min: 0, max: 30_000 }) }),
  fc.record({ t: fc.constantFrom('page-click' as const, 'type' as const, 'focusout' as const), i: fc.nat(7) }),
  fc.record({ t: fc.constant('ask' as const), enter: fc.boolean() }),
);
const caseArb = fc.record({
  kinds: fc.array(fc.constantFrom(...KINDS), { minLength: 1, maxLength: 8 }),
  replies: fc.array(fc.boolean(), { maxLength: 6 }),
  actions: fc.array(actionArb, { minLength: 1, maxLength: 25 }),
});

/** The extension's calls aimed at the host Page. */
const calls: string[] = [];
let overlayHost: Element | null = null;
const restore: (() => void)[] = [];

function onHostPage(target: unknown): boolean {
  if (target === window || target === document) return true;
  return target instanceof Node && target !== overlayHost && target.getRootNode() === document;
}

function spyMethod(proto: object, name: string): void {
  const original = Reflect.get(proto, name) as (...args: unknown[]) => unknown;
  Object.defineProperty(proto, name, {
    configurable: true,
    writable: true,
    value: function (this: unknown, ...args: unknown[]) {
      if (onHostPage(this)) calls.push(name);
      return original.apply(this, args);
    },
  });
  restore.push(() => Object.defineProperty(proto, name, { configurable: true, writable: true, value: original }));
}

function spySetter(proto: object, name: string): (target: object, value: unknown) => void {
  const descriptor = Object.getOwnPropertyDescriptor(proto, name) as PropertyDescriptor;
  const set = descriptor.set as (value: unknown) => void;
  Object.defineProperty(proto, name, {
    ...descriptor,
    set(this: object, value: unknown) {
      if (onHostPage(this)) calls.push(`${name} setter`);
      set.call(this, value);
    },
  });
  restore.push(() => Object.defineProperty(proto, name, descriptor));
  return (target, value) => set.call(target, value);
}

let setInputValue: (target: object, value: unknown) => void;
let setTextValue: (target: object, value: unknown) => void;
let setSelectIndex: (target: object, value: unknown) => void;

beforeAll(() => {
  restore.push(installCheckVisibility());
  spyMethod(EventTarget.prototype, 'dispatchEvent');
  spyMethod(HTMLElement.prototype, 'click');
  spyMethod(HTMLFormElement.prototype, 'submit');
  spyMethod(HTMLFormElement.prototype, 'requestSubmit');
  setInputValue = spySetter(HTMLInputElement.prototype, 'value');
  setTextValue = spySetter(HTMLTextAreaElement.prototype, 'value');
  spySetter(HTMLSelectElement.prototype, 'value');
  setSelectIndex = spySetter(HTMLSelectElement.prototype, 'selectedIndex');
  spySetter(HTMLInputElement.prototype, 'checked');
  const close = vi.spyOn(window, 'close').mockImplementation(() => calls.push('window.close'));
  restore.push(() => close.mockRestore());
});
afterAll(() => {
  for (const undo of restore.reverse()) undo();
});

function controlHtml(kind: Kind, i: number): string {
  const label = `<label for="c${i}">Item ${i}</label>`;
  if (kind === 'button') return `<button type="button" id="c${i}">Go ${i}</button>`;
  if (kind === 'select') return `${label}<select id="c${i}"><option value="">Pick</option><option value="a">A</option></select>`;
  if (kind === 'textarea') return `${label}<textarea id="c${i}"></textarea>`;
  return `${label}<input type="${kind}" id="c${i}">`;
}

/** Each control's value and checked state, read with the getters. */
function snapshot(): string {
  return JSON.stringify([...document.querySelectorAll('input, select, textarea')].map((node) =>
    node instanceof HTMLInputElement ? [node.value, node.checked] : [(node as HTMLSelectElement | HTMLTextAreaElement).value]));
}

const fire = (target: EventTarget, event: Event): boolean => dispatchTrusted(target, event);

it('the spies record calls on the host Page and not inside the overlay', () => {
  document.body.innerHTML = '<input id="a"><button id="b">B</button>';
  const tree = buildOverlay(100);
  overlayHost = tree.host;
  document.body.append(tree.host);
  calls.length = 0;
  tree.regions.content.append(document.createElement('button'));
  tree.regions.content.querySelector('button')?.click();
  expect(calls).toEqual([]);
  const button = document.getElementById('b') as HTMLButtonElement;
  button.click();
  button.dispatchEvent(new Event('focus'));
  (document.getElementById('a') as HTMLInputElement).value = 'x';
  expect(calls).toEqual(['click', 'dispatchEvent', 'value setter']);
  document.body.replaceChildren();
  overlayHost = null;
});

it('Property 7: the Ghost_UI and the Watcher never act on the host Page', async () => {
  await fc.assert(
    fc.asyncProperty(caseArb, async ({ kinds, replies, actions }) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
      document.body.innerHTML = `<form id="form">${kinds.map(controlHtml).join('')}</form>`;
      document.getElementById('form')?.addEventListener('submit', (event) => event.preventDefault());
      const tree = buildOverlay(100);
      overlayHost = tree.host;
      document.body.append(tree.host);
      const startUrl = location.href;
      const controls = kinds.map((_, i) => document.getElementById(`c${i}`) as HTMLElement);
      const watcher = startWatcher({ hesitationMs: 15_000, abandonMs: 30_000, store: createMemoryFingerprintStore(), onSignal: () => undefined, onTyping: () => undefined });
      watcher.setVisible(true);
      const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: (shown) => watcher.setBubbleShown(shown), reportOffer: () => undefined, setOfferHandler: () => undefined };
      const answers = [...replies];
      const send = (message: ContentToWorkerMessage): Promise<unknown> => {
        if (message.type !== 'help-request' || answers.shift() === false) return Promise.reject(new Error('offline'));
        const steps = kinds.map((kind, i) => ({ selector: `#c${i}`, instruction: `Use "Item ${i}".`, fieldKind: kind === 'password' ? 'sensitive' : null }));
        // A question's answer points at one of the controls (task 23.1).
        const pick = message.task === 'question' ? message.question.length % kinds.length : 0;
        const body =
          message.task === 'summary'
            ? { summary: { text: 'This page asks for a few things.' } }
            : message.task === 'question'
              ? { answer: 'It is on the page.', target: { selector: `#c${pick}`, label: `Item ${pick}` } }
              : { steps };
        return Promise.resolve({ requestId: message.requestId, ok: true, task: message.task, ...body });
      };
      const help = helpRequester({ send, pageKey: () => startUrl });
      const voice = { localService: true, lang: 'en-US', name: 'Test', default: true, voiceURI: 'test' } as SpeechSynthesisVoice;
      const synth = { getVoices: () => [voice], speak: () => undefined, cancel: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
      class Utterance extends EventTarget {
        voice: SpeechSynthesisVoice | null = null;
        lang = '';
        constructor(readonly text: string) {
          super();
        }
      }
      const speaker = createSpeaker(synth, Utterance as unknown as new (text: string) => SpeechSynthesisUtterance);
      const overlay = { regions: tree.regions, root: tree.root, reducedMotion: true, setGhost: () => undefined };
      let showMe: ShowMe | null = null;
      const bubble = startBubble({
        overlay,
        link,
        help,
        pageKey: () => startUrl,
        speaker,
        settings: { voiceOutput: true, summonShortcut: 'Alt+Shift+H' },
        onHelpOutcome: (outcome) => showMe?.showSummary(outcome),
        onNextStep: () => showMe?.next(),
        onShow: (state) => showMe?.bubbleChanged(state),
        onAnswerTarget: (target, state) => showMe?.pointAt(target, state),
        onPauseSteps: () => showMe?.pause(),
        onResumeSteps: () => showMe?.resume(),
      });
      showMe = startShowMe({ overlay, bubble, help });
      calls.length = 0;
      try {
        let page = snapshot();
        for (const action of actions) {
          const control = 'i' in action ? controls[action.i % controls.length] : undefined;
          if (action.t === 'offer') bubble.showOffer();
          else if (action.t === 'summon') bubble.summon(action.source);
          else if (action.t === 'preview') bubble.show({ kind: 'message-preview', message: "I'm on this page and it asks for my name. Is it OK to go on?" });
          else if (action.t === 'scroll') fire(document, new Event('scroll', { bubbles: true })); // reaches window's listeners
          else if (action.t === 'esc') fire(tree.root.activeElement ?? document.activeElement ?? document.body, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
          else if (action.t === 'ask') {
            // The User types a question in the "Ask me" box, then presses Enter or Send (task 23.1).
            const box = tree.regions.content.querySelector('input');
            if (box !== null) {
              setInputValue(box, `Where is item ${actions.length}?`);
              if (action.enter) fire(box, new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
              else {
                const send = [...tree.regions.content.querySelectorAll('button')].find((node) => node.textContent === 'Send');
                if (send !== undefined) fire(send, new MouseEvent('click', { bubbles: true, composed: true }));
              }
            }
          } else if (action.t === 'ghost') {
            const buttons = [...tree.regions.bubble.querySelectorAll('button')].filter((node) => !node.hidden);
            const target = buttons[action.i % Math.max(1, buttons.length)];
            if (target !== undefined) fire(target, new MouseEvent('click', { bubbles: true, composed: true }));
          } else if (control !== undefined) {
            if (action.t === 'page-click') fire(control, new MouseEvent('click', { bubbles: true, composed: true }));
            else if (action.t === 'focusout') fire(control, new FocusEvent('focusout', { bubbles: true, composed: true }));
            else {
              if (control instanceof HTMLTextAreaElement) setTextValue(control, `${control.value}a`);
              else if (control instanceof HTMLSelectElement) setSelectIndex(control, 1);
              else if (control instanceof HTMLInputElement && control.type !== 'checkbox') setInputValue(control, `${control.value}a`);
              fire(control, new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
              fire(control, new InputEvent('input', { bubbles: true, composed: true }));
              fire(control, new Event('change', { bubbles: true }));
            }
          }
          await vi.advanceTimersByTimeAsync(action.t === 'wait' ? action.ms : 0);
          if (['page-click', 'type', 'focusout'].includes(action.t)) page = snapshot();
          else expect(snapshot()).toBe(page);
        }
        expect(calls).toEqual([]);
        expect(location.href).toBe(startUrl);
      } finally {
        bubble.stop();
        speaker?.dispose();
        watcher.stop();
        vi.clearAllTimers();
        vi.useRealTimers();
        document.body.replaceChildren();
        overlayHost = null;
      }
    }),
    RUNS,
  );
});
