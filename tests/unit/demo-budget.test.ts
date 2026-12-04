// Checks the demo video's time budget, its labels, and the narration of its slides (tasks 28.1 and 41.1).
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_LIMIT_S,
  budgetLines,
  budgetOf,
  budgetTotal,
  CUT_ORDER,
  demoPlan,
  fitToBudget,
  fittedTime,
  MAX_SPEEDUP,
  maxSpeed,
  MIN_KEY_MOMENT_S,
  narrationEstimate,
  NEVER_CUT,
  PAUSE_S,
  sceneBudget,
  SCENE_BUDGET,
  siteLabel,
  SUBMISSION_SCENES,
} from '../../tools/demo-budget.ts';
import { CAPTIONS } from '../../tools/demo-captions.ts';
import { checkRun, MAX_VIDEO_S, NARRATION, planScenes, SLIDE_HOLD_S } from '../../tools/demo-narration.ts';
import { realSitesFor, REAL_SITES } from '../../tools/demo-real-sites.ts';
import { INVITATION, KIRO_NUMBERS, SLIDES } from '../../tools/demo-slides.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';

const flags = (...each: string[]): ReadonlySet<string> => new Set(each);
const fast = { footage: 20, cardEnd: 1, moments: [{ from: 10, to: 13 }, { from: 17, to: 20 }] };

describe('demo time budget', () => {
  it('adds up to at most 170 s with the title slide and the two real-website scenes of the story', () => {
    expect(BUDGET_LIMIT_S).toBeLessThan(MAX_VIDEO_S);
    expect(budgetTotal(true)).toBeLessThanOrEqual(BUDGET_LIMIT_S);
    expect(SCENE_BUDGET.some((each) => each.scene === 'Title')).toBe(true);
    expect(demoPlan(flags('--real-sites')).scenes.filter((name) => name.startsWith('Real website'))).toHaveLength(2);
    expect(budgetLines().join('\n')).toContain('Real website: gov.uk');
  });

  it('works out a scene as intro, time to the key moment, narration, and a pause of 1.2 s', () => {
    expect(PAUSE_S).toBe(1.2);
    expect(sceneBudget({ intro: 1.5, toKey: 3, narration: 5 })).toBeCloseTo(10.7, 6);
    expect(sceneBudget({ intro: 0.5, toKey: 0, narration: 3 })).toBeCloseTo(4.7, 6);
  });

  it('gives no scene less than both narration parts plus the 1.2 s pause', () => {
    expect(SLIDE_HOLD_S).toBe(1.7);
    for (const row of SCENE_BUDGET) {
      const line = NARRATION.find((each) => each.scene === row.scene);
      expect(row.seconds).toBeGreaterThanOrEqual(narrationEstimate(line?.before ?? '') + narrationEstimate(line?.after ?? '') + 1.2);
      // The scene is also never shorter than that once planned, for a card scene and for a slide.
      for (const slide of [true, false]) {
        const [scene] = planScenes([{ name: row.scene, footage: 0.5, cardEnd: slide ? 0 : 1, before: 2, after: 3, slide }]);
        expect(scene?.duration).toBeGreaterThanOrEqual(2 + 3 + 1.2);
      }
    }
  });

  it('has one row for each narrated scene, and the merged 8 s-style "Warnings" scene', () => {
    expect(SCENE_BUDGET.map((each) => each.scene)).toEqual(NARRATION.map((each) => each.scene));
    expect(budgetOf('Warnings')).toBeDefined();
    expect(SCENE_BUDGET.map((each) => each.scene)).not.toContain('The real PayPal');
  });

  it('never plays any stretch faster than 2x, and plays key moments at 1x', () => {
    expect(MAX_SPEEDUP).toBe(2);
    for (const budget of [8, 10, 12, 14, 18]) {
      const fit = fitToBudget({ ...fast, budget, tail: PAUSE_S });
      expect(maxSpeed(fit)).toBeLessThanOrEqual(MAX_SPEEDUP);
      for (const key of fast.moments) {
        const played = fit.segments.filter((each) => each.from >= key.from && each.to <= key.to);
        expect(played.every((each) => each.speed === 1)).toBe(true);
        expect(played.reduce((sum, each) => sum + each.to - each.from, 0)).toBeGreaterThanOrEqual(Math.min(MIN_KEY_MOMENT_S, key.to - key.from) - 0.001);
      }
    }
  });

  it('stays over its budget instead of speeding up past 2x, and keeps the pause at 1x', () => {
    const fit = fitToBudget({ ...fast, budget: 6, tail: PAUSE_S });
    expect(maxSpeed(fit)).toBeLessThanOrEqual(MAX_SPEEDUP);
    expect(fit.over).toBeGreaterThan(0);
    const last = fit.segments[fit.segments.length - 1];
    expect(last).toMatchObject({ speed: 1, to: 20 });
    expect((last?.to ?? 0) - (last?.from ?? 0)).toBeGreaterThanOrEqual(PAUSE_S - 0.001);
    expect(fitToBudget({ footage: 8, cardEnd: 1, moments: [], budget: 10 }).segments).toEqual([{ from: 0, to: 8, speed: 1 }]);
  });
});

