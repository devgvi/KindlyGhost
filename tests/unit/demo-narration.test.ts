// Checks the demo video's narration and the tools that mix it in (task 26.3): the script file, the
// cache key, the scene timing, the SRT file, and the handling of the key. No test calls any API.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cachedNarration,
  cuesOf,
  fakeWav,
  makeLogger,
  NAMED_ONCE,
  narrationKey,
  NARRATION,
  planScenes,
  requestSpeech,
  srtOf,
  wavSeconds,
  type SpeechDeps,
} from '../../tools/demo-narration.ts';
import { CAPTIONS } from '../../tools/demo-captions.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';

const FAKE_KEY = `AIza${'z'.repeat(35)}`;

describe('demo narration script', () => {
  it('has the shape of demo/narration.json, with a scene for each caption', async () => {
    const saved = JSON.parse(await readFile(new URL('../../demo/narration.json', import.meta.url), 'utf8').catch(() => JSON.stringify(NARRATION))) as unknown[];
    expect(saved).toEqual(NARRATION.map(({ scene, caption, before, after, narration }) => ({ scene, caption, before, after, narration })));
    const scenes = NARRATION.map((each) => each.scene);
    expect(new Set(scenes).size).toBe(scenes.length);
    for (const caption of CAPTIONS) expect(scenes).toContain(caption.scene);
  });

  it.each(NARRATION.map((each) => [each.scene, each.before, each.after] as const))('"%s" has a short plain `before` and `after`, both calm', (scene, before, after) => {
    // Task 41.1: a `before` part tells what she does on the way to the key moment, such as clicking the Ghost and asking,
    // so it may have up to 24 words (it was 14 when `before` was only said over the title card).
    for (const [part, text, most, sentences] of [['before', before, 24, 2], ['after', after, 34, 3]] as const) {
      const domain = /\b[a-z0-9]+\.com\b/.exec(text)?.[0];
      expect(checkPlainLanguage(text, domain === undefined ? {} : { domain }).ok).toBe(true);
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(most);
      expect(text.split(/(?<=[.?])\s+/).length).toBeLessThanOrEqual(sentences);
      expect(text).not.toMatch(/!|\b[A-Z]{2,}\b/);
      expect(findMicrosoftMarks(text)).toEqual(scene === NAMED_ONCE.scene && part === NAMED_ONCE.part ? [NAMED_ONCE.name] : []);
    }
  });

  it('names the old helper once in the whole video, and in no caption (task 41.1)', () => {
    const spoken = NARRATION.flatMap((each) => [each.before, each.after]).join(' ');
    expect(spoken.match(new RegExp(NAMED_ONCE.name, 'gi'))).toHaveLength(1);
    expect(NARRATION.find((each) => each.scene === NAMED_ONCE.scene)?.[NAMED_ONCE.part]).toContain(NAMED_ONCE.name);
    for (const text of [...NARRATION.map((each) => each.caption), ...CAPTIONS.map((each) => each.caption)]) expect(findMicrosoftMarks(text)).toEqual([]);
  });

  it('gives every scene a `before` and an `after`, and `narration` is the two together', () => {
    for (const each of NARRATION) {
      expect(each.before.length).toBeGreaterThan(0);
      expect(each.after.length).toBeGreaterThan(0);
      expect(each.narration).toBe(`${each.before} ${each.after}`);
    }
  });
});

