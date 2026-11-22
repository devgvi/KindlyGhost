// @vitest-environment jsdom
// Checks the Ghost's moods (src/ui/moods.ts, task 27.7) and the microphone button (src/ui/bubble.ts).
// Criteria: 2.7, 2.9, 14.3, 14.7, 14.9.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BASE_FONT_PX } from '../../src/shared/constants.ts';
import type { GuidanceStep, SafetyVerdict } from '../../src/shared/types.ts';
import { startBubble, type BubbleState, type SpeechBubble } from '../../src/ui/bubble.ts';
import { createGhostSprite, GHOST_STATES, type GhostState } from '../../src/ui/ghost-sprite.ts';
import { moodFor, type MoodInput } from '../../src/ui/moods.ts';
import { buildOverlay, type OverlayTree } from '../../src/ui/overlay.ts';
import { OVERLAY_CSS } from '../../src/ui/styles.ts';
import { BUTTON_LABELS, LISTENING_MESSAGE } from '../../src/ui/text.ts';
import type { SpeechBubbleLink } from '../../src/watcher/governor-link.ts';
import { helpRequester } from '../../src/watcher/help-request.ts';

const STEP = { selector: '#name', instruction: 'Type your name in the "Name" box.' } as GuidanceStep;
const base: MoodInput = { state: null, warned: false, point: null, summon: false };
const mood = (state: BubbleState | null, rest: Partial<MoodInput> = {}): GhostState | null => moodFor({ ...base, state, ...rest });
const report = (verdict: SafetyVerdict): BubbleState => ({ kind: 'safety', report: { verdict, summary: 'Close it.', signs: [] } });

describe('moodFor', () => {
  it('waves for an offer and for the wait after a Summon, and thinks while waiting, listening, or checking', () => {
    expect(mood({ kind: 'offer' })).toBe('wave');
    expect(mood({ kind: 'waiting' }, { summon: true })).toBe('wave');
    expect(mood({ kind: 'waiting' })).toBe('think');
    expect(mood({ kind: 'safety' })).toBe('think');
    expect(mood({ kind: 'listening' })).toBe('think');
    expect(mood({ kind: 'listening', writing: true })).toBe('think');
  });

  it('is idle for a summary, an answer, a calm verdict, and for "Gemini is busy" or a failed answer', () => {
    expect(mood({ kind: 'summary', text: 'This page asks for your name.' })).toBe('idle');
    expect(mood({ kind: 'answer', text: 'Press "Pay".' })).toBe('idle');
    expect(mood(report('looks-ok'))).toBe('idle');
    expect(mood(report('not-sure'))).toBe('idle');
    expect(mood({ kind: 'notice', text: 'Gemini is busy right now.', tryAgain: false, quiet: true })).toBe('idle');
    expect(mood({ kind: 'notice', text: "I couldn't answer that.", tryAgain: false })).toBe('idle');
  });

  it('points the way of a step with a Spotlight, and is happy at the end of Show_Me_Mode and after a fixed page error', () => {
    expect(mood({ kind: 'step', step: STEP }, { point: 'point-up' })).toBe('point-up');
    expect(mood({ kind: 'answer', text: 'Press "Pay".' }, { point: 'point-left' })).toBe('point-left');
    expect(mood({ kind: 'notice', text: 'I have no more steps for this page.', tryAgain: false, done: true })).toBe('happy');
    expect(mood({ kind: 'step', step: STEP, fixed: true }, { point: 'point-down' })).toBe('happy');
  });

  it('is careful with a Scam_Warning card, also with no bubble text, and with a risky verdict', () => {
    expect(mood(null)).toBeNull();
    expect(mood(null, { warned: true })).toBe('careful');
    expect(mood({ kind: 'summary', text: 'This page asks for your name.' }, { warned: true })).toBe('careful');
    expect(mood(report('be-careful'))).toBe('careful');
    expect(mood(report('looks-like-a-scam'))).toBe('careful');
  });
});

