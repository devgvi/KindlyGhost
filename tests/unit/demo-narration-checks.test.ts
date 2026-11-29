// Checks that the demo video does not go out silent or too long (task 29.1). No test calls any API:
// the speech requests use fake functions.
import { describe, expect, it } from 'vitest';
import {
  checkRun,
  DAILY_LIMIT_MESSAGE,
  DailyLimitError,
  narrateAll,
  planScenes,
  requestSpeech,
  slidePad,
  SLIDE_HOLD_S,
  type SceneAudio,
  type SpeechDeps,
} from '../../tools/demo-narration.ts';

const KEY = `AIza${'z'.repeat(35)}`;
const scene = (name: string, hasAudio: boolean, hasLine = true, reason?: string): SceneAudio => ({ name, hasLine, hasAudio, reason });
const base = { narrate: true, allowSilent: false, allowLong: false, total: 100 };

describe('checkRun', () => {
  it('lets a run with audio everywhere and a fitting length write the video', () => {
    expect(checkRun({ ...base, scenes: [scene('A', true), scene('B', true)] })).toMatchObject({ missing: [], stop: false, tooLong: false, lines: [] });
  });

  it('stops when a scene with a line has no audio, and names it with the reason', () => {
    const result = checkRun({ ...base, scenes: [scene('A', true), scene('B', false, true, 'The speech request failed with HTTP 429.')] });
    expect(result.stop).toBe(true);
    expect(result.missing).toEqual(['B']);
    expect(result.reason).toContain('HTTP 429');
    expect(result.reason).toContain('run the same command again');
    expect(result.lines.join('\n')).toContain('"B"');
  });

  it('does not count a scene that has no narration line', () => {
    expect(checkRun({ ...base, scenes: [scene('A', true), scene('Slide', false, false)] })).toMatchObject({ missing: [], stop: false });
  });

  it('writes the video with --allow-silent, and still lists the scene', () => {
    const result = checkRun({ ...base, allowSilent: true, scenes: [scene('B', false)] });
    expect(result).toMatchObject({ missing: ['B'], stop: false });
    expect(result.lines.join('\n')).toContain('"B"');
  });

  it('gives the plain message for a daily quota', () => {
    const result = checkRun({ ...base, scenes: [scene('B', false, true, DAILY_LIMIT_MESSAGE)] });
    expect(result.reason).toBe(DAILY_LIMIT_MESSAGE);
    expect(result.stop).toBe(true);
  });

  it('ignores missing audio without --narrate', () => {
    expect(checkRun({ ...base, narrate: false, scenes: [scene('B', false)] })).toMatchObject({ missing: [], stop: false });
  });

  it.each([
    [175, false, false],
    [175.1, true, true],
  ])('a --narrate total of %s s: too long %s, stops %s', (total, tooLong, stop) => {
    const result = checkRun({ ...base, total, scenes: [scene('A', true)] });
    expect(result).toMatchObject({ tooLong, stop });
    expect(checkRun({ ...base, total, allowLong: true, scenes: [scene('A', true)] }).stop).toBe(false);
  });

  it('warns over 180 s in any mode, and stops only with --narrate', () => {
    const plain = checkRun({ ...base, narrate: false, total: 180.1, scenes: [] });
    expect(plain).toMatchObject({ tooLong: true, stop: false });
    expect(plain.lines[0]).toContain('180');
    expect(checkRun({ ...base, total: 180.1, scenes: [] }).stop).toBe(true);
    expect(checkRun({ ...base, total: 180.1, allowLong: true, scenes: [] })).toMatchObject({ tooLong: true, stop: false });
  });

  it('lets each flag lift only its own check', () => {
    const scenes = [scene('B', false)];
    expect(checkRun({ ...base, total: 190, allowSilent: true, scenes }).stop).toBe(true);
    expect(checkRun({ ...base, total: 190, allowLong: true, scenes }).stop).toBe(true);
    expect(checkRun({ ...base, total: 190, allowSilent: true, allowLong: true, scenes }).stop).toBe(false);
  });
});