describe('fitted time', () => {
  it('says when a moment of the footage shows after fitting', () => {
    const fit = { segments: [{ from: 0, to: 4, speed: 1 }, { from: 4, to: 10, speed: 2 }, { from: 10, to: 13, speed: 1 }], length: 10, over: 0 };
    expect(fittedTime(fit, 2)).toBe(2);
    expect(fittedTime(fit, 10)).toBe(7);
    expect(fittedTime(fit, 11)).toBe(8);
  });
});

describe('the plan of a run', () => {
  const names = (set: ReadonlySet<string>): readonly string[] => demoPlan(set).scenes;
  const realCount = (set: ReadonlySet<string>): number => names(set).filter((name) => name.startsWith('Real website')).length;

  it('keeps the scenes that must never be cut, and cuts only the scenes in the cut order', () => {
    const wanted = names(flags('--real-sites'));
    for (const name of NEVER_CUT) expect(wanted).toContain(name);
    expect(wanted.slice(0, 3)).toEqual(['Title', 'Then and now', 'Meet Margaret']);
    const cut = SCENE_BUDGET.filter((each) => each.cut === true).map((each) => each.scene);
    expect(cut.every((name) => CUT_ORDER.includes(name))).toBe(true);
    for (const name of cut) expect(wanted).not.toContain(name);
  });

  it('has 2 real-website scenes by default, and 6 with --more-sites or --full', () => {
    expect(realCount(flags())).toBe(0);
    expect(realCount(flags('--real-sites'))).toBe(2);
    expect(realCount(flags('--live'))).toBe(2);
    expect(realCount(flags('--real-sites', '--more-sites'))).toBe(6);
    expect(realCount(flags('--more-sites'))).toBe(6);
    expect(realCount(flags('--full'))).toBe(6);
    expect(realSitesFor(false).map((site) => site.scene)).toEqual(names(flags('--real-sites')).filter((name) => name.startsWith('Real website')));
    expect(realSitesFor(true)).toHaveLength(REAL_SITES.length);
    expect(REAL_SITES.filter((site) => site.extra === true).map((site) => site.scene)).toEqual(['Real website: nhs.uk', 'Real website: bbc.co.uk', 'Real website: ageuk.org.uk', 'Real website: nationwide.co.uk']);
  });

  it('leaves "My details" out of the default plan, keeps it in --full, and adds up to at most 160 s (task 36.1)', () => {
    for (const set of [flags('--real-sites'), flags('--live'), flags('--real-sites', '--more-sites')]) expect(names(set)).not.toContain('My details');
    expect(names(flags('--full'))).toContain('My details');
    const kept = ['Title', 'Then and now', 'Meet Margaret', 'Real website: gov.uk', 'The passport form', 'Real website: amazon.co.uk', 'A fake PayPal', 'Everything it does', 'Under the hood', 'Built with Kiro', 'Closing'];
    for (const name of kept) expect(names(flags('--live'))).toContain(name);
    expect(budgetTotal(true)).toBeLessThanOrEqual(160);
    expect(budgetLines().join('\n')).toContain('My details');
    expect(budgetLines().join('\n')).toMatch(/My details.*not in this run: cut, only with --full/);
  });

  it('makes a no-brand submission cut from original local pages, in its own video file', () => {
    const submission = demoPlan(flags('--submission'));
    expect(submission.submission).toBe(true);
    expect(submission.scenes).toEqual(SUBMISSION_SCENES);
    expect(submission.realSites).toBe(false);
    expect(submission.video).toBe('kindly-ghost-submission.mp4');
    expect(submission.subtitles).toBe('kindly-ghost-submission.srt');
    expect(submission.poster).toBe('kindly-ghost-submission-poster.png');
    expect(submission.lengthStop).toBe(true);
    expect(budgetTotal(false, flags('--submission'))).toBeLessThanOrEqual(BUDGET_LIMIT_S);
  });

  it('records every scene with --full, skips the length stop, and writes its own files', () => {
    const full = demoPlan(flags('--full'));
    expect(full.scenes).toEqual(SCENE_BUDGET.filter((each) => each.submission !== true).map((each) => each.scene));
    expect(full.lengthStop).toBe(false);
    expect(full.video).toBe('kindly-ghost-demo-full.mp4');
    expect(full.subtitles).toBe('kindly-ghost-demo-full.srt');
    const normal = demoPlan(flags('--real-sites'));
    expect(normal.video).toBe('kindly-ghost-demo.mp4');
    expect(normal.subtitles).toBe('kindly-ghost-demo.srt');
    expect(normal.lengthStop).toBe(true);
    const audio = [{ name: 'A', hasLine: true, hasAudio: true }];
    expect(checkRun({ scenes: audio, total: 400, narrate: true, allowSilent: false, allowLong: false, full: true })).toMatchObject({ stop: false, tooLong: false });
    expect(checkRun({ scenes: audio, total: 400, narrate: true, allowSilent: false, allowLong: false })).toMatchObject({ stop: true, tooLong: true });
  });
});

