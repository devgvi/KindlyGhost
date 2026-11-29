// Checks how a --live recording is kept short (task 35.2): waits for real answers play fast, and nothing else does.
import { describe, expect, it } from 'vitest';
import { answerStart, cleanDull, DULL_SPEEDUP, fitToBudget, fittedTime, MAX_SPEEDUP, maxPlainSpeed, maxSpeed, MIN_DULL_S, PAUSE_S } from '../../tools/demo-budget.ts';
import { checkRun, LIVE_LONG_ADVICE, MAX_VIDEO_S, planScenes } from '../../tools/demo-narration.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';

// A fake live scene: a 1.5 s title card, a 20.5 s wait with the spinner text, then the answer for 3 s and the 1.2 s pause.
const WAIT = { from: 1.5, to: 22 };
const ANSWER = { from: 22.3, to: 25.3 };
const scene = { footage: 26.5, cardEnd: 1.5, moments: [ANSWER], budget: 10, tail: PAUSE_S };

describe('a live scene with a long wait', () => {
  const fit = fitToBudget({ ...scene, dull: [WAIT] });

  it('is at most the wait divided by 8, plus the card, the answer, and the pause', () => {
    const wait = WAIT.to - WAIT.from;
    expect(wait).toBeGreaterThanOrEqual(20);
    expect(fit.length).toBeLessThanOrEqual(wait / DULL_SPEEDUP + scene.cardEnd + (ANSWER.to - ANSWER.from) + PAUSE_S + 0.3);
    expect(fit.over).toBe(0);
  });

  it('plays only the wait fast, and the card, the answer, and the pause at 1x', () => {
    const fast = fit.segments.filter((each) => each.speed > 1);
    expect(maxSpeed(fit)).toBe(DULL_SPEEDUP);
    expect(fast.some((each) => each.dull === true && each.from === WAIT.from && each.to === WAIT.to && each.speed === DULL_SPEEDUP)).toBe(true);
    expect(maxPlainSpeed(fit)).toBeLessThanOrEqual(MAX_SPEEDUP);
    expect(fit.segments.filter((each) => each.from >= ANSWER.from && each.to <= ANSWER.to).every((each) => each.speed === 1)).toBe(true);
    expect(fit.segments[0]).toMatchObject({ from: 0, speed: 1 });
    expect(fit.segments[fit.segments.length - 1]).toMatchObject({ speed: 1, to: scene.footage });
  });

  it('plays a wait of under 1 s as it is, and joins waits that touch', () => {
    expect(MIN_DULL_S).toBe(1);
    expect(cleanDull([{ from: 2, to: 2.8 }])).toEqual([]);
    expect(cleanDull([{ from: 9, to: 12 }, { from: 2, to: 5 }, { from: 4, to: 6 }])).toEqual([{ from: 2, to: 6 }, { from: 9, to: 12 }]);
  });
});

describe('the 2x cap', () => {
  it('still holds for the same scene without --live, which has no waiting stretch', () => {
    const fit = fitToBudget(scene);
    expect(maxSpeed(fit)).toBeLessThanOrEqual(MAX_SPEEDUP);
    expect(fit.segments.every((each) => each.dull === undefined)).toBe(true);
    expect(fit.over).toBeGreaterThan(0);
    expect(fitToBudget({ ...scene, dull: [] })).toEqual(fit);
  });

  it('holds for every stretch that is not a wait, even when a live scene is over its budget', () => {
    for (const budget of [4, 6, 8, 12, 30]) expect(maxPlainSpeed(fitToBudget({ ...scene, budget, dull: [WAIT] }))).toBeLessThanOrEqual(MAX_SPEEDUP);
  });
});

describe('the narration of a live scene', () => {
  it('starts at the moment the answer shows, not at the first key moment before the wait', () => {
    const early = { from: 1.5, to: 1.9 };
    expect(answerStart([early, ANSWER], [WAIT])).toBe(ANSWER.from);
    expect(answerStart([early, ANSWER], [])).toBe(early.from);
    expect(answerStart([], [WAIT])).toBeUndefined();
  });

  it('is placed after the fast-forwarded wait in the video, so it never talks over the spinner', () => {
    const fit = fitToBudget({ ...scene, dull: [WAIT] });
    const keyStart = fittedTime(fit, answerStart([ANSWER], [WAIT]) ?? 0);
    // The wait plays for 20.5 / 8 s, so the answer shows about 4.4 s into the scene, not 22.3 s.
    expect(keyStart).toBeCloseTo(scene.cardEnd + (WAIT.to - WAIT.from) / DULL_SPEEDUP + (ANSWER.from - WAIT.to), 1);
    const [planned] = planScenes([{ name: 'Live', footage: fit.length, cardEnd: scene.cardEnd, before: 1.5, after: 2, keyStart }]);
    expect(planned?.after?.start).toBeCloseTo(keyStart, 6);
    expect(planned?.before?.end ?? 99).toBeLessThanOrEqual(planned?.after?.start ?? 0);
  });
});

describe('a live run that is too long', () => {
  const scenes = [{ name: 'Stuck on a form', hasLine: true, hasAudio: true }];
  const longest = [
    { name: 'Careful with passwords and cards', duration: 34.5 },
    { name: 'My details', duration: 28.1 },
    { name: 'Stuck on a form', duration: 26.9 },
  ];
  const run = { scenes, total: 242.5, narrate: false, allowSilent: false, allowLong: false, live: true, longest };

  it('names the three longest scenes, gives the advice, and writes nothing', () => {
    const check = checkRun(run);
    expect(check).toMatchObject({ tooLong: true, stop: true });
    const text = check.lines.join('\n');
    expect(text).toContain('over the limit of 175 s');
    for (const each of longest) expect(text).toContain(`"${each.name}" (${each.duration.toFixed(1)} s)`);
    expect(text).toContain(`${LIVE_LONG_ADVICE}.`);
    expect(text).toContain('The video and the SRT file were not written');
  });

  it('writes the video with --allow-long, and stops for no run that fits', () => {
    expect(checkRun({ ...run, allowLong: true }).stop).toBe(false);
    expect(checkRun({ ...run, total: MAX_VIDEO_S }).stop).toBe(false);
    expect(checkRun({ ...run, live: false }).stop).toBe(false);
    expect(checkRun({ ...run, live: false }).lines.join('\n')).not.toContain(LIVE_LONG_ADVICE);
  });

  it('uses plain words', () => {
    const text = checkRun(run).lines.join(' ');
    expect(LIVE_LONG_ADVICE).toBe('Run again without --live for the real-websites scenes, or use --allow-long');
    expect(text).not.toMatch(/!/);
    expect(findMicrosoftMarks(text)).toEqual([]);
    expect(checkPlainLanguage(`${LIVE_LONG_ADVICE}.`).ok).toBe(true);
  });
});
