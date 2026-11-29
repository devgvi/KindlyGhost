// Checks the Ghost's own voice in the demo video (task 42.1): reading the extension's speech requests and Gemini's replies,
// placing the Ghost's lines, keeping the narrator off them, and marking them in the subtitles. No test calls any API.
import { describe, expect, it } from 'vitest';
import { buildSpeechRequest } from '../../src/helper/cloud-request.ts';
import { wavOfPcm } from '../../src/shared/pcm.ts';
import { OFFER_MESSAGE } from '../../src/ui/text.ts';
import { fitGhostLines, ghostVoiceFile, isSpeechRequest, pickGhostMacVoice, placeGhostLines, speechReply, speechTextOf, wavOfSpeechReply } from '../../tools/demo-ghost-voice.ts';
import { cuesOf, GHOST_CUE_PREFIX, MAC_VOICE_NAMES, NARRATION, planScenes, VOICE_GAP_S } from '../../tools/demo-narration.ts';

const audio = new Map([
  [OFFER_MESSAGE, { file: 'offer.wav', seconds: 3.5 }],
  ['Type what you want in the "Search" box.', { file: 'answer.wav', seconds: 2.5 }],
]);

describe('the speech requests', () => {
  it("reads the words of the extension's own speech request, and tells it from other requests", () => {
    const request = buildSpeechRequest(`  ${OFFER_MESSAGE}  `);
    expect(isSpeechRequest(request)).toBe(true);
    expect(speechTextOf(request)).toBe(OFFER_MESSAGE);
    expect(isSpeechRequest({ generationConfig: { responseJsonSchema: {} } })).toBe(false);
    expect(isSpeechRequest(null)).toBe(false);
    expect(speechTextOf({ contents: [{ parts: [{ text: '  ' }] }] })).toBeNull();
  });

  it("answers in Gemini's shape with a WAV file, and takes the WAV out of a real reply with raw sound", () => {
    const wav = wavOfPcm({ audio: Buffer.from(new Uint8Array(48_000)).toString('base64'), sampleRate: 24_000 });
    expect(wavOfSpeechReply(speechReply(wav))).toBe(wav);
    const pcm = Buffer.from(new Uint8Array(4_800)).toString('base64');
    const raw = { candidates: [{ content: { parts: [{ text: 'no sound here' }, { inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: pcm } }] } }] };
    expect(wavOfSpeechReply(raw)).toBe(wavOfPcm({ audio: pcm, sampleRate: 24_000 }));
    expect(wavOfSpeechReply({ candidates: [] })).toBeNull();
  });

  it('keeps each line by its words and its voice, and gives the Ghost a voice that is not the narrator\'s', () => {
    expect(ghostVoiceFile('/d', `${OFFER_MESSAGE} `, 'mac:Karen')).toBe(ghostVoiceFile('/d', OFFER_MESSAGE, 'mac:Karen'));
    expect(ghostVoiceFile('/d', OFFER_MESSAGE, 'mac:Karen')).not.toBe(ghostVoiceFile('/d', OFFER_MESSAGE, 'gemini:x:Sulafat'));
    const listing = 'Samantha            en_US    # Hello, my name is Samantha.\nKaren               en_AU    # Hello, my name is Karen.\n';
    expect(pickGhostMacVoice(listing, 'Samantha')).toBe('Karen');
    expect(pickGhostMacVoice('Samantha            en_US    # Hi.\n', 'Samantha')).toBeNull();
    for (const name of MAC_VOICE_NAMES) expect(pickGhostMacVoice(`${name}            en_US    # Hi.\n`, name)).toBeNull();
  });
});