describe('demo labels', () => {
  it('says "Our demo page" for local pages and "Real website: <host>" for real ones', () => {
    expect(siteLabel(null)).toBe('Our demo page');
    expect(siteLabel('www.gov.uk')).toBe('Real website: www.gov.uk');
  });
});

describe('the slides', () => {
  const slideScenes = SLIDES.map((each) => each.scene);
  const lines = NARRATION.filter((each) => slideScenes.includes(each.scene));

  it('tell the story: three slides, her passport and her present, the fishy website, then four slides at the end (task 42.1)', () => {
    expect(slideScenes).toEqual(['Title', 'Then and now', 'Meet Margaret', 'Everything it does', 'Under the hood', 'Built with Kiro', 'Closing']);
    expect(demoPlan(flags('--real-sites')).scenes).toEqual([
      'Title',
      'Then and now',
      'Meet Margaret',
      'Real website: gov.uk',
      'The passport form',
      'Real website: amazon.co.uk',
      'A fake PayPal',
      'Everything it does',
      'Under the hood',
      'Built with Kiro',
      'Closing',
    ]);
    expect(lines).toHaveLength(7);
    for (const slide of SLIDES) {
      if (slide.captionId !== undefined) expect(CAPTIONS.some((each) => each.id === slide.captionId && each.scene === slide.scene)).toBe(true);
    }
    // The user's note: a story, not bullet points. Her slide is the invitation, and the scenes after it say what she needs.
    expect(SLIDES.find((slide) => slide.scene === 'Meet Margaret')?.lines).toEqual(expect.arrayContaining([...INVITATION]));
    expect(NARRATION.find((each) => each.scene === 'Real website: amazon.co.uk')?.before).toMatch(/^What about shopping\?/);
    expect(NARRATION.find((each) => each.scene === 'A fake PayPal')?.before).toMatch(/^Now imagine a fishy website/);
    for (const each of NARRATION.slice(0, 7)) expect(each.before).not.toMatch(/^(Next|Then|Last|Finally),/);
  });

  it('use plain, calm words on screen, and the technical words only on the two slides for the judges', () => {
    for (const slide of SLIDES) {
      for (const text of [slide.title, ...slide.lines, ...(slide.items ?? []).flat()]) {
        // The grade formula scores sentences. A label of one to three words, such as "Passport", is a name, not a sentence.
        const domain = /\b[a-z0-9]+\.com\b/.exec(text)?.[0];
        if (!['kiro', 'tech'].includes(slide.layout) && text.split(/\s+/).length >= 4) expect(checkPlainLanguage(text, domain === undefined ? {} : { domain }).ok, text).toBe(true);
        expect(text).not.toMatch(/!/);
        expect(findMicrosoftMarks(text)).toEqual([]);
        expect(text.match(/\b[A-Z]{2,}\b/g)?.filter((word) => !['OK', 'ID', 'PIN', 'AI', 'API', 'DOM', 'MCP', 'LLM', 'UI', 'JSON'].includes(word)) ?? [], text).toEqual([]);
      }
    }
  });

  it('keep the numbers on the slide "Built with Kiro" true to the spec, the hooks, and the property tests', () => {
    const spec = (name: string): string => readFileSync(new URL(`../../.kiro/specs/kindly-ghost/${name}`, import.meta.url), 'utf8');
    const requirements = spec('requirements.md');
    expect(requirements.match(/^### Requirement \d+:/gm)).toHaveLength(KIRO_NUMBERS.requirements);
    expect(requirements.slice(requirements.indexOf('### Requirement 1:')).match(/^\d+\. (WHEN|THE|IF|WHILE|WHERE)\b/gm)).toHaveLength(KIRO_NUMBERS.criteria);
    expect(spec('design.md').match(/^### Property \d+:/gm)).toHaveLength(KIRO_NUMBERS.properties);
    expect(spec('tasks.md').match(/^- \[[ x]\] \d+\. /gm)).toHaveLength(KIRO_NUMBERS.tasks);
    expect(readdirSync(new URL('../../.kiro/hooks/', import.meta.url)).filter((name) => name.endsWith('.json'))).toHaveLength(KIRO_NUMBERS.hooks);
    expect(readdirSync(new URL('../../tests/property/', import.meta.url)).filter((name) => /^property-\d+\.test\.ts$/.test(name))).toHaveLength(KIRO_NUMBERS.testedProperties);
  });

  it.each(lines.map((each) => [each.scene, each.before, each.after, each.caption] as const))('"%s" narration is plain, calm, and truthful', (_scene, before, after, caption) => {
    for (const text of [before, after, caption]) {
      expect(checkPlainLanguage(text).ok).toBe(true);
      expect(text).not.toMatch(/!|\d+\s?%/);
      expect(text).not.toMatch(/clippit|merlin|office assistant|microsoft/i);
    }
    // The public submission video has no outside assistant character names.
    for (const text of [before, after, caption]) expect(findMicrosoftMarks(text)).toEqual([]);
  });
});
