// Checks the opening of the demo video, its slides, and the two narration parts of each scene (tasks 33.1 and 41.1).
// Pure parts only: no recording, no Gemini, no sound.
import { describe, expect, it } from 'vitest';
import { afterStartEstimate, BUDGET_LIMIT_S, budgetTotal, demoPlan, OPENING_SCENES, SCENE_BUDGET } from '../../tools/demo-budget.ts';
import { longestSilence, narrationGaps, NARRATION, parsePaintedAt, planScenes, SLIDE_GAP_S, type SceneTiming } from '../../tools/demo-narration.ts';
import { FADE_IN_SLIDES, OPENING, POSTER_AT_S, SLIDE_TIMING, SLIDES, slideHtml, WHO_FACT, WHO_SOURCE } from '../../tools/demo-slides.ts';
import { OFFER_MESSAGE } from '../../src/ui/text.ts';

/** Plans the opening slides with the lengths that a voice might give each part, in seconds. */
function opening(lengths: readonly (readonly [number, number])[]): SceneTiming[] {
  return planScenes(
    OPENING_SCENES.map((name, index) => ({
      name,
      footage: SCENE_BUDGET.find((each) => each.scene === name)?.seconds ?? 0,
      cardEnd: 0,
      before: lengths[index]?.[0] ?? 2,
      after: lengths[index]?.[1] ?? 3,
      slide: true,
      ...(SLIDE_TIMING[name] ?? {}),
    })),
  );
}
// Lengths near the ElevenLabs voice (about 0.35 s a word), and a slower voice.
const NORMAL = [[7, 4.9], [5.6, 5.6], [5.2, 5.2]] as const;
const SLOW = [[8.4, 5.9], [6.7, 6.7], [6.3, 6.3]] as const;

describe('the opening', () => {
  it('starts with 1 s of calm, says who Kindly Ghost is for and what it is, and holds each slide until 1.2 s after its words', () => {
    expect(OPENING_SCENES).toEqual(['Title', 'Then and now', 'Meet Margaret']);
    for (const lengths of [NORMAL, SLOW]) {
      const plan = opening(lengths);
      const [title] = plan;
      expect(title?.start).toBe(0);
      expect(title?.before?.start).toBe(OPENING.titleSpeechAt);
      // Task 42.1: one second between ideas.
      expect((title?.after?.start ?? 0) - (title?.before?.end ?? 0)).toBeCloseTo(SLIDE_GAP_S, 6);
      expect(SLIDE_GAP_S).toBe(1);
      for (const [index, slide] of plan.entries()) {
        expect(slide.start + slide.duration).toBeGreaterThanOrEqual((slide.narrationEnd ?? 0) + 1.2 - 1e-9);
        const next = plan[index + 1];
        if (next !== undefined) expect(next.start).toBeCloseTo(slide.start + slide.duration, 6);
      }
    }
  });

  it('has no silence longer than 4 s after the first second', () => {
    const plan = opening(NORMAL);
    const spans = plan.flatMap((each) => [each.before, each.after]).filter((each) => each !== null);
    const total = plan.reduce((sum, each) => sum + each.duration, 0);
    const gaps = narrationGaps(spans, total);
    expect(gaps[0]).toEqual({ start: 0, end: OPENING.titleSpeechAt });
    for (const gap of gaps.slice(1)) expect(gap.end - gap.start).toBeLessThanOrEqual(4);
    expect(longestSilence(spans, total).end - longestSilence(spans, total).start).toBeLessThanOrEqual(4);
  });

  it('records only the opening slides with --opening, into its own file', () => {
    const plan = demoPlan(new Set(['--opening', '--real-sites']));
    expect(plan.scenes).toEqual(['Title', 'Then and now', 'Meet Margaret']);
    expect(plan.opening).toBe(true);
    expect(plan.lengthStop).toBe(false);
    expect(plan.video).toBe('kindly-ghost-demo-opening.mp4');
    expect(demoPlan(new Set(['--real-sites'])).opening).toBe(false);
    expect(demoPlan(new Set(['--reassemble'])).reassemble).toBe(true);
  });
});

