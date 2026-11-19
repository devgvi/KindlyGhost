// @vitest-environment jsdom
// Checks Voice_Output (src/ui/speaker.ts), the role="status" announcements, and focus return and
// keeping in the Speech_Bubble (src/ui/bubble.ts). speechSynthesis is a stand-in here.
// Criteria: 12.1, 12.2, 12.4, 12.5, 14.2, 14.3, 14.4, 14.12, 14.13.
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { GuidanceStep } from '../../src/shared/types.ts';
import { startBubble, type SpeechBubble } from '../../src/ui/bubble.ts';
import { buildOverlay, type OverlayTree } from '../../src/ui/overlay.ts';
import { createSpeaker, localVoices } from '../../src/ui/speaker.ts';
import { BUTTON_LABELS, OFFER_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';

const voice = (name: string, lang: string, localService: boolean): SpeechSynthesisVoice =>
  ({ name, lang, localService, default: false, voiceURI: name }) as SpeechSynthesisVoice;

class FakeUtterance extends EventTarget {
  voice: SpeechSynthesisVoice | null = null;
  lang = '';
  constructor(readonly text: string) {
    super();
  }
}

class FakeSynth extends EventTarget {
  voices: SpeechSynthesisVoice[] = [voice('Cloud', 'en-US', false), voice('Amélie', 'fr-FR', true), voice('Samantha', 'en-US', true)];
  calls: string[] = [];
  getVoices = (): SpeechSynthesisVoice[] => this.voices;
  speak = (utterance: SpeechSynthesisUtterance): void => {
    this.calls.push(`speak:${utterance.text}:${utterance.voice?.name ?? ''}`);
  };
  cancel = (): void => {
    this.calls.push('cancel');
  };
}

const step = (instruction: string): GuidanceStep => ({ selector: '#name', instruction }) as GuidanceStep;

let synth: FakeSynth;
let tree: OverlayTree;
let bubble: SpeechBubble;

function makeSpeaker(): NonNullable<ReturnType<typeof createSpeaker>> {
  const speaker = createSpeaker(synth, FakeUtterance as unknown as typeof SpeechSynthesisUtterance);
  if (speaker === null) throw new Error('no speaker');
  return speaker;
}

beforeEach(() => {
  synth = new FakeSynth();
  document.body.innerHTML = '<input id="name" aria-label="Name">';
  tree = buildOverlay(100);
  document.body.append(tree.host);
  const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
  const help = helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' });
  bubble = startBubble({
    overlay: { regions: tree.regions, root: tree.root, setGhost: () => undefined },
    link,
    help,
    pageKey: () => 'k',
    speaker: makeSpeaker(),
    settings: { voiceOutput: true, summonShortcut: 'Alt+Shift+H' },
  });
});

afterEach(() => {
  bubble.stop();
});

const stopSpeaking = (): HTMLButtonElement =>
  [...tree.regions.bubble.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.stopSpeaking) as HTMLButtonElement;

it('uses only voices on the User\'s computer, English first (12.2)', () => {
  expect(localVoices(synth.voices).map((v) => v.name)).toEqual(['Samantha', 'Amélie']);
});

it('cancels before each new text, and reads again after voiceschanged when no voice was there (12.11, 12.2)', () => {
  const voices = synth.voices;
  synth.voices = [];
  const speaker = makeSpeaker();
  speaker.speak('One');
  expect(synth.calls.filter((call) => call.startsWith('speak'))).toEqual([]);
  synth.voices = voices;
  synth.dispatchEvent(new Event('voiceschanged'));
  synth.calls = [];
  speaker.speak('Two');
  speaker.speak('Three');
  expect(synth.calls).toEqual(['cancel', 'speak:Two:Samantha', 'cancel', 'speak:Three:Samantha']);
  speaker.dispose();
});

it('writes the offer into the status region, ending with the Summon shortcut (14.4, 14.12)', () => {
  bubble.showOffer();
  expect(tree.regions.status.textContent).toBe(`${OFFER_MESSAGE} Press Alt+Shift+H to reach it.`);
  bubble.show({ kind: 'summary', text: 'This page asks for your name.', safetyNote: 'Only type it here.' });
  expect(tree.regions.status.textContent).toBe('This page asks for your name. Only type it here.');
});

it('reads shown text aloud with a stop-speaking button, which stops it and leaves the bubble open (12.1, 12.4)', () => {
  bubble.show({ kind: 'summary', text: 'This page asks for your name.' });
  expect(synth.calls.at(-1)).toBe('speak:This page asks for your name.:Samantha');
  expect(stopSpeaking().hidden).toBe(false);
  stopSpeaking().click();
  expect(synth.calls.at(-1)).toBe('cancel');
  expect(stopSpeaking().hidden).toBe(true);
  expect(bubble.state?.kind).toBe('summary');
});

it('stops reading when the bubble closes, on pagehide, and when Voice_Output turns off (12.5)', () => {
  bubble.show({ kind: 'notice', text: 'I have no more steps.', tryAgain: false });
  bubble.show(null);
  expect(stopSpeaking().hidden).toBe(true);
  bubble.show({ kind: 'notice', text: 'I have no more steps.', tryAgain: false });
  window.dispatchEvent(new Event('pagehide'));
  expect(stopSpeaking().hidden).toBe(true);
  bubble.show({ kind: 'notice', text: 'I have no more steps.', tryAgain: false });
  bubble.updateSettings({ voiceOutput: false, summonShortcut: '' });
  expect(stopSpeaking().hidden).toBe(true);
  synth.calls = [];
  bubble.show({ kind: 'notice', text: 'Again.', tryAgain: false });
  expect(synth.calls.filter((call) => call.startsWith('speak'))).toEqual([]);
});

it('keeps focus on the matching control when a new step redraws the bubble', () => {
  bubble.show({ kind: 'step', step: step('Type your name in the "Name" box.') });
  const next = (): HTMLButtonElement =>
    [...tree.regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.next) as HTMLButtonElement;
  const first = next();
  first.focus();
  bubble.show({ kind: 'step', step: step('Click "Continue".') });
  expect(next()).not.toBe(first);
  expect(tree.root.activeElement).toBe(next());
});

it('returns focus to the Page element that had it when the bubble closes (14.13)', () => {
  const field = document.getElementById('name') as HTMLInputElement;
  field.focus();
  bubble.summon('shortcut');
  expect(tree.root.activeElement).toBe(tree.regions.content);
  const close = [...tree.regions.content.querySelectorAll('button')].find((node) => node.textContent === BUTTON_LABELS.close) as HTMLButtonElement;
  close.focus();
  close.click();
  expect(document.activeElement).toBe(field);
});
