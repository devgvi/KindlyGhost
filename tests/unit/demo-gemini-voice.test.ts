// Checks the calm Gemini voice with one request for each scene (task 33.2). Pure parts only: the fakes
// stand in for Gemini and ffmpeg, so no test calls any API or uses a key.
import { describe, expect, it } from 'vitest';
import { SPEECH_VOICE_NAME } from '../../src/shared/constants.ts';
import { SCENE_BUDGET } from '../../tools/demo-budget.ts';
import {
  chooseSplit,
  cutPoints,
  fakePairWav,
  fakeWav,
  NARRATION,
  NARRATION_STYLE,
  narrationRequest,
  pairText,
  parseSilences,
  PAUSE_CUE,
  requestNote,
  scenesToRequest,
  speakScene,
  wavSeconds,
} from '../../tools/demo-narration.ts';
import { SLIDE_TIMING, SLIDES } from '../../tools/demo-slides.ts';

const BEFORE = 'Margaret presses "Continue" on an empty form.';
const AFTER = 'The Ghost offers help once, calmly.';

describe('the speech request body', () => {
  it('holds the text with a long pause, the calm style apart from it, and the voice Sulafat', () => {
    const body = narrationRequest(pairText(BEFORE, AFTER));
    const part = body.contents[0].parts[0];
    expect(part.text).toBe(`${BEFORE} ${PAUSE_CUE} ${AFTER}`);
    expect(part.speech_metadata.style).toBe(NARRATION_STYLE);
    expect(NARRATION_STYLE).toMatch(/slowly.*warm.*calm.*pause between sentences/);
    // The style is never in the text, so the model cannot read it aloud.
    expect(part.text).not.toContain(NARRATION_STYLE);
    expect(body.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Sulafat');
    expect(SPEECH_VOICE_NAME).toBe('Sulafat');
  });
});

describe('the silences of ffmpeg silencedetect', () => {
  const log = [
    '[silencedetect @ 0x1] silence_start: 2.1',
    '[silencedetect @ 0x1] silence_end: 3.9 | silence_duration: 1.8',
    '[silencedetect @ 0x1] silence_start: 5.2',
    '[silencedetect @ 0x1] silence_end: 5.9 | silence_duration: 0.7',
  ].join('\n');
  it('reads each silence, and a silence still open at the end runs to the end', () => {
    expect(parseSilences(log, 8)).toEqual([{ start: 2.1, end: 3.9 }, { start: 5.2, end: 5.9 }]);
    expect(parseSilences('silence_start: -0.01\nsilence_start: 7', 8)).toEqual([{ start: 7, end: 8 }]);
    expect(parseSilences('size=N/A time=00:00:08', 8)).toEqual([]);
  });
  it('picks a clear middle silence', () => {
    expect(chooseSplit([{ start: 3.5, end: 4.9 }], 8)).toEqual({ start: 3.5, end: 4.9 });
  });
  it('picks the longest of several near the middle', () => {
    expect(chooseSplit([{ start: 3, end: 3.9 }, { start: 3.9, end: 5.4 }, { start: 5.6, end: 6.5 }], 8)).toEqual({ start: 3.9, end: 5.4 });
  });
  it('finds no split with no silence, only short ones, or only the ends', () => {
    expect(chooseSplit([], 8)).toBeNull();
    expect(chooseSplit([{ start: 3.6, end: 4.1 }], 8)).toBeNull();
    expect(chooseSplit([{ start: 0, end: 1.5 }, { start: 6.8, end: 8 }], 8)).toBeNull();
  });
  it('finds no split when the silence is far from the middle', () => {
    expect(chooseSplit([{ start: 0.6, end: 1.8 }], 8)).toBeNull();
    // Unless the first part is short, so the split is expected early.
    expect(chooseSplit([{ start: 0.6, end: 1.8 }], 8, 0.15)).not.toBeNull();
  });
  it('keeps a little of the silence on each side of the cut', () => {
    expect(cutPoints({ start: 3, end: 5 })).toEqual({ beforeEnd: 3.15, afterStart: 4.85 });
    expect(cutPoints({ start: 3, end: 3.2 })).toEqual({ beforeEnd: 3.1, afterStart: 3.1 });
  });
});

describe('one request for each scene', () => {
  // A fake Gemini: the tone of each part with a 1.2 s silence between, and the silences that ffmpeg would find.
  const asked: string[] = [];
  const fakeAsk = (text: string): Promise<Buffer> => {
    asked.push(text);
    const [before = '', after] = text.split(PAUSE_CUE).map((each) => each.trim());
    return Promise.resolve(after === undefined ? fakeWav(text) : fakePairWav(before, after));
  };
  it('cuts the pair at its silence, with one request', async () => {
    asked.length = 0;
    const lengthBefore = wavSeconds(fakeWav(BEFORE));
    const made = await speakScene(BEFORE, AFTER, { ask: fakeAsk, silences: () => Promise.resolve([{ start: lengthBefore, end: lengthBefore + 1.2 }]) });
    expect(asked).toEqual([pairText(BEFORE, AFTER)]);
    expect(made.requests).toBe(1);
    expect(wavSeconds(made.before)).toBeCloseTo(lengthBefore + 0.15, 1);
    expect(wavSeconds(made.after)).toBeCloseTo(wavSeconds(fakeWav(AFTER)) + 0.15, 1);
  });
  it('asks for the two parts apart when there is no clear split', async () => {
    asked.length = 0;
    const made = await speakScene(BEFORE, AFTER, { ask: fakeAsk, silences: () => Promise.resolve([]) });
    expect(asked).toEqual([pairText(BEFORE, AFTER), BEFORE, AFTER]);
    expect(made.requests).toBe(3);
    expect(wavSeconds(made.before)).toBeCloseTo(wavSeconds(fakeWav(BEFORE)), 3);
  });
  it('counts only the scenes with a part that is not in the cache, and prints the note', () => {
    const cache = [
      { name: 'A', kept: [true, true] },
      { name: 'B', kept: [true, false] },
      { name: 'C', kept: [false, false] },
    ];
    expect(scenesToRequest(cache)).toEqual(['B', 'C']);
    expect(requestNote(2)).toEqual([
      'This run will make 2 speech requests (one for each scene whose audio is not in the cache yet).',
      "If Gemini's daily speech limit stops the run, run the same command again later; the audio already made is kept.",
    ]);
    expect(requestNote(1)[0]).toContain('1 speech request ');
    expect(scenesToRequest(cache.slice(0, 1))).toEqual([]);
  });
});

describe('the slides that stand still', () => {
  it('fade their parts in step with the narration, so none stays unchanged for 6 s', () => {
    for (const slide of SLIDES) {
      const name = slide.scene;
      const line = NARRATION.find((each) => each.scene === name);
      const at = slide.lineAt;
      const budget = SCENE_BUDGET.find((each) => each.scene === name)?.seconds ?? 0;
      expect(at).toHaveLength(slide.lines.length);
      // Task 41.1: the first part comes in with the `before` part, or later.
      expect(at[0]).toBeGreaterThanOrEqual(SLIDE_TIMING[name]?.beforeAt ?? 0.5);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      // The first line comes in with the `before` part and the last with the `after` part, and it has fully shown before the slide ends.
      expect(at.at(-1) ?? 0).toBeGreaterThan(at[0] ?? 0);
      expect((at.at(-1) ?? 0) + 1).toBeLessThanOrEqual(budget);
      // The longest stretch with no change: the slide's start and end count as changes.
      const times = [0, ...at.map((each) => each + 1), budget];
      const still = Math.max(...times.slice(1).map((each, index) => each - Math.max(times[index] ?? 0, 0)));
      expect(still).toBeLessThan(6);
      expect(line).toBeDefined();
    }
  });
});
