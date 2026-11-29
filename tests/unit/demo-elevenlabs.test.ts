// Checks the ElevenLabs voice of the demo recorder (task 34.1). Fakes only: no test makes a real request or uses a real key.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CHARACTER_WARNING,
  chooseVoiceId,
  DEFAULT_VOICE_ID,
  ELEVENLABS_MODEL_ID,
  ElevenLabsStopError,
  elevenLabsBody,
  elevenLabsConflict,
  elevenLabsPlan,
  elevenLabsUrl,
  elevenLabsVoiceKey,
  KEY_REJECTED_MESSAGE,
  LIMIT_MESSAGE,
  missingKeyLines,
  requestElevenLabs,
  VOICE_SETTINGS,
  type ElevenLabsDeps,
} from '../../tools/demo-elevenlabs.ts';
import { cachedNarration, checkRun, makeLogger, RETRY_WAITS_MS, wavSeconds } from '../../tools/demo-narration.ts';

/** A made-up key in the shape of an ElevenLabs key. */
const FAKE_KEY = `sk_${'a1b2c3d4'.repeat(6)}`;
const BEFORE = 'Margaret presses "Continue" on an empty form.';
const AFTER = 'The Ghost offers help once, calmly.';

interface Call {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** A fake fetch that answers with the given replies in turn, and keeps each call. */
function fakeDeps(replies: { status: number; body?: unknown; audio?: Buffer }[]): { deps: ElevenLabsDeps; calls: Call[]; waits: number[] } {
  const calls: Call[] = [];
  const waits: number[] = [];
  let next = 0;
  const deps: ElevenLabsDeps = {
    fetch: (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body });
      const reply = replies[Math.min(next++, replies.length - 1)] ?? { status: 500 };
      const audio = reply.audio ?? Buffer.alloc(0);
      return Promise.resolve({
        status: reply.status,
        ok: reply.status >= 200 && reply.status < 300,
        arrayBuffer: () => Promise.resolve(audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer),
        json: () => (reply.body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(reply.body)),
      });
    },
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
  return { deps, calls, waits };
}

/** One second of 24 kHz mono 16-bit PCM. */
const ONE_SECOND = Buffer.alloc(24_000 * 2, 1);

describe('the ElevenLabs request', () => {
  it('posts to the text-to-speech URL with the key only in the xi-api-key header', async () => {
    const { deps, calls } = fakeDeps([{ status: 200, audio: ONE_SECOND }]);
    const wav = await requestElevenLabs(BEFORE, { nextText: AFTER }, FAKE_KEY, DEFAULT_VOICE_ID, deps);
    expect(calls).toHaveLength(1);
    const [call] = calls as [Call];
    expect(call.url).toBe(`https://api.elevenlabs.io/v1/text-to-speech/${DEFAULT_VOICE_ID}?output_format=pcm_24000`);
    expect(call.headers['xi-api-key']).toBe(FAKE_KEY);
    expect(call.headers['Content-Type']).toBe('application/json');
    expect(call.url).not.toContain(FAKE_KEY);
    expect(call.body).not.toContain(FAKE_KEY);
    // The raw PCM comes back as a 24 kHz mono WAV file of the same length.
    expect(wavSeconds(wav)).toBeCloseTo(1, 3);
  });

  it('sends the text, the model, the slow calm voice settings, and the text around the part', () => {
    expect(VOICE_SETTINGS).toEqual({ stability: 0.6, similarity_boost: 0.75, style: 0, speed: 0.9 });
    expect(elevenLabsBody(BEFORE, { nextText: AFTER })).toEqual({ text: BEFORE, model_id: ELEVENLABS_MODEL_ID, voice_settings: VOICE_SETTINGS, next_text: AFTER });
    expect(elevenLabsBody(AFTER, { previousText: BEFORE })).toMatchObject({ previous_text: BEFORE });
    expect(elevenLabsBody(AFTER)).not.toHaveProperty('previous_text');
    expect(ELEVENLABS_MODEL_ID).toBe('eleven_multilingual_v2');
    expect(elevenLabsUrl('a b')).toContain('/a%20b?');
  });

  it('tries a 429 or 503 up to three times, then gives the audio', async () => {
    const { deps, calls, waits } = fakeDeps([{ status: 429 }, { status: 503 }, { status: 429 }, { status: 200, audio: ONE_SECOND }]);
    await requestElevenLabs(BEFORE, {}, FAKE_KEY, DEFAULT_VOICE_ID, deps);
    expect(calls).toHaveLength(4);
    expect(waits).toEqual([...RETRY_WAITS_MS]);
  });
});

