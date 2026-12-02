// Checks the original-pages, no-brand public submission cut (task 43.1). No test records video or calls a service.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { demoPlan, SUBMISSION_SCENES } from '../../tools/demo-budget.ts';
import { CAPTIONS } from '../../tools/demo-captions.ts';
import { findVideoMarks, NARRATION } from '../../tools/demo-narration.ts';
import { SLIDES, slideHtml } from '../../tools/demo-slides.ts';

const flags = (...each: string[]): ReadonlySet<string> => new Set(each);

describe('the public submission video', () => {
  it('uses the original local passport, gift, and suspicious-message scenes in its own output files', () => {
    const plan = demoPlan(flags('--submission', '--live'));
    expect(plan.submission).toBe(true);
    expect(plan.realSites).toBe(false);
    expect(plan.scenes).toEqual(SUBMISSION_SCENES);
    expect(plan.scenes).toEqual(expect.arrayContaining(['Government passport service', 'Gift shop', 'A suspicious message']));
    expect(plan.scenes).not.toContain('Real website: gov.uk');
    expect(plan.scenes).not.toContain('Real website: amazon.co.uk');
    expect(plan.scenes).not.toContain('A fake PayPal');
    expect(plan.video).toBe('kindly-ghost-submission.mp4');
    expect(plan.subtitles).toBe('kindly-ghost-submission.srt');
  });

  it('keeps third-party marks out of the visible submission script, captions, slides, and original fixtures', () => {
    const script = NARRATION.filter((line) => SUBMISSION_SCENES.includes(line.scene)).flatMap((line) => [line.scene, line.before, line.after, line.caption]);
    const captions = CAPTIONS.filter((caption) => SUBMISSION_SCENES.includes(caption.scene)).map((caption) => caption.caption);
    const slides = SLIDES.flatMap((slide) => [slideHtml(slide), slide.title, ...slide.lines, ...(slide.items ?? []).flat()]);
    const fixtures = ['passport-start.html', 'gift-shop.html', 'sms-app.html'].map((file) => readFileSync(new URL(`../fixtures/${file}`, import.meta.url), 'utf8'));
    fixtures.push(readFileSync(new URL('../scam-pages/scam-email.html', import.meta.url), 'utf8'));
    for (const text of [...script, ...captions, ...slides, ...fixtures]) expect(findVideoMarks(text), text).toEqual([]);
  });
});
