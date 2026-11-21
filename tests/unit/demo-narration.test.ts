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
    expect(saved).toEqual(NARRATION.map(({ scene, caption, narration }) => ({ scene, caption, narration })));
    const scenes = NARRATION.map((each) => each.scene);
    expect(new Set(scenes).size).toBe(scenes.length);
    for (const caption of CAPTIONS) expect(scenes).toContain(caption.scene);
  });

  it.each(NARRATION.map((each) => [each.scene, each.narration] as const))('"%s" is plain, calm, and short', (_scene, narration) => {
    const domain = /\b[a-z0-9]+\.com\b/.exec(narration)?.[0];
    expect(checkPlainLanguage(narration, domain === undefined ? {} : { domain }).ok).toBe(true);
    expect(narration.split(/\s+/).length).toBeLessThan(25);
    expect(narration.split(/(?<=[.?])\s+/).length).toBeLessThanOrEqual(2);
    expect(narration).not.toMatch(/!|\b[A-Z]{2,}\b/);
    expect(findMicrosoftMarks(narration)).toEqual([]);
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
    { name: 'Short', footage: 20, cardEnd: 2, narration: 5 },
    { name: 'Long', footage: 6, cardEnd: 2, narration: 9 },
    { name: 'Silent', footage: 4, cardEnd: 2, narration: null },
  ]);

  it('starts each narration 0.5 s after its title card and keeps it inside its scene', () => {
    expect(plan[0]).toMatchObject({ start: 0, duration: 20, hold: 0, narrationStart: 2.5, narrationEnd: 7.5 });
    for (const scene of plan) {
      if (scene.narrationEnd !== null) expect(scene.narrationEnd).toBeLessThan(scene.start + scene.duration);
    }
  });

  it('holds the last frame when the narration is longer than the footage', () => {
    expect(plan[1]?.start).toBe(20);
    expect(plan[1]?.hold).toBeCloseTo(2.5 + 9 + 0.4 - 6, 6);
    expect(plan[1]?.duration).toBeCloseTo(11.9, 6);
    expect(plan[2]).toMatchObject({ hold: 0, narrationStart: null, narrationEnd: null });
    expect(plan[2]?.start).toBeCloseTo(31.9, 6);
  });

  it('measures the fake narration at about 0.35 s for each word', () => {
    expect(wavSeconds(fakeWav('one two three four five six seven eight nine ten'))).toBeCloseTo(3.5, 1);
  });
});

describe('SRT file', () => {
  it('numbers each cue and gives its start and end times', () => {
    const plan = planScenes([{ name: 'Stuck on a form', footage: 10, cardEnd: 2, narration: 4.25 }]);
    const script = [{ scene: 'Stuck on a form', caption: 'c', narration: 'Margaret is stuck on a form.' }];
    expect(srtOf(cuesOf(plan, script))).toBe('1\n00:00:02,500 --> 00:00:06,750\nMargaret is stuck on a form.\n');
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
