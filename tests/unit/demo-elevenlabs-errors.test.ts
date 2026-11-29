// Checks the ElevenLabs error reasons, the retry without a refused option, and the voice check (task 35.1).
// Fakes only: no test makes a real request or uses a real key.
import { describe, expect, it } from 'vitest';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { wavOfPcm } from '../../src/shared/pcm.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import {
  cacheKeyCandidates,
  checkElevenLabsVoice,
  CHECK_TEXT,
  DEFAULT_VOICE_ID,
  DETAIL_MAX_CHARS,
  DROPPED_LINES,
  elevenLabsBody,
  elevenLabsUrl,
  elevenLabsVoiceKey,
  KEY_REJECTED_MESSAGE,
  mp3ToWavArgs,
  newSession,
  readErrorInfo,
  requestElevenLabs,
  VOICE_NOT_ALLOWED_MESSAGE,
  VOICE_NOT_FOUND_MESSAGE,
  voiceCheckLines,
  type DroppableOption,
  type ElevenLabsDeps,
  type SpeechContext,
} from '../../tools/demo-elevenlabs.ts';
import { scrub, wavSeconds } from '../../tools/demo-narration.ts';

const ELEVEN_KEY = `sk_${'a1b2c3d4'.repeat(6)}`;
const GEMINI_KEY = `AIza${'k'.repeat(35)}`;
const BOTH = [ELEVEN_KEY, GEMINI_KEY];
const CONTEXT: SpeechContext = { previousText: 'The line before.', nextText: 'The line after.' };
const ONE_SECOND = Buffer.alloc(24_000 * 2, 1);

interface Call {
  url: string;
  body: Record<string, unknown>;
}