describe('the plain error messages', () => {
  it('says that the key was not accepted on a 401, with no retry', async () => {
    const { deps, calls } = fakeDeps([{ status: 401, body: { detail: { status: 'invalid_api_key', message: `bad ${FAKE_KEY}` } } }]);
    const failure = requestElevenLabs(BEFORE, {}, FAKE_KEY, DEFAULT_VOICE_ID, deps);
    await expect(failure).rejects.toThrow('ElevenLabs did not accept the key');
    await expect(failure).rejects.toBeInstanceOf(ElevenLabsStopError);
    expect(calls).toHaveLength(1);
    expect(KEY_REJECTED_MESSAGE).toContain('ElevenLabs did not accept the key');
  });

  it('says that the limit is reached after a 429 that keeps coming back', async () => {
    const { deps, calls } = fakeDeps([{ status: 429 }]);
    await expect(requestElevenLabs(BEFORE, {}, FAKE_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow('ElevenLabs limit reached, nothing already made is lost, run the same command again');
    expect(calls).toHaveLength(RETRY_WAITS_MS.length + 1);
  });

  it('says that the limit is reached on a quota error, even when it comes as a 401, with no retry', async () => {
    const { deps, calls } = fakeDeps([{ status: 401, body: { detail: { status: 'quota_exceeded' } } }]);
    await expect(requestElevenLabs(BEFORE, {}, FAKE_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow(LIMIT_MESSAGE);
    expect(calls).toHaveLength(1);
  });

  it('keeps the key out of every message, including an unknown failure', async () => {
    const { deps } = fakeDeps([{ status: 500, body: { detail: { message: FAKE_KEY } } }]);
    const error = await requestElevenLabs(BEFORE, {}, FAKE_KEY, DEFAULT_VOICE_ID, deps).then(
      () => new Error('no error'),
      (caught: unknown) => caught as Error,
    );
    expect(error.message).toBe('The ElevenLabs speech request failed with HTTP 500. ElevenLabs says: [key]');
    expect(error.message).not.toContain(FAKE_KEY);
  });

  it('removes the key from every logged line, shaped like a key or set in the environment', () => {
    const lines: string[] = [];
    const logger = makeLogger(['', FAKE_KEY], { log: (line) => lines.push(line), error: (line) => lines.push(line) });
    logger.log(`key ${FAKE_KEY} here`);
    logger.error(new Error(`failed with ${FAKE_KEY}`));
    logger.log(`another key ${'sk_'}${'z9'.repeat(15)}`);
    expect(lines.join('\n')).not.toMatch(/sk_[\w-]{20,}/);
    expect(lines.join('\n')).toContain('[key]');
    expect(missingKeyLines().join('\n')).toContain('read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY');
  });
});

describe('the flag conflicts and the voice id', () => {
  it('refuses --elevenlabs with --narrate, --mac-voice, or --fake-narration, and allows --real-sites and --live', () => {
    for (const other of ['--narrate', '--mac-voice', '--fake-narration']) {
      expect(elevenLabsConflict(new Set(['--elevenlabs', other]))).toContain(other);
    }
    expect(elevenLabsConflict(new Set(['--elevenlabs', '--real-sites', '--live']))).toBeNull();
    expect(elevenLabsConflict(new Set(['--narrate']))).toBeNull();
  });

  it('uses the default voice, takes a voice id from the environment, and refuses an odd one', () => {
    expect(chooseVoiceId(undefined)).toEqual({ voiceId: DEFAULT_VOICE_ID });
    expect(chooseVoiceId('  ')).toEqual({ voiceId: DEFAULT_VOICE_ID });
    expect(chooseVoiceId('abcDEF1234567890')).toEqual({ voiceId: 'abcDEF1234567890' });
    expect(chooseVoiceId('../x?y=1')).toHaveProperty('error');
  });
});

describe('the request count and the cache', () => {
  it('counts the requests and the characters of the parts that are not in the cache, and warns above 3,000', () => {
    const plan = elevenLabsPlan([
      { text: BEFORE, kept: false },
      { text: AFTER, kept: true },
      { text: 'x'.repeat(10), kept: false },
    ]);
    expect(plan.requests).toBe(2);
    expect(plan.characters).toBe(BEFORE.length + 10);
    expect(plan.lines.some((line) => line.startsWith('WARNING'))).toBe(false);
    const big = elevenLabsPlan([{ text: 'y'.repeat(CHARACTER_WARNING + 1), kept: false }]);
    expect(big.lines.some((line) => line.startsWith('WARNING'))).toBe(true);
    expect(elevenLabsPlan([{ text: 'y'.repeat(CHARACTER_WARNING), kept: false }]).lines.some((line) => line.startsWith('WARNING'))).toBe(false);
  });

  it('keys the cache by voice, model, settings, and the text around a part, and never by a key', () => {
    const base = elevenLabsVoiceKey(DEFAULT_VOICE_ID, { nextText: AFTER });
    expect(base).toContain(DEFAULT_VOICE_ID);
    expect(base).toContain(ELEVENLABS_MODEL_ID);
    expect(base).toContain('"speed":0.9');
    expect(elevenLabsVoiceKey('otherVoice123', { nextText: AFTER })).not.toBe(base);
    expect(elevenLabsVoiceKey(DEFAULT_VOICE_ID, { nextText: 'Something else.' })).not.toBe(base);
    expect(base).not.toContain('sk_');
  });

  it('makes no second request for a part that is in the cache', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'kindly-ghost-eleven-'));
    try {
      const { deps, calls } = fakeDeps([{ status: 200, audio: ONE_SECOND }]);
      const voice = elevenLabsVoiceKey(DEFAULT_VOICE_ID, { nextText: AFTER });
      const ask = (text: string): Promise<Buffer> => requestElevenLabs(text, { nextText: AFTER }, FAKE_KEY, DEFAULT_VOICE_ID, deps);
      expect((await cachedNarration(dir, 'scene-before', BEFORE, ask, voice)).fromCache).toBe(false);
      expect((await cachedNarration(dir, 'scene-before', BEFORE, ask, voice)).fromCache).toBe(true);
      expect(calls).toHaveLength(1);
      // A different voice setting or neighbour text is new audio.
      expect((await cachedNarration(dir, 'scene-before', BEFORE, ask, elevenLabsVoiceKey('otherVoice123', { nextText: AFTER }))).fromCache).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('the run check with ElevenLabs', () => {
  it('stops with no video when a part has no audio, and names ElevenLabs', () => {
    const check = checkRun({
      scenes: [{ name: 'A scene', hasLine: true, hasAudio: false, reason: KEY_REJECTED_MESSAGE }],
      total: 100,
      narrate: true,
      allowSilent: false,
      allowLong: false,
      voice: 'ElevenLabs speech',
      limitMessage: LIMIT_MESSAGE,
    });
    expect(check.stop).toBe(true);
    expect(check.lines.join(' ')).toContain('ElevenLabs speech: ElevenLabs did not accept the key');
    expect(check.lines.join(' ')).not.toContain('Gemini');
    const limit = checkRun({ scenes: [{ name: 'A scene', hasLine: true, hasAudio: false, reason: LIMIT_MESSAGE }], total: 100, narrate: true, allowSilent: false, allowLong: false, voice: 'ElevenLabs speech', limitMessage: LIMIT_MESSAGE });
    expect(limit.reason).toBe(LIMIT_MESSAGE);
  });
});