describe('the Ghost in the bubble', () => {
  let tree: OverlayTree;
  let bubble: SpeechBubble;
  let ghost: (GhostState | null)[];

  beforeEach(() => {
    document.body.innerHTML = '<input id="name" aria-label="Name">';
    tree = buildOverlay(100);
    document.body.append(tree.host);
    ghost = [];
    const link: SpeechBubbleLink = { bubbleShown: false, setBubbleShown: () => undefined, reportOffer: () => undefined, setOfferHandler: () => undefined };
    bubble = startBubble({
      overlay: { regions: tree.regions, root: tree.root, setGhost: (state) => ghost.push(state) },
      link,
      help: helpRequester({ send: () => new Promise(() => undefined), pageKey: () => 'k' }),
      pageKey: () => 'k',
      voice: { listen: () => new Promise(() => undefined), stop: () => undefined, cancel: () => undefined },
      settings: { voiceOutput: false, summonShortcut: '', talkToMe: true, modelLocation: 'cloud' },
    });
  });

  afterEach(() => {
    bubble.stop();
  });

  const talk = (): HTMLButtonElement => tree.regions.content.querySelector('button.talk') as HTMLButtonElement;

  it('sets the Ghost once for each change of the bubble, waves on a Summon, and takes no focus', () => {
    const input = document.getElementById('name') as HTMLInputElement;
    input.focus();
    bubble.summon('toolbar');
    expect(ghost).toEqual(['wave']);
    bubble.show({ kind: 'summary', text: 'This page asks for your name.' });
    bubble.show({ kind: 'step', step: STEP });
    bubble.point('point-right');
    bubble.point('point-right');
    expect(ghost).toEqual(['wave', 'idle', 'idle', 'point-right']);
    bubble.show(null);
    expect(ghost.at(-1)).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(tree.root.activeElement).toBeNull();
  });

  it('is careful while a Scam_Warning card shows, and leaves when it goes', async () => {
    const card = document.createElement('div');
    tree.regions.warnings.append(card);
    await Promise.resolve();
    expect(ghost.at(-1)).toBe('careful');
    card.remove();
    await Promise.resolve();
    expect(ghost.at(-1)).toBeNull();
  });

  it('shows the microphone button with an icon, the name "Talk to the Ghost", and a size that scales with Text_Size', () => {
    bubble.show({ kind: 'summary', text: 'This page asks for your name.' });
    const button = talk();
    expect(button.textContent).toBe('Talk to the Ghost');
    expect(button.getAttribute('aria-label')).toBeNull();
    const icon = button.querySelector('svg') as SVGElement;
    expect([icon.getAttribute('aria-hidden'), icon.getAttribute('stroke'), icon.querySelectorAll('path').length > 0]).toEqual(['true', 'currentColor', true]);
    // 2.5em is 50 px at Text_Size 100%, and grows with Text_Size, as the host's font size does.
    expect(OVERLAY_CSS).toMatch(/\.talk, \.mic \{[^}]*min-width: 2\.5em;\s*min-height: 2\.5em;/);
    expect(BASE_FONT_PX * 2.5).toBeGreaterThanOrEqual(44);
  });

  it('says "I\'m listening." once in the live region, and the button becomes "Stop listening"', () => {
    bubble.show({ kind: 'summary', text: 'This page asks for your name.' });
    talk().click();
    expect(bubble.state).toEqual({ kind: 'listening' });
    expect(tree.regions.status.textContent).toBe(LISTENING_MESSAGE);
    expect(tree.regions.content.textContent).toContain("I'm listening.");
    const stop = tree.regions.content.querySelector('button.mic') as HTMLButtonElement;
    expect([stop.textContent, BUTTON_LABELS.stopListening]).toEqual(['Stop listening', 'Stop listening']);
    expect(stop.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(ghost.at(-1)).toBe('think');
  });
});

describe('reduced motion and the sprites', () => {
  it.each(GHOST_STATES)('shows only the still frame of %s with reduced motion, and the sprite stays aria-hidden', (state) => {
    const still = createGhostSprite(document, state, { still: true });
    expect(still.querySelectorAll('animate, animateTransform, animateMotion, set').length).toBe(0);
    expect(still.getAttribute('aria-hidden')).toBe('true');
  });
});