describe('speech retries', () => {
  const reply = (status: number, body: unknown = {}): ReturnType<SpeechDeps['fetch']> => Promise.resolve({ status, ok: status < 300, json: () => Promise.resolve(body) });

  it('stops at once, with the plain message, on a daily-quota 429', async () => {
    let calls = 0;
    const deps: SpeechDeps = { fetch: () => (calls++, reply(429, { error: { message: 'Quota exceeded for GenerateRequestsPerDayPerProjectPerModel' } })), sleep: () => Promise.resolve() };
    const error = await requestSpeech('Hi.', KEY, deps).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DailyLimitError);
    expect((error as Error).message).toBe(DAILY_LIMIT_MESSAGE);
    expect(calls).toBe(1);
  });

  it('retries a plain 429 three times', async () => {
    let calls = 0;
    const deps: SpeechDeps = { fetch: () => (calls++, reply(429, { error: { message: 'Slow down' } })), sleep: () => Promise.resolve() };
    await expect(requestSpeech('Hi.', KEY, deps)).rejects.toThrow('HTTP 429');
    expect(calls).toBe(4);
  });

  it('tries each scene without audio once more at the end, after a wait', async () => {
    const log: string[] = [];
    const calls = new Map<string, number>();
    const get = (name: string): Promise<string> => {
      const count = (calls.get(name) ?? 0) + 1;
      calls.set(name, count);
      log.push(name);
      return name === 'B' && count === 1 ? Promise.reject(new Error('HTTP 503')) : name === 'C' ? Promise.reject(new Error('HTTP 429')) : Promise.resolve(name);
    };
    const waits: number[] = [];
    const { done, failed } = await narrateAll(['A', 'B', 'C'], get, { sleep: (ms) => (waits.push(ms), Promise.resolve()), wait: 7 });
    expect([...done.keys()].sort()).toEqual(['A', 'B']);
    expect(Object.fromEntries(failed)).toEqual({ C: 'HTTP 429' });
    expect(log).toEqual(['A', 'B', 'C', 'B', 'C']);
    expect(waits).toEqual([7]);
  });

  it('after a daily limit, asks the rest offline, with no end-of-run retry', async () => {
    const seen: string[] = [];
    const get = (name: string, offline: boolean): Promise<string> => {
      seen.push(`${name}:${offline}`);
      return name === 'A' ? Promise.reject(new DailyLimitError(DAILY_LIMIT_MESSAGE)) : Promise.resolve(name);
    };
    const waits: number[] = [];
    const { done, failed } = await narrateAll(['A', 'B'], get, { sleep: (ms) => (waits.push(ms), Promise.resolve()) });
    expect(seen).toEqual(['A:false', 'B:true']);
    expect([...done.keys()]).toEqual(['B']);
    expect(failed.get('A')).toBe(DAILY_LIMIT_MESSAGE);
    expect(waits).toEqual([]);
  });
});

describe('a still slide', () => {
  const holdOf = (footage: number, before: number | null, after: number | null): number => {
    const pad = slidePad(footage, 5, before ?? after);
    return planScenes([{ name: 'Slide', footage: footage + pad, cardEnd: 0, before, after, slide: true }])[0]?.hold ?? NaN;
  };

  it('holds until 1.2 s after its narration ends, for a long and a short narration', () => {
    expect(SLIDE_HOLD_S).toBe(1.7);
    // 0.5 s, the first part, 1 s of calm (task 42.1), the second part, then 1.2 s.
    expect(holdOf(1.5, 3, 6)).toBeCloseTo(0.5 + 3 + 1 + 6 + 1.2 - 1.5, 6);
    expect(holdOf(1.5, 1, 1) + 1.5).toBeCloseTo(0.5 + 1 + 1 + 1 + 1.2, 6);
    expect(holdOf(1.5, 1, null) + 1.5).toBeCloseTo(1 + SLIDE_HOLD_S, 6);
  });

  it('holds up to its budget when there is no narration', () => {
    expect(slidePad(1.5, 5, null)).toBeCloseTo(3.5, 6);
    expect(holdOf(1.5, null, null)).toBe(0);
  });
});