describe('narration cache', () => {
  it('keys the audio by text, voice, and model', () => {
    const key = narrationKey('Hello there.');
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(narrationKey('Hello there.')).toBe(key);
    expect(narrationKey('Hello there!')).not.toBe(key);
    expect(narrationKey('Hello there.', 'Other')).not.toBe(key);
    expect(narrationKey('Hello there.', undefined, 'other-model')).not.toBe(key);
  });

  it('reuses a kept file and asks again only when the text changes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'narration-'));
    try {
      let asked = 0;
      const ask = (text: string): Promise<Buffer> => {
        asked += 1;
        return Promise.resolve(fakeWav(text));
      };
      expect((await cachedNarration(dir, '01-a', 'One two three.', ask)).fromCache).toBe(false);
      expect((await cachedNarration(dir, '01-a', 'One two three.', ask)).fromCache).toBe(true);
      expect(asked).toBe(1);
      expect((await cachedNarration(dir, '01-a', 'One two three four.', ask)).fromCache).toBe(false);
      expect(asked).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('scene timing', () => {
  const plan = planScenes([
    { name: 'Short', footage: 20, cardEnd: 2, before: 2, after: 3, keyStart: 8 },
    { name: 'Long', footage: 6, cardEnd: 2, before: 3, after: 6, keyStart: 3 },
    { name: 'Silent', footage: 4, cardEnd: 2, before: null, after: null },
  ]);

  it('starts `before` 0.5 s into the scene and `after` at the key moment, inside the scene', () => {
    expect(plan[0]).toMatchObject({ start: 0, duration: 20, hold: 0, before: { start: 0.5, end: 2.5 }, after: { start: 8, end: 11 }, narrationStart: 0.5, narrationEnd: 11 });
    for (const scene of plan) {
      if (scene.narrationEnd !== null) expect(scene.narrationEnd).toBeLessThan(scene.start + scene.duration);
    }
  });

  it('holds the last frame when the narration is longer than the footage, and starts `after` when `before` is done', () => {
    expect(plan[1]?.start).toBe(20);
    // before 0.5 to 3.5, then 1 s of calm (task 42.1), so after starts at 4.5 (the key moment at 3 is too early) and ends at 10.5, plus 0.6 s of calm.
    expect(plan[1]?.before?.start).toBeCloseTo(20.5, 6);
    expect(plan[1]?.after?.start).toBeCloseTo(24.5, 6);
    expect(plan[1]?.duration).toBeCloseTo(11.1, 6);
    expect(plan[1]?.hold).toBeCloseTo(5.1, 6);
    expect(plan[2]).toMatchObject({ hold: 0, before: null, after: null, narrationStart: null, narrationEnd: null });
    expect(plan[2]?.start).toBeCloseTo(31.1, 6);
  });

  it('makes every scene at least as long as both parts plus the 1.2 s pause', () => {
    for (const [before, after, keyStart] of [[1, 1, 0], [2, 5, 1], [4, 9, 30], [0.5, 12, 2]] as const) {
      for (const slide of [true, false]) {
        const [scene] = planScenes([{ name: 'S', footage: 0.5, cardEnd: slide ? 0 : 1, before, after, slide, keyStart }]);
        expect(scene?.duration).toBeGreaterThanOrEqual(before + after + 1.2 - 1e-9);
      }
    }
  });

  it('measures the fake narration at about 0.35 s for each word', () => {
    expect(wavSeconds(fakeWav('one two three four five six seven eight nine ten'))).toBeCloseTo(3.5, 1);
  });
});

describe('narration at the key moment', () => {
  const times = (keyStart: number | undefined, footage = 20, before: number | null = 2, after: number | null = 5) => {
    const [scene] = planScenes([{ name: 'S', footage, cardEnd: 1, before, after, keyStart }]);
    return { before: scene?.before?.start ?? null, after: scene?.after?.start ?? null };
  };

  it('starts `before` at 0.5 s and `after` at the key moment, but not before `before` ends and 1 s has passed (task 42.1)', () => {
    expect(times(8)).toEqual({ before: 0.5, after: 8 });
    expect(times(0.2)).toEqual({ before: 0.5, after: 3.5 });
    expect(times(undefined)).toEqual({ before: 0.5, after: 3.5 });
    expect(times(8, 20, null, null)).toEqual({ before: null, after: null });
    expect(times(8, 20, null, 4)).toEqual({ before: null, after: 8 });
  });

  it('holds the last frame instead of starting `after` early, so it stays on the key moment', () => {
    const [scene] = planScenes([{ name: 'S', footage: 20, cardEnd: 1, before: 2, after: 5, keyStart: 18 }]);
    expect(scene?.after).toEqual({ start: 18, end: 23 });
    expect(scene?.hold).toBeCloseTo(3.6, 6);
  });
});

describe('SRT file', () => {
  it('numbers each cue, two for each scene, and gives its start and end times', () => {
    const plan = planScenes([{ name: 'Stuck on a form', footage: 10, cardEnd: 2, before: 2.25, after: 3, keyStart: 5 }]);
    const script = [{ scene: 'Stuck on a form', caption: 'c', before: 'Margaret is stuck.', after: 'The Ghost helps.', narration: 'Margaret is stuck. The Ghost helps.' }];
    expect(srtOf(cuesOf(plan, script))).toBe('1\n00:00:00,500 --> 00:00:02,750\nMargaret is stuck.\n\n2\n00:00:05,000 --> 00:00:08,000\nThe Ghost helps.\n');
  });
});

describe('the key', () => {
  it('never reaches a logged line, or the error of a failed request', async () => {
    const lines: string[] = [];
    const logger = makeLogger(FAKE_KEY, { log: (line) => lines.push(line), error: (line) => lines.push(line) });
    logger.log(`Using ${FAKE_KEY} now`);
    logger.error(new Error(`Bad key ${FAKE_KEY}`), { header: FAKE_KEY });
    logger.log('A different key AIza' + 'q'.repeat(30));
    expect(lines.join('\n')).not.toContain(FAKE_KEY);
    expect(lines.join('\n')).not.toMatch(/AIza/);

    const seen: string[] = [];
    const waits: number[] = [];
    const deps: SpeechDeps = {
      fetch: (_url, init) => {
        seen.push(init.headers['x-goog-api-key'] ?? '');
        return Promise.resolve({ status: 503, ok: false, json: () => Promise.resolve({}) });
      },
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    };
    const error = await requestSpeech('Hello there.', FAKE_KEY, deps).catch((caught: unknown) => caught);
    expect(String((error as Error).message)).not.toContain(FAKE_KEY);
    expect(seen).toHaveLength(4);
    expect(waits).toHaveLength(3);
  });
});
