// Checks the real-website scenes of the demo video (task 28.2): the skip logic and the budget with
// a missing scene, the stand-in answers, and the consent-banner helper with a fake page.
// No test opens a real website or calls any API.
import { describe, expect, it } from 'vitest';
import { budgetLines, budgetOfScenes, budgetTotal, demoPlan, SCENE_BUDGET } from '../../tools/demo-budget.ts';
import { CAPTIONS } from '../../tools/demo-captions.ts';
import { MAX_VIDEO_S, NARRATION } from '../../tools/demo-narration.ts';
import {
  dismissConsent,
  REAL_SITES,
  realExampleLabel,
  realLabel,
  recordedExampleAnswer,
  realStandInAnswer,
  REJECT_BUTTON,
  skipWarning,
  skippedScenes,
  videoAnswerAttempts,
  type ConsentFrame,
} from '../../tools/demo-real-sites.ts';
import { CANT_FIND } from '../../src/helper/text.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';

const names = REAL_SITES.map((site) => site.scene);

describe('real-website scenes in the budget', () => {
  it('lists six real websites, two by default, with a row, captions, and a narration entry each', () => {
    expect(names.length).toBeGreaterThanOrEqual(6);
    expect(new Set(REAL_SITES.map((site) => new URL(site.url).hostname)).size).toBe(names.length);
    expect(SCENE_BUDGET.filter((each) => each.real === true).map((each) => each.scene)).toEqual(names);
    expect(demoPlan(new Set(['--real-sites'])).scenes.filter((name) => names.includes(name))).toEqual(names.slice(0, 2));
    for (const line of budgetLines().filter((each) => names.some((name) => each.includes(name)))) expect(line).toMatch(/--real-sites|--more-sites/);
    for (const site of REAL_SITES) {
      expect(CAPTIONS.some((each) => each.id === site.captionId && each.scene === site.scene)).toBe(true);
      const line = NARRATION.find((each) => each.scene === site.scene)?.narration ?? '';
      // Task 41.1: a story scene tells what she does before she asks, so its two parts may have up to 40 words.
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(40);
      expect(line).not.toContain('!');
      expect(checkPlainLanguage(line).ok).toBe(true);
      expect(findMicrosoftMarks(line)).toEqual([]);
      for (const id of [site.captionId, site.answerCaptionId, site.exampleCaptionId].filter((each) => each !== undefined)) {
        const caption = CAPTIONS.find((each) => each.id === id && each.scene === site.scene)?.caption;
        expect(caption, id).toBeDefined();
        expect(checkPlainLanguage(caption ?? '').ok).toBe(true);
        expect(findMicrosoftMarks(caption ?? '')).toEqual([]);
      }
    }
  });

  it('asks in her own words about what she wants to do, with a card that names her job (task 41.1)', () => {
    const story = REAL_SITES.filter((site) => site.extra !== true);
    expect(story.map((site) => site.card)).toEqual(['The passport', 'The present']);
    for (const site of story) {
      expect(site.question).not.toMatch(/search|box|button|sign in|log in|where do i put/i);
      expect(site.answerCaptionId).toBeDefined();
      expect(site.exampleCaptionId).toBeDefined();
      expect(site.recordedExample).toBeDefined();
    }
    expect(REAL_SITES[0]?.scroll).toBe(true);
    // Task 42.1: the viewer sees the corner Ghost before she clicks it, and hears the Ghost read its answer on the shop.
    expect(REAL_SITES[0]?.ring).toBe(true);
    expect(REAL_SITES[1]?.speaks).toBe(true);
  });

  it('skips a missing scene, warns plainly, and the time budget shrinks with it', () => {
    const recorded = SCENE_BUDGET.map((each) => each.scene).filter((name) => name !== names[1]);
    expect(skippedScenes(names, recorded)).toEqual([names[1]]);
    const full = SCENE_BUDGET.map((each) => each.scene).filter((name) => name !== names[1]);
    expect(budgetOfScenes(full)).toBeCloseTo(budgetOfScenes(SCENE_BUDGET.map((each) => each.scene)) - (SCENE_BUDGET.find((each) => each.scene === names[1])?.seconds ?? 0), 6);
    expect(budgetTotal(false)).toBeLessThan(budgetTotal(true));
    expect(budgetTotal(true)).toBeLessThanOrEqual(MAX_VIDEO_S);
    const warning = skipWarning(names[1] ?? '', 'It did not load.');
    expect(warning).toContain('WARNING');
    expect(warning).toContain(names[1]);
    expect(warning).toContain('skipped');
  });

  it('labels live, deliberate empty, and recorded-example answers plainly', () => {
    expect(realLabel('gov.uk', false)).toBe('Real website: gov.uk');
    expect(realLabel('gov.uk', true)).toBe('Real website: gov.uk (stand-in answers)');
    expect(realExampleLabel('gov.uk')).toBe('Real website: gov.uk (recorded example)');
  });
});

describe('the stand-in answers', () => {
  const request = (properties: object, text = '{}'): object => ({ contents: [{ parts: [{ text }] }], generationConfig: { responseJsonSchema: { properties } } });

  it('answers every question with "I can\'t find that on this page."', () => {
    for (const question of ['Where do I start?', 'Where do I sign in?', 'How do I search?', 'Where do I put my postcode?']) {
      const body = request({ evidence: {}, answer: {} }, `<question>\n${JSON.stringify({ question })}\n</question>`);
      expect(realStandInAnswer(body)).toEqual({ evidence: '', answer: CANT_FIND });
    }
  });

  it('gives no answer to "Is this safe?", so the Ghost shows its no-AI verdict', () => {
    expect(realStandInAnswer(request({ verdict: {}, summary: {}, signs: {} }))).toBeNull();
  });
});