describe("the Ghost's lines", () => {
  it('places a line with words by its words, and a line with no words on the next request of the scene', () => {
    const cues = [{ at: 6, text: OFFER_MESSAGE }, { at: 12, text: null }];
    const captures = [{ at: 1, text: OFFER_MESSAGE }, { at: 12.4, text: 'Type what you want in the "Search" box.' }];
    const { lines, missing } = placeGhostLines(cues, captures, audio, (at) => at, { delay: 0.3 });
    expect(missing).toEqual([]);
    expect(lines).toEqual([
      { start: 6.3, end: 9.8, text: OFFER_MESSAGE, file: 'offer.wav' },
      { start: 12.3, end: 14.8, text: 'Type what you want in the "Search" box.', file: 'answer.wav' },
    ]);
    // A line that came back with no sound is left out and named.
    expect(placeGhostLines([{ at: 2, text: 'Not said' }], [], audio, (at) => at).missing).toEqual(['Not said']);
  });

  it('moves the lines with the fitting of the footage, and never starts one before the last has ended', () => {
    const lines = [
      { start: 10, end: 13.5, text: 'a', file: 'a.wav' },
      { start: 12, end: 14, text: 'b', file: 'b.wav' },
    ];
    const fitted = fitGhostLines(lines, (at) => at / 2, 0.3);
    expect(fitted[0]).toMatchObject({ start: 5.3, end: 8.8 });
    expect(fitted[1]?.start).toBeCloseTo(8.8, 6);
    expect((fitted[1]?.end ?? 0) - (fitted[1]?.start ?? 0)).toBeCloseTo(2, 6);
  });

  it('keeps the narrator off the Ghost: the second part waits until the Ghost has spoken, and the scene lasts past it', () => {
    const [scene] = planScenes([{ name: 'S', footage: 10, cardEnd: 1, before: 4, after: 5, keyStart: 6, voices: [{ start: 6.3, end: 9.8, text: OFFER_MESSAGE }] }]);
    expect(scene?.after?.start).toBeCloseTo(9.8 + VOICE_GAP_S, 6);
    expect(scene?.voices).toEqual([{ start: 6.3, end: 9.8, text: OFFER_MESSAGE }]);
    expect(scene?.duration).toBeGreaterThan(9.8 + VOICE_GAP_S + 5);
    // The live run of 2026-11-29: the Ghost began 0.3 s before the narrator had finished. Now it waits for the `before` part.
    const [early] = planScenes([{ name: 'S', footage: 10, cardEnd: 1, before: 6, after: 3, keyStart: 6, voices: [{ start: 6.2, end: 10.8, text: OFFER_MESSAGE }, { start: 9, end: 10, text: 'next' }] }]);
    expect(early?.voices[0]).toMatchObject({ start: 6.5 + VOICE_GAP_S, end: 6.5 + VOICE_GAP_S + 4.6 });
    expect(early?.voices[1]?.start).toBeCloseTo(early?.voices[0]?.end ?? 0, 6);
    expect(early?.after?.start).toBeCloseTo((early?.voices[1]?.end ?? 0) + VOICE_GAP_S, 6);
    // A scene where the Ghost says nothing is planned as before.
    const [plain] = planScenes([{ name: 'S', footage: 10, cardEnd: 1, before: 4, after: 5, keyStart: 6 }]);
    expect(plain?.after?.start).toBe(6);
    expect(plain?.voices).toEqual([]);
  });

  it("marks the Ghost's own words in the subtitles, between the narrator's two parts", () => {
    const name = NARRATION[4]?.scene ?? '';
    const plan = planScenes([{ name, footage: 20, cardEnd: 1, before: 4, after: 5, keyStart: 6, voices: [{ start: 6.3, end: 9.8, text: OFFER_MESSAGE }] }]);
    const cues = cuesOf(plan, NARRATION);
    expect(cues.map((cue) => cue.text)).toEqual([NARRATION[4]?.before, `${GHOST_CUE_PREFIX}${OFFER_MESSAGE}`, NARRATION[4]?.after]);
    expect(cues[1]).toMatchObject({ start: 6.3, end: 9.8 });
  });
});
