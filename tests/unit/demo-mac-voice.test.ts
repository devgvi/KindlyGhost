// The macOS voice and the loudness of the demo sound (task 30.2). Pure parts only, with a fake `say` and a
// fake ffmpeg runner. No test calls any API.
import { describe, expect, it } from 'vitest';
import {
  fakeWav,
  LOUDNORM,
  MAC_ONLY_MESSAGE,
  macVoiceScenes,
  macVoiceUnavailable,
  macWav,
  normaliseArgs,
  parseMeanVolume,
  pickMacVoice,
  quietWarning,
  voiceFilter,
  wavSeconds,
} from '../../tools/demo-narration.ts';

const listing = (...lines: string[]): string => lines.map((line) => `${line}    # Hello! My name is ${line.split(' ')[0]}.`).join('\n');
const row = (name: string, locale = 'en_US'): string => `${name.padEnd(20)} ${locale}`;

describe('pickMacVoice', () => {
  it('takes the first name of Samantha, Ava, Allison, Serena, Daniel that is installed', () => {
    expect(pickMacVoice(listing(row('Daniel', 'en_GB'), row('Serena', 'en_GB'), row('Allison')))).toBe('Allison');
    expect(pickMacVoice(listing(row('Daniel', 'en_GB'), row('Samantha'), row('Ava')))).toBe('Samantha');
  });

  it('puts Premium, then Enhanced, before the plain voice of the same name', () => {
    const all = listing(row('Samantha'), row('Samantha (Enhanced)'), row('Samantha (Premium)'));
    expect(pickMacVoice(all)).toBe('Samantha (Premium)');
    expect(pickMacVoice(listing(row('Samantha'), row('Samantha (Enhanced)')))).toBe('Samantha (Enhanced)');
  });

  it('ignores voices that are not English, and gives null when none is listed (the default voice)', () => {
    expect(pickMacVoice(listing(row('Samantha', 'it_IT'), row('Albert')))).toBeNull();
    expect(pickMacVoice('')).toBeNull();
  });
});

describe('macVoiceUnavailable', () => {
  it('only allows darwin', () => {
    expect(macVoiceUnavailable('darwin')).toBeNull();
    expect(macVoiceUnavailable('linux')).toBe(MAC_ONLY_MESSAGE);
    expect(macVoiceUnavailable('win32')).toBe(MAC_ONLY_MESSAGE);
  });
});

describe('macVoiceScenes', () => {
  const scenes = [
    { name: 'A', hasLine: true, hasGeminiAudio: true },
    { name: 'B', hasLine: true, hasGeminiAudio: false },
    { name: 'Slide', hasLine: false, hasGeminiAudio: false },
  ];

  it('with --narrate keeps the cached Gemini audio and fills only the gaps', () => {
    expect(macVoiceScenes(scenes, true)).toEqual(['B']);
  });

  it('with --mac-voice alone covers every scene that has a line', () => {
    expect(macVoiceScenes(scenes, false)).toEqual(['A', 'B']);
  });

  it('does not count a scene without a narration line', () => {
    expect(macVoiceScenes([{ name: 'Slide', hasLine: false, hasGeminiAudio: false }], false)).toEqual([]);
  });
});

describe('macWav', () => {
  it('runs say, then ffmpeg to 24 kHz mono, and reads the WAV; the text follows --', async () => {
    const calls: { tool: string; args: string[] }[] = [];
    const wav = fakeWav('Hello there my friend');
    const tools = {
      say: (args: string[]) => (calls.push({ tool: 'say', args }), Promise.resolve()),
      ffmpeg: (args: string[]) => (calls.push({ tool: 'ffmpeg', args }), Promise.resolve()),
    };
    const result = await macWav('-Hello.', 'Samantha', '/tmp/kg-test-scratch', tools, () => Promise.resolve(wav));
    expect(result).toBe(wav);
    expect(calls.map((call) => call.tool)).toEqual(['say', 'ffmpeg']);
    expect(calls[0]?.args).toEqual(['-v', 'Samantha', '-o', '/tmp/kg-test-scratch.aiff', '--', '-Hello.']);
    expect(calls[1]?.args).toEqual(expect.arrayContaining(['-ar', '24000', '-ac', '1']));
  });

  it('leaves out -v for the default voice', async () => {
    let said: string[] = [];
    const tools = { say: (args: string[]) => ((said = args), Promise.resolve()), ffmpeg: () => Promise.resolve() };
    await macWav('Hi.', null, '/tmp/kg-test-scratch', tools, () => Promise.resolve(Buffer.alloc(0)));
    expect(said).not.toContain('-v');
  });
});

describe('loudness', () => {
  it('normalises a voice to -16 LUFS with a true peak of -1.5 dB, in a step before the mix', () => {
    expect(LOUDNORM).toContain('I=-16');
    expect(LOUDNORM).toContain('TP=-1.5');
    expect(normaliseArgs('in.wav', 'out.wav')).toEqual(expect.arrayContaining(['-i', 'in.wav', '-af', `${LOUDNORM},aresample=48000`, 'out.wav']));
    expect(voiceFilter(1, 'a0', 1_234.4)).toBe('[1:a]aresample=48000,aformat=channel_layouts=mono,adelay=1234:all=1[a0]');
  });

  it('makes the test tone about -20 dB, which is far above the old -34 dB', () => {
    const wav = fakeWav('one two three four five six seven eight nine ten');
    expect(wavSeconds(wav)).toBeGreaterThan(3);
    const samples = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
    const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length) / 32768;
    expect(20 * Math.log10(rms)).toBeGreaterThan(-21);
    expect(20 * Math.log10(rms)).toBeLessThan(-19);
  });

  it('reads the mean volume from volumedetect, and warns below -30 dB only', () => {
    const text = '[Parsed_volumedetect_0 @ 0x1] mean_volume: -34.0 dB\n[Parsed_volumedetect_0 @ 0x1] max_volume: -28.6 dB';
    expect(parseMeanVolume(text)).toBe(-34);
    expect(parseMeanVolume('nothing here')).toBeNull();
    expect(quietWarning(-34)).toContain('very quiet');
    expect(quietWarning(-30.1)).not.toBeNull();
    expect(quietWarning(-30)).toBeNull();
    expect(quietWarning(-22)).toBeNull();
  });
});