describe('recorded example answers', () => {
  const request = (outline: object, question: string): object => ({
    contents: [{ parts: [{ text: `<page>\n${JSON.stringify(outline)}\n</page>\n\n<question>\n${JSON.stringify({ question, history: [] })}\n</question>` }] }],
    generationConfig: { responseJsonSchema: { properties: { evidence: {}, answer: {}, target: {} } } },
  });
  const outline = (domain: string, controls: { selector: string; label: string; field?: true }[]): object => ({
    domain,
    title: 'A real page',
    headings: [],
    text: [],
    forms: [{ selector: null, fields: controls.filter((control) => control.field === true).map(({ selector, label }) => ({ selector, label, type: 'search', required: false, filled: false, kind: null, hasError: false, search: true })), buttons: controls.filter((control) => control.field !== true).map(({ selector, label }) => ({ selector, label })) }],
    dialogs: [],
    buttons: [],
    links: controls.filter((control) => control.field !== true).map(({ selector, label }) => ({ selector, label, host: domain })),
    formErrors: [],
  });

  it('gives the no-key review a successful answer and a selector from the actual page outline', () => {
    expect(recordedExampleAnswer(request(outline('gov.uk', [{ selector: '#start', label: 'Start now' }]), 'How do I renew my passport?'))).toEqual({
      evidence: 'Start now',
      answer: 'Press "Start now" to start your passport renewal.',
      target: '#start',
    });
    expect(recordedExampleAnswer(request(outline('amazon.co.uk', [{ selector: '#search', label: 'Search Amazon.co.uk', field: true }]), 'How do I find a wedding gift?'))).toEqual({
      evidence: 'Search Amazon.co.uk',
      answer: 'Type what you want in the "Search Amazon.co.uk" box.',
      target: '#search',
    });
  });

  it('falls back only when the current real page no longer has the expected control', () => {
    expect(recordedExampleAnswer(request(outline('gov.uk', [{ selector: '#other', label: 'Continue' }]), 'How do I renew my passport?'))).toEqual({ evidence: '', answer: CANT_FIND });
  });
});

describe('video answer attempts', () => {
  it('retries a real live answer three times, then records a marked example instead of abandoning the goal', () => {
    expect(videoAnswerAttempts({ live: true, real: true, standIn: false, story: false })).toEqual(['normal', 'normal', 'normal', 'recorded-example']);
  });

  it('uses a recorded example for the no-key review, but keeps the empty answer only for explicit stand-in tests', () => {
    expect(videoAnswerAttempts({ live: false, real: true, standIn: false, story: false })).toEqual(['normal', 'normal', 'normal']);
    expect(videoAnswerAttempts({ live: true, real: true, standIn: true, story: false })).toEqual(['normal', 'normal', 'normal']);
    expect(videoAnswerAttempts({ live: false, real: false, standIn: false, story: true })).toEqual(['normal', 'normal', 'normal']);
  });
});

describe('the consent helper', () => {
  /** A fake page: each frame has buttons by name, and a click on one is noted. */
  function fake(frames: { buttons: string[]; broken?: boolean }[]): { clicked: string[]; waited: number[]; page: Parameters<typeof dismissConsent>[0] } {
    const clicked: string[] = [];
    const waited: number[] = [];
    const page = {
      wait: (ms: number): Promise<void> => {
        waited.push(ms);
        return Promise.resolve();
      },
      frames: (): ConsentFrame[] =>
        frames.map((frame) => ({
          rejectButton: (name: RegExp) => {
            const found = frame.buttons.find((label) => name.test(label));
            return {
              isVisible: () => (frame.broken === true ? Promise.reject(new Error('Frame detached')) : Promise.resolve(found !== undefined)),
              click: () => {
                clicked.push(found ?? '');
                return Promise.resolve();
              },
            };
          },
        })),
    };
    return { clicked, waited, page };
  }

  it('presses "Reject all" and never a button that says yes', async () => {
    const { clicked, page } = fake([{ buttons: ['Accept all', 'Reject all', 'Manage options'] }]);
    expect(await dismissConsent(page)).toBe(1);
    expect(clicked).toEqual(['Reject all']);
    for (const yes of ['Accept all', 'Accept additional cookies', 'Yes, I agree', 'I agree', 'Agree and continue', 'Accept analytics cookies', 'Allow all cookies']) expect(REJECT_BUTTON.test(yes)).toBe(false);
    for (const no of ['Reject additional cookies', 'Decline', 'I do not agree', 'Reject analytics cookies', 'Allow essential cookies only']) expect(REJECT_BUTTON.test(no)).toBe(true);
  });

  it('presses a site\'s own wording in a frame, and is fine with a broken frame', async () => {
    const { clicked, page } = fake([{ buttons: [], broken: true }, { buttons: ['I do not agree'] }]);
    expect(await dismissConsent(page, 2, 1)).toBe(1);
    expect(clicked).toEqual(['I do not agree']);
  });

  it('gives 0 after a few tries when the page has no message', async () => {
    const { clicked, waited, page } = fake([{ buttons: ['Search'] }]);
    expect(await dismissConsent(page, 3, 5)).toBe(0);
    expect(clicked).toEqual([]);
    expect(waited).toEqual([5, 5, 5]);
  });
});