describe('the slides', () => {
  it('draw with CSS only: no script, and no flashing, shaking, turning, or growing', () => {
    for (const slide of SLIDES) {
      const html = slideHtml(slide);
      const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? '';
      expect(html).not.toMatch(/<script/i);
      expect(style).toContain('ease-in-out');
      expect(style).not.toMatch(/infinite|blink|shake|rotate|scale\(|steps\(/i);
      expect(style).not.toMatch(/@keyframes[^{]*\{\s*\d+%/);
      // Each part that fades in has its own time, in step with the narration.
      for (const at of slide.lineAt) expect(html).toContain(`animation-delay: ${at}s`);
    }
  });

  it('show the Ghost on the first frame, pointing at a button on a page, with its own offer and the fact with its source', () => {
    const title = SLIDES[0] as (typeof SLIDES)[number];
    const html = slideHtml(title);
    // The user's note on the storyboard: the first picture had no Ghost and no sign of help. The Ghost has no fade now.
    expect(html).toMatch(/<div class="ghost" aria-hidden="true"><svg/);
    expect(html).toContain('>Kindly Ghost</h1>');
    expect(html).toContain('>Continue</span>');
    expect(html).toContain(OFFER_MESSAGE);
    expect(html).toContain(WHO_FACT);
    expect(html).toContain(WHO_SOURCE);
    // The poster is a frame of the title slide after both have faded in.
    expect(POSTER_AT_S).toBeGreaterThanOrEqual(Math.max(...title.lineAt) + 1);
    expect(POSTER_AT_S).toBeLessThan(SCENE_BUDGET[0]?.seconds ?? 0);
  });

  it('never open on a page that is not drawn yet: the first frame with a dark pixel is when the page shows (task 42.1)', () => {
    const frame = (time: number, ymin: number): string => `[Parsed_metadata_1 @ 0x1] frame:0 pts:0 pts_time:${time}\n[Parsed_metadata_1 @ 0x1] lavfi.signalstats.YMIN=${ymin}\n`;
    // The live run of 2026-11-29: 3.2 s of a light, flat frame (darkest value 126) before the title slide (37).
    expect(parsePaintedAt([0, 0.5, 1, 2, 3].map((time) => frame(time, 126)).join('') + frame(3.2, 37))).toBe(3.2);
    expect(parsePaintedAt(frame(0, 37) + frame(0.5, 37))).toBe(0);
    expect(parsePaintedAt(frame(0, 126) + frame(1, 126))).toBe(0);
    expect(parsePaintedAt('')).toBe(0);
  });

  it('fade in from the scene before, except the title slide', () => {
    expect(FADE_IN_SLIDES).not.toContain('Title');
    for (const name of FADE_IN_SLIDES) expect(SLIDES.some((slide) => slide.scene === name)).toBe(true);
  });
});

describe('two narration parts in each scene', () => {
  it('gives every scene a `before` and an `after` that start the scene and the key moment', () => {
    for (const row of SCENE_BUDGET) {
      const line = NARRATION.find((each) => each.scene === row.scene);
      expect(line?.before).toBeTruthy();
      expect(line?.after).toBeTruthy();
    }
    // A scene with a key moment at 9 s says `before` at 0.5 s and `after` at 9 s.
    const [scene] = planScenes([{ name: 'S', footage: 20, cardEnd: 1, before: 3, after: 4, keyStart: 9 }]);
    expect(scene?.before?.start).toBe(0.5);
    expect(scene?.after?.start).toBe(9);
    // A key moment that comes too early waits for the first part and its 0.3 s of calm.
    expect(afterStartEstimate('A page error', false, 0)).toBeGreaterThan(1.5);
  });

  it('keeps the budget of the default plan at or under 170 s', () => {
    expect(budgetTotal(true)).toBeLessThanOrEqual(BUDGET_LIMIT_S);
  });

  it('finds the longest stretch with no narration', () => {
    const spans = [{ start: 1, end: 3 }, { start: 2, end: 4 }, { start: 8, end: 9 }];
    expect(narrationGaps(spans, 10)).toEqual([{ start: 0, end: 1 }, { start: 4, end: 8 }, { start: 9, end: 10 }]);
    expect(longestSilence(spans, 10)).toEqual({ start: 4, end: 8 });
    expect(longestSilence([], 6)).toEqual({ start: 0, end: 6 });
  });
});