/** A fake fetch that answers with the given replies in turn, and keeps each call. */
function fake(replies: { status: number; body?: unknown }[]): { deps: ElevenLabsDeps; calls: Call[]; lines: string[]; converted: Buffer[] } {
  const calls: Call[] = [];
  const lines: string[] = [];
  const converted: Buffer[] = [];
  let next = 0;
  const deps: ElevenLabsDeps = {
    fetch: (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
      const reply = replies[Math.min(next++, replies.length - 1)] ?? { status: 500 };
      return Promise.resolve({
        status: reply.status,
        ok: reply.status === 200,
        arrayBuffer: () => Promise.resolve(ONE_SECOND.buffer.slice(ONE_SECOND.byteOffset, ONE_SECOND.byteOffset + ONE_SECOND.byteLength) as ArrayBuffer),
        json: () => (reply.body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(reply.body)),
      });
    },
    sleep: () => Promise.resolve(),
    secrets: [GEMINI_KEY],
    log: (line) => lines.push(line),
    mp3ToWav: (mp3) => {
      converted.push(mp3);
      return Promise.resolve(Buffer.from(wavOfPcm({ audio: ONE_SECOND.toString('base64'), sampleRate: 24_000 }), 'base64'));
    },
  };
  return { deps, calls, lines, converted };
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

describe('the reason of an error reply', () => {
  it('reads detail.status and detail.message', async () => {
    const info = await readErrorInfo({ json: () => Promise.resolve({ detail: { status: 'voice_not_found', message: 'No such voice.' } }) });
    expect(info).toMatchObject({ status: 'voice_not_found', message: 'No such voice.', text: 'voice_not_found: No such voice.' });
  });

  it('reads the list form of a validation error: detail[].loc and detail[].msg', async () => {
    const detail = [
      { loc: ['body', 'voice_settings', 'speed'], msg: 'Input should be at most 1.2', type: 'less_than_equal' },
      { loc: ['query', 'output_format'], msg: 'Input should be a valid format', type: 'enum' },
    ];
    const info = await readErrorInfo({ json: () => Promise.resolve({ detail }) });
    expect(info.text).toBe('body.voice_settings.speed: Input should be at most 1.2; query.output_format: Input should be a valid format');
  });

  it('cuts each value to 200 characters, and gives an empty reason for an unreadable body', async () => {
    const long = 'x'.repeat(500);
    const info = await readErrorInfo({ json: () => Promise.resolve({ detail: { status: long, message: long } }) });
    expect(info.status).toHaveLength(DETAIL_MAX_CHARS);
    expect(info.message).toHaveLength(DETAIL_MAX_CHARS);
    const list = await readErrorInfo({ json: () => Promise.resolve({ detail: [{ loc: [long], msg: long }] }) });
    expect(list.text.split(': ').every((part) => part.length <= DETAIL_MAX_CHARS)).toBe(true);
    expect((await readErrorInfo({ json: () => Promise.reject(new Error('not json')) })).text).toBe('');
  });

  it('removes both keys from the reason, also when a key would be cut in two', async () => {
    const reply = { detail: { status: 'bad', message: `${'y'.repeat(190)} ${ELEVEN_KEY} and ${GEMINI_KEY}` } };
    const info = await readErrorInfo({ json: () => Promise.resolve(reply) }, BOTH);
    expect(info.text).not.toContain(ELEVEN_KEY);
    expect(info.text).not.toContain(GEMINI_KEY);
    expect(info.text).not.toMatch(/sk_[\w-]{4}|AIza/);
    expect(scrub(`a ${GEMINI_KEY}`, BOTH)).toBe('a [key]');
    // The reason reaches the thrown message of a failed request, scrubbed.
    const { deps } = fake([{ status: 500, body: reply }]);
    const message = await requestElevenLabs('Hi.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, deps).catch(reasonOf);
    expect(message).toContain('HTTP 500. ElevenLabs says: bad: ');
    expect(message).not.toMatch(/sk_[\w-]{4}|AIza/);
  });

  it('prints the reason of a stopping failure through the log, and keeps the plain message', async () => {
    const { deps, lines } = fake([{ status: 401, body: { detail: { status: 'invalid_api_key', message: `Bad ${ELEVEN_KEY}` } } }]);
    await expect(requestElevenLabs('Hi.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow(KEY_REJECTED_MESSAGE);
    expect(lines).toEqual(['ElevenLabs says (HTTP 401): invalid_api_key: Bad [key]']);
  });

  it('stops on a missing voice, also by its older name, and on a voice that the plan cannot use', async () => {
    for (const status of ['voice_not_found', 'voice_does_not_exist']) {
      const { deps, calls } = fake([{ status: 400, body: { detail: { status, message: 'No voice.' } } }]);
      await expect(requestElevenLabs('Hi.', CONTEXT, ELEVEN_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow(VOICE_NOT_FOUND_MESSAGE);
      expect(calls).toHaveLength(1);
    }
    const { deps } = fake([{ status: 402, body: { detail: { status: 'paid_plan_required', message: 'Free users cannot use library voices via the API.' } } }]);
    await expect(requestElevenLabs('Hi.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow(VOICE_NOT_ALLOWED_MESSAGE);
  });
});

describe('the retry without the refused option', () => {
  const refusals: readonly [DroppableOption, number, unknown][] = [
    ['output_format', 400, { detail: { status: 'invalid_output_format', message: 'The output_format pcm_24000 needs a paid plan.' } }],
    ['speed', 400, { detail: { status: 'invalid_voice_settings', message: 'The speed must be between 0.7 and 1.2.' } }],
    ['previous_text', 422, { detail: [{ loc: ['body', 'previous_text'], msg: 'Input should be a valid string', type: 'string_type' }] }],
    ['next_text', 422, { detail: [{ loc: ['body', 'next_text'], msg: 'Input should be a valid string', type: 'string_type' }] }],
    ['voice_settings', 400, { detail: { status: 'invalid_voice_settings', message: 'Those voice_settings are not allowed.' } }],
  ];

  it.each(refusals)('leaves out %s once, keeps the rest, says so in one line, and keys the audio by the request that worked', async (option, status, body) => {
    const session = newSession();
    const { deps, calls, lines, converted } = fake([{ status, body }, { status: 200 }]);
    const wav = await requestElevenLabs('Hello there.', CONTEXT, ELEVEN_KEY, DEFAULT_VOICE_ID, deps, { session });
    expect(calls).toHaveLength(2);
    expect(wavSeconds(wav)).toBeCloseTo(1, 3);
    expect(lines).toEqual([DROPPED_LINES[option]]);
    expect(session.dropped).toEqual([option]);
    expect(session.used).toEqual([option]);
    const [first, second] = calls as [Call, Call];
    expect(first.url).toBe(elevenLabsUrl(DEFAULT_VOICE_ID));
    expect(first.body).toEqual(elevenLabsBody('Hello there.', CONTEXT));
    expect(second.url).toBe(elevenLabsUrl(DEFAULT_VOICE_ID, [option]));
    expect(second.body).toEqual(elevenLabsBody('Hello there.', CONTEXT, [option]));
    // The retry changes only the named option.
    expect(second.body).toHaveProperty('text', 'Hello there.');
    expect(second.body).toHaveProperty('model_id', first.body.model_id);
    if (option === 'output_format') {
      expect(second.url).toContain('output_format=mp3_44100_128');
      expect(converted).toHaveLength(1);
    } else {
      expect(second.url).toBe(first.url);
      expect(converted).toHaveLength(0);
    }
    if (option === 'speed') expect(second.body.voice_settings).toEqual({ stability: 0.6, similarity_boost: 0.75, style: 0 });
    if (option === 'voice_settings') expect(second.body).not.toHaveProperty('voice_settings');
    if (option === 'previous_text') expect(second.body).toMatchObject({ next_text: CONTEXT.nextText });
    if (option === 'previous_text') expect(second.body).not.toHaveProperty('previous_text');
    if (option === 'next_text') expect(second.body).toMatchObject({ previous_text: CONTEXT.previousText });
    if (option === 'next_text') expect(second.body).not.toHaveProperty('next_text');
    // The cache key of the retried request differs from the original, and a re-run finds it.
    const original = elevenLabsVoiceKey(DEFAULT_VOICE_ID, CONTEXT);
    const retried = elevenLabsVoiceKey(DEFAULT_VOICE_ID, CONTEXT, [option]);
    expect(retried).not.toBe(original);
    expect(cacheKeyCandidates(DEFAULT_VOICE_ID, CONTEXT, newSession())).toEqual(expect.arrayContaining([original, retried]));
  });

  it('asks the next requests without the option from the start, and does not retry twice', async () => {
    const session = newSession();
    const refusal = { detail: { status: 'invalid_voice_settings', message: 'The speed is wrong.' } };
    const { deps, calls } = fake([{ status: 400, body: refusal }, { status: 200 }, { status: 200 }]);
    await requestElevenLabs('One.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, deps, { session });
    await requestElevenLabs('Two.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, deps, { session });
    expect(calls).toHaveLength(3);
    expect(calls[2]?.body).toEqual(elevenLabsBody('Two.', {}, ['speed']));
    // A retry that fails too is the end: one retry only, and the option is not kept as left out.
    const again = newSession();
    const failing = fake([{ status: 400, body: refusal }, { status: 400, body: refusal }]);
    await expect(requestElevenLabs('Three.', {}, ELEVEN_KEY, DEFAULT_VOICE_ID, failing.deps, { session: again })).rejects.toThrow('HTTP 400. ElevenLabs says: invalid_voice_settings: The speed is wrong.');
    expect(failing.calls).toHaveLength(2);
    expect(again.dropped).toEqual([]);
  });

  it('does not retry a 400 that names no option of the request', async () => {
    const { deps, calls } = fake([{ status: 400, body: { detail: { status: 'max_character_limit_exceeded', message: 'Too long.' } } }]);
    await expect(requestElevenLabs('Hi.', CONTEXT, ELEVEN_KEY, DEFAULT_VOICE_ID, deps)).rejects.toThrow('HTTP 400. ElevenLabs says: max_character_limit_exceeded: Too long.');
    expect(calls).toHaveLength(1);
  });

  it('turns MP3 audio into a 24 kHz mono WAV file with this ffmpeg command', () => {
    expect(mp3ToWavArgs('in.mp3', 'out.wav')).toEqual(['-hide_banner', '-loglevel', 'error', '-y', '-i', 'in.mp3', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', 'out.wav']);
  });
});

describe('the voice check', () => {
  it('makes exactly one request with the check text, and says that the voice works with the length', async () => {
    const { deps, calls } = fake([{ status: 200 }]);
    const check = await checkElevenLabsVoice(ELEVEN_KEY, DEFAULT_VOICE_ID, deps);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual(elevenLabsBody(CHECK_TEXT));
    expect(CHECK_TEXT).toBe('Hello, this is a test.');
    expect(check.ok).toBe(true);
    const lines = voiceCheckLines(check, DEFAULT_VOICE_ID, 'demo/voice-check.wav');
    expect(lines[0]).toBe('ElevenLabs voice works. The test audio is 1.0 s long.');
    expect(lines.join(' ')).toContain('demo/voice-check.wav');
  });

  it('prints the HTTP status, detail.status, and detail.message of a failure, with one request and no retry', async () => {
    const refusal = { detail: { status: 'invalid_voice_settings', message: `The speed is wrong. ${GEMINI_KEY}` } };
    const { deps, calls, lines: logged } = fake([{ status: 400, body: refusal }, { status: 200 }]);
    const check = await checkElevenLabsVoice(ELEVEN_KEY, DEFAULT_VOICE_ID, deps);
    expect(calls).toHaveLength(1);
    expect(logged).toEqual([]);
    const lines = voiceCheckLines(check, DEFAULT_VOICE_ID, 'demo/voice-check.wav');
    expect(lines).toContain('HTTP status: 400');
    expect(lines).toContain('detail.status: invalid_voice_settings');
    expect(lines).toContain('detail.message: The speed is wrong. [key]');
    expect(lines.join('\n')).not.toMatch(/ElevenLabs voice works|sk_[\w-]{4}|AIza/);
  });

  it('gives the plain next step for a voice that is not found, and one request only', async () => {
    const { deps, calls } = fake([{ status: 400, body: { detail: { status: 'voice_not_found', message: 'A voice with that ID does not exist.' } } }]);
    const lines = voiceCheckLines(await checkElevenLabsVoice(ELEVEN_KEY, DEFAULT_VOICE_ID, deps), DEFAULT_VOICE_ID, 'x.wav');
    expect(calls).toHaveLength(1);
    expect(lines).toContain(VOICE_NOT_FOUND_MESSAGE);
    expect(lines).toContain('detail.status: voice_not_found');
  });
});

describe('the new messages', () => {
  it('are plain, calm, and free of Microsoft marks', () => {
    const texts = [...Object.values(DROPPED_LINES), VOICE_NOT_FOUND_MESSAGE, VOICE_NOT_ALLOWED_MESSAGE, KEY_REJECTED_MESSAGE];
    for (const text of texts) {
      // The name of the environment variable is a setting name that the user types, not a word to read.
      const shown = text.replaceAll('ELEVENLABS_VOICE_ID', 'the voice setting');
      expect(checkPlainLanguage(shown).ok, text).toBe(true);
      expect(text).not.toContain('!');
      expect(findMicrosoftMarks(text)).toEqual([]);
      expect(shown.split(/\P{L}+/u).filter((word) => /^\p{Lu}{2,}$/u.test(word) && !['OK', 'ID', 'PIN'].includes(word))).toEqual([]);
    }
  });
});
