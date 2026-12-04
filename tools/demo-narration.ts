// The narration of the demo video (task 26.3): the script, the speech request to Gemini, the cache
// of the audio files, the timing of each scene, and the SRT file. tools/record-demo.ts uses it.
// Nothing here runs at import, so the unit tests can load it.
//
// The key comes in as an argument and goes only in the x-goog-api-key header. It is never printed,
// never written to a file, and never part of an error message: every line goes through a logger
// that removes the key first (makeLogger).
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { SPEECH_MODEL_ID, SPEECH_SAMPLE_RATE, SPEECH_VOICE_NAME } from '../src/shared/constants.ts';
import { base64Bytes, bytesOf, pcmOfReply, speechWav, wavOfPcm } from '../src/shared/pcm.ts';

// ---------------------------------------------------------------------------------------------
// The script.

export interface SceneNarration {
  /** The name of the scene, as in record-demo.ts. */
  readonly scene: string;
  /** What the scene's captions say, or the line of its title card. */
  readonly caption: string;
  /** Task 33.1: a short line said at the start of the scene (0.5 s in), before the action. */
  readonly before: string;
  /** Task 33.1: a line said at the key moment, after the action starts. */
  readonly after: string;
  /** Both parts as one text, `before` then `after`. */
  readonly narration: string;
}

/** The two parts of a scene's narration. */
export const PARTS = ['before', 'after'] as const;
export type Part = (typeof PARTS)[number];

const entry = (name: string, caption: string, before: string, after: string): SceneNarration => ({ scene: name, caption, before, after, narration: `${before} ${after}` });

/** Task 43.1: the public video never names an outside product or character. */
export const VIDEO_MARKS: readonly string[] = ['Amazon', 'PayPal', 'GOV.UK', 'BBC', 'NHS', 'Nationwide', 'Age UK', 'Gemini', 'ElevenLabs', 'Chrome', 'Clippy'];

/** Returns the outside marks that appear in text meant for the public no-brand video. */
export function findVideoMarks(text: string): string[] {
  const lower = text.toLowerCase();
  return VIDEO_MARKS.filter((mark) => lower.includes(mark.toLowerCase()));
}

/**
 * The narration of each scene, in the order of the scenes in tools/demo-budget.ts. Task 33.1: each has a `before` and an `after` part.
 * Task 42.1: the story comes first: who it is for, the old idea it brings back, Margaret's wedding, her passport on gov.uk and on
 * our copy of its form, a present on amazon.co.uk, a fishy website, everything it does, the tech under the hood, and how Kiro
 * built it. The scenes after "A fake PayPal" up to "Everything it does" are only in the full tour (--full) or with --more-sites.
 */
export const NARRATION: readonly SceneNarration[] = [
  // Task 42.1: the story, told like a story, with one second between ideas.
  entry(
    'Title',
    '1 in 6 people in the world live with a disability.',
    'Many people are older, or live with a disability. For them, one hard web page can stop a simple job.',
    'Kindly Ghost is a friendly helper that shows them the next step.',
  ),
  entry(
    'Then and now',
    'Then: it popped up all the time. Now: it waits until you need it.',
    'Remember an old helper that popped up to help? People hated it, because it never stopped.',
    'Kindly Ghost brings the idea back from the dead, but it waits until you need it.',
  ),
  entry(
    'Meet Margaret',
    'A wedding in Spain, a new passport, and a present.',
    "Meet Margaret. She's 78, and her granddaughter is getting married in Spain.",
    'She needs a new passport, and a present. Her daughter Anna set up Kindly Ghost to help.',
  ),
  entry(
    'Real website: gov.uk',
    'The little Ghost waits in the corner of every page.',
    'Margaret goes to the government site to renew her passport for the wedding. The page is long, so she clicks the Ghost and asks.',
    'It lights up "Start now", and leaves the clicking to her.',
  ),
  entry(
    'The passport form',
    'Our own copy of the form, so no real details are sent.',
    "She presses it, and a long form opens. She isn't sure what to do.",
    'She never called the Ghost. It saw her waiting, offered help once, and said it out loud. Margaret reads the steps, then fills each box herself.',
  ),
  entry('Real website: amazon.co.uk', 'She asks for what she wants, not for a part of the page.', 'What about shopping? She asks the Ghost how to find a wedding present.', 'It answers out loud, and shows her where to look.'),
  entry(
    'A fake PayPal',
    'The address is paypa1.com, with a number 1.',
    'Now imagine a fishy website, a pirate copy of a real one. An email asks Margaret to pay a small fee.',
    'The page is a pirate copy. The Ghost warns her. She presses "Ask someone I trust", her phone opens a text to Anna, and she presses Send herself.',
  ),
  // The full tour only (--full): the features that the story does not show.
  entry(
    'Stuck on a form',
    'The same error twice, so the Ghost offers help once.',
    'This form says no to an empty box, twice.',
    'The same error twice is a sign of being stuck, so the Ghost offers help, once.',
  ),
  entry('Always there', 'The Ghost waits in the corner of the page. Click it, and the Ghost says hello.', 'The Ghost waits in the corner of every page.', 'Click it, and it says a friendly hello.'),
  entry('A page error', 'When the page says no, the Ghost says why.', 'The page says no to an email address.', 'The Ghost quotes the page, and says why.'),
  entry('Ask the Ghost', 'Ask a question, and the Ghost points to the answer.', 'Margaret types a question.', 'The Ghost answers, and points to the postcode box.'),
  entry(
    'My details',
    'Save your postcode once. The Ghost shows it on the right step. Press "Copy your postcode", then paste it yourself.',
    'Margaret saved her postcode once.',
    'The Ghost shows it. You copy it, then paste it yourself.',
  ),
  entry(
    'Ask the Ghost about this',
    'Select words that are hard to read, then ask the Ghost. It explains them in plain words.',
    'Some words are hard to read.',
    'Select them, and ask the Ghost. It explains them in plain words.',
  ),
  entry(
    'Careful with passwords and cards',
    'The Ghost helps with cookies and warns you about passwords. Before you type a card number, check the address bar.',
    'Next, a cookie message, a password, and a card number on a shop page.',
    'The Ghost helps you say no to cookies. Before you type a password or a card number, it gives you a calm reminder. It does not type for you, and it never rushes you.',
  ),
  entry(
    'No nagging',
    'Say no once, and the Ghost stays quiet. Quiet mode turns offers off.',
    'Margaret says no to an offer.',
    'The Ghost stays quiet for a good while. In the settings, quiet mode turns all offers off.',
  ),
  entry(
    'Warnings',
    'Real companies do not lock your screen and ask you to call. A real address. No warning.',
    'A page says the computer is locked.',
    'It gets a warning. The real paypal.com address stays calm and quiet.',
  ),
  entry(
    'Is this safe?',
    'Not sure about a message? Press "Is this safe?" The Ghost shows the signs, with words from the message. Then it helps you ask someone you trust.',
    'This email asks for gift cards.',
    'The Ghost says it looks like a scam, shows why, and helps you ask someone you trust.',
  ),
  entry('Settings', 'Someone you trust can set up the Ghost for you.', 'Someone you trust can help.', 'They can set up the Ghost for you.'),
  entry('Real website: nhs.uk', 'A real health website. We ask how to find a doctor.', 'This is a real health website. We ask how to find a doctor near us.', 'The Ghost points to the postcode box. It never clicks for you.'),
  entry('Real website: bbc.co.uk', 'A real news website. We ask where to sign in.', 'This is a real news website. We ask where to sign in.', 'The Ghost points to the answer. It never clicks for you.'),
  entry('Real website: ageuk.org.uk', 'A real charity website. We ask where to search.', 'This is a real charity website. We ask where to search.', 'The Ghost points to the answer. It never clicks for you.'),
  entry('Real website: nationwide.co.uk', 'A real bank website. We ask where to log in.', 'This is a real bank website. We ask where to log in.', 'The Ghost points to the answer. It never clicks for you.'),
  // The end of the story.
  entry(
    'Everything it does',
    'Help, answers, safety, and you in charge.',
    'Kindly Ghost helps when you get stuck. You can ask it by typing or talking.',
    'It reads its words, spots scams, and helps you text someone you trust. You make every choice.',
  ),
  entry(
    'Under the hood',
    'From page signal to safe help.',
    'The extension sees pauses, clicks, errors, and unfinished forms. It never reads what you type.',
    'The Governor decides when to offer help. A fixed prompt and safe page summary go to a computer or online helper. The extension checks the answer, then points at one real control.',
  ),
  entry(
    'Built with Kiro',
    'Built with Kiro: a spec, steering, hooks, and property tests.',
    'We built it with Kiro, spec first. The spec has 16 requirements and 18 correctness properties.',
    'Hooks run the tests on each save. When an online helper once made up an answer, we added a rule: quote the page.',
  ),
  entry('Closing', 'Kindly Ghost. Help that waits until you need it.', 'Margaret did it all herself.', 'Kindly Ghost just showed the way, and knew when to stay quiet.'),
  // Task 43.1: no-brand story scenes for the public submission video.
  entry(
    'Government passport service',
    'A passport page made for this demonstration.',
    'Margaret goes to a government passport service to renew her passport for the wedding. She clicks the Ghost and asks.',
    'It lights up "Start application", and leaves the clicking to her.',
  ),
  entry('Gift shop', 'A gift shop made for this demonstration.', 'What about shopping? She asks the Ghost how to find a wedding present.', 'It answers out loud, and shows her where to look.'),
  entry(
    'A suspicious message',
    'A suspicious email asks Margaret to pay with gift cards.',
    'Margaret gets an email that asks her to pay with gift cards in 24 hours.',
    'She presses "Is this safe?". The Ghost says the email might be a scam and prepares a short text to Anna. Margaret checks it, then presses Send herself.',
  ),
];

/** The text of one part of a scene's narration, or undefined when the scene has no narration. */
export const partText = (sceneName: string, part: Part): string | undefined => NARRATION.find((each) => each.scene === sceneName)?.[part];
/** The key of one part in the maps of audio files: `<scene>|<part>`. */
export const partKey = (sceneName: string, part: Part): string => `${sceneName}|${part}`;

// ---------------------------------------------------------------------------------------------
// The speech request and the cache.

/** A hash of what decides the audio: the text, the voice, and the model. A change in any of them makes new audio. */
export function narrationKey(text: string, voice: string = SPEECH_VOICE_NAME, model: string = SPEECH_MODEL_ID): string {
  return createHash('sha256').update(JSON.stringify([text, voice, model])).digest('hex');
}

/** A logger that removes the key, and anything shaped like a Gemini key, from every line before it is written. */
export interface Logger {
  log: (...parts: unknown[]) => void;
  error: (...parts: unknown[]) => void;
}

/** Removes every key in `keys` (task 34.1: the Gemini key and the ElevenLabs key), and anything shaped like one, from the text. */
export function scrub(text: string, keys: string | readonly string[]): string {
  let clean = text;
  for (const key of typeof keys === 'string' ? [keys] : keys) if (key !== '') clean = clean.split(key).join('[key]');
  clean = clean.replace(/AIza[\w-]{20,}/g, '[key]');
  clean = clean.replace(/\bsk_[\w-]{20,}/g, '[key]');
  return clean;
}

export function makeLogger(key: string | readonly string[], write: { log: (line: string) => void; error: (line: string) => void } = console): Logger {
  const line = (parts: unknown[]): string =>
    scrub(parts.map((part) => (typeof part === 'string' ? part : part instanceof Error ? part.message : JSON.stringify(part))).join(' '), key);
  return { log: (...parts) => write.log(line(parts)), error: (...parts) => write.error(line(parts)) };
}

export const speechUrl = (): string => `${GEMINI_ORIGIN}/v1beta/models/${SPEECH_MODEL_ID}:generateContent`;

/** How long to wait before the first, second, and third retry of a 429 or 503. */
export const RETRY_WAITS_MS: readonly number[] = [5_000, 10_000, 20_000];
/** The pause between two real requests. */
export const REQUEST_GAP_MS = 4_000;

export interface SpeechDeps {
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>;
  sleep: (ms: number) => Promise<void>;
}

/** The plain message when Gemini says the quota for the day is used up. */
export const DAILY_LIMIT_MESSAGE = "Gemini's speech limit for today is used up. Run the same command again later; nothing already made is lost.";

/** A speech request that failed because the daily quota is used up. */
export class DailyLimitError extends Error {}

/** Whether the body of a 429 reply speaks of a daily or per-day quota. The body is only tested, never printed. */
async function saysDailyLimit(response: { json: () => Promise<unknown> }): Promise<boolean> {
  try {
    return /daily|per[\s_-]?day/i.test(JSON.stringify(await response.json()));
  } catch {
    return false;
  }
}

interface SpeechReply {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] } }[];
}

// ---------------------------------------------------------------------------------------------
// The calm voice and one request for each scene (task 33.2).

/**
 * How the voice reads the demo: slowly, warm, calm, with a short pause between sentences. Gemini's guide for the 3.8
 * speech models (https://aistudio.google.com/docs/speech-generation, "Control speech style with metadata and tags",
 * checked 2026-11-19) says the `text` is read word for word, so a style line in it would be spoken aloud. The style goes in
 * the part's `speech_metadata.style` instead, which the model never reads. The extension's own request does the same (SPEECH_STYLE).
 */
export const NARRATION_STYLE = 'Read this slowly, in a warm and calm voice, with a short pause between sentences.';
/** The tag that the same guide gives for a pause inside the text ("Pacing and pauses"). It is never read aloud. */
export const PAUSE_CUE = '<long pause>';

/** The text of one request for a whole scene: the `before` part, a long pause, and the `after` part. */
export const pairText = (before: string, after: string): string => `${before} ${PAUSE_CUE} ${after}`;

/** The body of a speech request for the demo: the text, the calm style next to it (not in it), and the voice Sulafat. */
export interface NarrationRequest {
  contents: [{ role: 'user'; parts: [{ text: string; speech_metadata: { style: string } }] }];
  generationConfig: {
    responseModalities: ['AUDIO'];
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
  };
}

export function narrationRequest(text: string): NarrationRequest {
  return {
    contents: [{ role: 'user', parts: [{ text, speech_metadata: { style: NARRATION_STYLE } }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: SPEECH_VOICE_NAME } } } },
  };
}

/** What goes into the cache key next to the text: the voice and the style, so a new style never reuses old audio. */
export const NARRATION_VOICE_KEY = `${SPEECH_VOICE_NAME}|${NARRATION_STYLE}`;

/** A stretch of silence in an audio file, in seconds. */
export interface Silence {
  start: number;
  end: number;
}

/** The filter that finds the silences: quieter than -35 dB for at least 0.6 s. A pause between two sentences is shorter. */
export const SILENCE_FILTER = 'silencedetect=noise=-35dB:d=0.6';
/** A silence shorter than this is not a clear split between two parts, in seconds. */
export const CLEAR_SILENCE_S = 0.8;
/** How far from the expected place a split may be, as a part of the whole length. */
export const SPLIT_REACH = 0.2;
/** How much of the silence stays on each side of a cut, in seconds, so no word is clipped. */
export const CUT_PAD_S = 0.15;

/** The silences from the text that ffmpeg's `silencedetect` prints. A silence that is still open at the end runs to `total`. */
/**
 * Task 42.1: when the page of a clip first shows, in seconds, from ffmpeg's signalstats output with the darkest value of each
 * frame (lavfi.signalstats.YMIN). A page that the browser has not drawn yet records as a flat light frame, with no dark pixel.
 * Every card, slide, and website of the demo has dark text or a dark background, so the first frame with a dark pixel is the
 * first one drawn. 0 when the first frame is drawn, or when no frame is.
 */
export function parsePaintedAt(output: string, darkest = 100): number {
  let time: number | null = null;
  let first = true;
  for (const line of output.split('\n')) {
    const stamp = /pts_time:([0-9.]+)/.exec(line);
    if (stamp !== null) time = Number(stamp[1]);
    const value = /lavfi\.signalstats\.YMIN=([0-9.]+)/.exec(line);
    if (value === null || time === null) continue;
    if (Number(value[1]) < darkest) return first ? 0 : time;
    first = false;
  }
  return 0;
}

export function parseSilences(output: string, total: number): Silence[] {
  const found: Silence[] = [];
  let open: number | null = null;
  for (const line of output.split('\n')) {
    const start = /silence_start:\s*(-?\d+(?:\.\d+)?)/.exec(line)?.[1];
    if (start !== undefined) {
      open = Math.max(0, Number(start));
      continue;
    }
    const end = /silence_end:\s*(-?\d+(?:\.\d+)?)/.exec(line)?.[1];
    if (end !== undefined && open !== null) {
      found.push({ start: open, end: Number(end) });
      open = null;
    }
  }
  if (open !== null && total > open) found.push({ start: open, end: total });
  return found;
}

/**
 * The silence that splits the audio of one scene into its two parts: the longest clear silence whose middle is near
 * `expected` (the part of the whole length where the first part should end, 0.5 for the middle). Null when there is none:
 * no silence, only short ones, one at the very start or end, or one far from the expected place.
 */
export function chooseSplit(silences: readonly Silence[], total: number, expected = 0.5): Silence | null {
  const near = silences.filter((each) => {
    const middle = (each.start + each.end) / 2;
    return each.end - each.start >= CLEAR_SILENCE_S && each.start > 0.3 && each.end < total - 0.3 && Math.abs(middle - expected * total) <= SPLIT_REACH * total;
  });
  return near.reduce<Silence | null>((best, each) => (best === null || each.end - each.start > best.end - best.start ? each : best), null);
}

/** Where the first part ends and the second begins when the audio is cut at `silence`: a little of the silence stays on each side. */
export function cutPoints(silence: Silence): { beforeEnd: number; afterStart: number } {
  const middle = (silence.start + silence.end) / 2;
  return { beforeEnd: Math.min(silence.start + CUT_PAD_S, middle), afterStart: Math.max(silence.end - CUT_PAD_S, middle) };
}

/** A part of a 16-bit mono WAV file, from `from` to `to` seconds (to the end when `to` is missing), as a WAV file. */
export function sliceWav(wav: Buffer, from: number, to?: number): Buffer {
  const pcm = pcmOfReply(wav.toString('base64'), 'audio/wav');
  if (pcm === null) throw new Error('The audio could not be read.');
  const bytes = Buffer.from(pcm.audio, 'base64');
  const at = (seconds: number): number => Math.min(bytes.length, Math.max(0, Math.round(seconds * pcm.sampleRate)) * 2);
  const part = bytes.subarray(at(from), to === undefined ? bytes.length : at(to));
  return Buffer.from(wavOfPcm({ audio: part.toString('base64'), sampleRate: pcm.sampleRate }), 'base64');
}

/** WAV files one after the other, with `gap` seconds of silence between them, as one WAV file. */
export function joinWavs(wavs: readonly Buffer[], gap: number): Buffer {
  const pcms = wavs.map((wav) => pcmOfReply(wav.toString('base64'), 'audio/wav'));
  const rate = pcms[0]?.sampleRate ?? SPEECH_SAMPLE_RATE;
  const quiet = Buffer.alloc(Math.round(gap * rate) * 2);
  const parts = pcms.flatMap((pcm, index) => (pcm === null ? [] : [...(index === 0 ? [] : [quiet]), Buffer.from(pcm.audio, 'base64')]));
  return Buffer.from(wavOfPcm({ audio: Buffer.concat(parts).toString('base64'), sampleRate: rate }), 'base64');
}

/** The seconds of silence that the test tone gets for the pause cue. */
export const FAKE_PAUSE_S = 1.2;

/** Test audio for a pair (--fake-narration): the test tone of each part with a clear silence between them. No request. */
export const fakePairWav = (before: string, after: string): Buffer => joinWavs([fakeWav(before), fakeWav(after)], FAKE_PAUSE_S);

/** The scenes that need a speech request: those with a part that is not in the cache. `kept` has one entry for each part of the scene. */
export const scenesToRequest = (scenes: readonly { name: string; kept: readonly boolean[] }[]): string[] => scenes.filter((scene) => scene.kept.some((each) => !each)).map((scene) => scene.name);

/** The lines to print before any request is made: how many speech requests the run makes, and what to do if Gemini's limit stops it. */
export const requestNote = (count: number): string[] => [
  `This run will make ${count} speech ${count === 1 ? 'request' : 'requests'} (one for each scene whose audio is not in the cache yet).`,
  "If Gemini's daily speech limit stops the run, run the same command again later; the audio already made is kept.",
];

export interface SceneSpeechDeps {
  /** One speech request for a text. */
  ask: (text: string) => Promise<Buffer>;
  /** The silences of a WAV file. */
  silences: (wav: Buffer) => Promise<Silence[]>;
}

export interface SceneSpeech {
  before: Buffer;
  after: Buffer;
  /** How many speech requests it took: 1, or 3 when no clear split was found (the pair, then each part alone). */
  requests: number;
}

/**
 * The audio of both parts of a scene from one speech request. The request holds `before`, a long pause, and `after`; the
 * WAV file is cut at its longest clear silence near the place where the first part should end (by its share of the words).
 * With no clear split, each part is asked for on its own.
 */
export async function speakScene(before: string, after: string, deps: SceneSpeechDeps): Promise<SceneSpeech> {
  const words = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;
  const pair = await deps.ask(pairText(before, after));
  const total = wavSeconds(pair);
  const split = total > 0 ? chooseSplit(await deps.silences(pair), total, words(before) / (words(before) + words(after))) : null;
  if (split !== null) {
    const { beforeEnd, afterStart } = cutPoints(split);
    return { before: sliceWav(pair, 0, beforeEnd), after: sliceWav(pair, afterStart), requests: 1 };
  }
  return { before: await deps.ask(before), after: await deps.ask(after), requests: 3 };
}

/**
 * Asks Gemini's speech model to read one text, with the request body of the extension
 * (buildSpeechRequest). Gives a whole WAV file. A 429 or 503 is tried again up to three times,
 * after the waits in RETRY_WAITS_MS. Every thrown message holds a status or a short reason, never the key.
 */
export async function requestSpeech(text: string, key: string, deps: SpeechDeps): Promise<Buffer> {
  const body = JSON.stringify(narrationRequest(text));
  for (let attempt = 0; ; attempt++) {
    const response = await deps.fetch(speechUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
      signal: AbortSignal.timeout(60_000),
    });
    // A used-up daily quota does not come back in seconds, so waiting and asking again is no use.
    if (response.status === 429 && (await saysDailyLimit(response))) throw new DailyLimitError(DAILY_LIMIT_MESSAGE);
    if ((response.status === 429 || response.status === 503) && attempt < RETRY_WAITS_MS.length) {
      await deps.sleep(RETRY_WAITS_MS[attempt] ?? 20_000);
      continue;
    }
    if (!response.ok) throw new Error(`The speech request failed with HTTP ${response.status}.`);
    const reply = (await response.json()) as SpeechReply;
    for (const part of reply.candidates?.[0]?.content?.parts ?? []) {
      const { mimeType, data } = part.inlineData ?? {};
      const wav = typeof mimeType === 'string' && typeof data === 'string' ? speechWav(data, mimeType) : null;
      const bytes = wav === null ? null : bytesOf(wav.audio);
      if (bytes !== null) return Buffer.from(bytes);
    }
    throw new Error('The speech reply held no audio.');
  }
}

/** The length of a 16-bit mono WAV file in seconds, or 0 when it is not one. */
export function wavSeconds(wav: Buffer): number {
  const pcm = pcmOfReply(wav.toString('base64'), 'audio/wav');
  return pcm === null ? 0 : base64Bytes(pcm.audio) / 2 / pcm.sampleRate;
}

/** The peak of the test tone. A sine with this peak has a mean level of about -20 dB (task 30.2): 32768 * 0.1 * sqrt(2). */
export const TONE_PEAK = 4_634;
/** The name that the test tone goes by in the cache key and in the printed report. */
export const TONE_LABEL = 'test tone, not a voice';

/**
 * A sine tone as a WAV file, about 0.35 s for each word of the text, for testing the mixing
 * without the API (--fake-narration). Its mean level is about -20 dB, so it can be heard, but it is a
 * plain tone and the report says "test tone, not a voice".
 */
export function fakeWav(text: string): Buffer {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const count = Math.round(words * 0.35 * SPEECH_SAMPLE_RATE);
  const samples = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) samples.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / SPEECH_SAMPLE_RATE) * TONE_PEAK), i * 2);
  return Buffer.from(wavOfPcm({ audio: samples.toString('base64'), sampleRate: SPEECH_SAMPLE_RATE }), 'base64');
}

interface CacheEntry {
  key: string;
}

/**
 * The audio of one scene from the cache in `dir`, or from one speech request that is then kept.
 * The file is `<slug>.wav`, next to `<slug>.json` that holds the hash of the text, voice, and model.
 * A file with the same hash is reused and makes no request. `voice` goes into the hash, so a
 * different voice (task 30.2) never reuses another voice's file.
 */
export async function cachedNarration(
  dir: string,
  slug: string,
  text: string,
  ask: (text: string) => Promise<Buffer>,
  voice: string = SPEECH_VOICE_NAME,
  /** Task 35.1: the voice string of the request that worked, when a retry changed it. It is what the kept file is keyed by. */
  voiceUsed?: () => string,
): Promise<{ wav: Buffer; fromCache: boolean }> {
  const key = narrationKey(text, voice);
  const wavPath = join(dir, `${slug}.wav`);
  const keyPath = join(dir, `${slug}.json`);
  try {
    const kept = JSON.parse(await readFile(keyPath, 'utf8')) as Partial<CacheEntry>;
    if (kept.key === key) return { wav: await readFile(wavPath), fromCache: true };
  } catch {
    // No kept file, or an unreadable one: ask again.
  }
  const wav = await ask(text);
  await mkdir(dir, { recursive: true });
  await writeFile(wavPath, wav);
  await writeFile(keyPath, `${JSON.stringify({ key: voiceUsed === undefined ? key : narrationKey(text, voiceUsed()) } satisfies CacheEntry)}\n`);
  return { wav, fromCache: false };
}

// ---------------------------------------------------------------------------------------------
// Timing.

/** Task 33.1: the first part of a scene (`before`) starts this long after the start of the scene, over its title card, in seconds. */
export const NARRATION_DELAY_S = 0.5;
/** How long a scene keeps showing after its narration ends, in seconds. Task 42.1: with NARRATION_DELAY_S it leaves more than 1 s between scenes. */
export const NARRATION_TAIL_S = 0.6;
/** Task 32.1: after the key moment of every scene the video holds this long (the last frame, or live footage at normal speed). */
export const SCENE_PAUSE_S = 1.2;
/** Task 33.1: the least calm between the `before` part and the `after` part of a scene, in seconds. Task 42.1: the user asked for one second between ideas. */
export const PART_GAP_S = 1;
/** Task 33.1: the calm between the two parts of a still slide, in seconds. Task 42.1: one second, as between the parts of a scene. */
export const SLIDE_GAP_S = 1;
/** Task 42.1: the calm between the Ghost's own voice and the narrator, in seconds. */
export const VOICE_GAP_S = 0.6;
/** Task 42.1: the Ghost's voice starts this long after its words show in the bubble, in seconds. */
export const GHOST_VOICE_DELAY_S = 0.3;
/** Task 42.1: the subtitles mark the Ghost's own words with this. */
export const GHOST_CUE_PREFIX = 'Ghost: ';
/** Task 33.1: each slide keeps showing this long after its narration ends, in seconds (the 1.2 s pause). */
export const SLIDE_TAIL_S = SCENE_PAUSE_S;
/** A still slide shows for its narration plus this many seconds: 0.5 s before the words (NARRATION_DELAY_S), then SLIDE_TAIL_S after them. */
export const SLIDE_HOLD_S = NARRATION_DELAY_S + SLIDE_TAIL_S;
/** The video stays under this length, in seconds (2 minutes 55 seconds). */
export const MAX_VIDEO_S = 175;

export interface SceneTimingInput {
  name: string;
  /** The length of the recorded footage, in seconds. */
  footage: number;
  /** When the title card ends in the footage, in seconds. */
  cardEnd: number;
  /** The length of the `before` audio, or null when the scene has none. */
  before: number | null;
  /** The length of the `after` audio, or null when the scene has none. */
  after: number | null;
  /** A still slide: it keeps showing SLIDE_TAIL_S after its narration, instead of NARRATION_TAIL_S. */
  slide?: boolean;
  /**
   * When the scene's first key moment shows, in seconds of the footage as played. The `after` part starts there, so
   * it says what is on screen, but never before the `before` part ends and PART_GAP_S has passed. Without it
   * the `after` part follows the `before` part.
   */
  keyStart?: number;
  /** A slide with a fixed script (task 33.1): when `before` starts, in seconds from the start of the slide. Default NARRATION_DELAY_S. */
  beforeAt?: number;
  /** A slide with a fixed script: the earliest start of `after`, in seconds from the start of the slide. */
  afterAt?: number;
  /** The least calm between the two parts, in seconds. Default PART_GAP_S, or SLIDE_GAP_S for a slide. */
  gap?: number;
  /** The scene shows at least this long, in seconds. */
  minDuration?: number;
  /** How long the scene keeps showing after its narration ends. Default NARRATION_TAIL_S, or SLIDE_TAIL_S for a slide. */
  tail?: number;
  /**
   * Task 42.1: where the Ghost reads its own words out loud in the scene, in seconds from the start of the scene, with the words.
   * The narrator never talks over them: the `after` part waits until VOICE_GAP_S after the last one.
   */
  voices?: readonly GhostLine[];
}

/** Task 42.1: one line that the Ghost says out loud, and where. */
export interface GhostLine {
  start: number;
  end: number;
  text: string;
}

/** Where a narration part sits in the video, in seconds. */
export interface Span {
  start: number;
  end: number;
}

export interface SceneTiming {
  name: string;
  /** When the scene starts in the video. */
  start: number;
  /** The scene's length in the video, with any held last frame. */
  duration: number;
  /** How long the last frame is held, 0 when the footage is long enough. */
  hold: number;
  /** When the narration would start in the video, with or without audio. */
  speechStart: number;
  /** Task 33.1: where the `before` audio is in the video, or null. */
  before: Span | null;
  /** Task 33.1: where the `after` audio is in the video, or null. */
  after: Span | null;
  /** When the first narration audio starts in the video, or null. */
  narrationStart: number | null;
  /** When the last narration audio ends in the video, or null. */
  narrationEnd: number | null;
  /** Task 42.1: where the Ghost's own voice is in the video. Empty when it says nothing. */
  voices: GhostLine[];
}

/**
 * Where each scene and its two narration parts fall in the video (task 33.1). `before` starts NARRATION_DELAY_S after
 * the start of the scene. `after` starts at the key moment, but not before `before` ends and the gap has passed.
 * When the narration would end after the footage, the last frame is held so no sentence is cut, and every scene
 * lasts at least its narration plus the 1.2 s pause (0.5 s, the gap, and the tail).
 */
export function planScenes(inputs: readonly SceneTimingInput[]): SceneTiming[] {
  const plan: SceneTiming[] = [];
  let start = 0;
  for (const input of inputs) {
    const beforeAt = input.before === null ? null : (input.beforeAt ?? NARRATION_DELAY_S);
    const beforeEnd = beforeAt === null || input.before === null ? null : beforeAt + input.before;
    const gap = input.gap ?? (input.slide === true ? SLIDE_GAP_S : PART_GAP_S);
    const floor = beforeEnd === null ? NARRATION_DELAY_S : beforeEnd + gap;
    const wanted = input.afterAt ?? (input.slide === true ? 0 : (input.keyStart ?? 0));
    // Task 42.1: the Ghost never talks over the narrator either. Its first line waits until VOICE_GAP_S after the `before` part,
    // and each line after it until the one before has ended.
    const voices: GhostLine[] = [];
    for (const each of input.voices ?? []) {
      const from = Math.max(each.start, beforeEnd === null ? 0 : beforeEnd + VOICE_GAP_S, voices.at(-1)?.end ?? 0);
      voices.push({ start: from, end: from + (each.end - each.start), text: each.text });
    }
    const voiceEnd = voices.reduce((most, each) => Math.max(most, each.end), 0);
    const afterAt = input.after === null ? null : Math.max(floor, wanted, voices.length === 0 ? 0 : voiceEnd + VOICE_GAP_S);
    const afterEnd = afterAt === null || input.after === null ? null : afterAt + input.after;
    const last = Math.max(beforeEnd ?? 0, afterEnd ?? 0, voiceEnd);
    const needed = beforeEnd === null && afterEnd === null && voices.length === 0 ? 0 : last + (input.tail ?? (input.slide === true ? SLIDE_TAIL_S : NARRATION_TAIL_S));
    const duration = Math.max(input.footage, needed, input.minDuration ?? 0);
    const span = (from: number | null, to: number | null): Span | null => (from === null || to === null ? null : { start: start + from, end: start + to });
    const before = span(beforeAt, beforeEnd);
    const after = span(afterAt, afterEnd);
    plan.push({
      name: input.name,
      start,
      duration,
      hold: duration - input.footage,
      speechStart: start + (beforeAt ?? NARRATION_DELAY_S),
      before,
      after,
      narrationStart: before?.start ?? after?.start ?? null,
      narrationEnd: after?.end ?? before?.end ?? null,
      voices: voices.map((each) => ({ start: start + each.start, end: start + each.end, text: each.text })),
    });
    start += duration;
  }
  return plan;
}

/** The total length, and the three longest scenes, for the message that says the video is too long. */
export function lengthReport(plan: readonly SceneTiming[]): { total: number; over: number; longest: { name: string; duration: number }[] } {
  const total = plan.reduce((sum, scene) => sum + scene.duration, 0);
  const longest = [...plan].sort((a, b) => b.duration - a.duration).slice(0, 3).map(({ name, duration }) => ({ name, duration }));
  return { total, over: Math.max(0, total - MAX_VIDEO_S), longest };
}

/** Task 33.1: the stretches of the video with no narration, from its start to `total`, in order. Parts that overlap are merged. */
export function narrationGaps(spans: readonly Span[], total: number): Span[] {
  const gaps: Span[] = [];
  let at = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start > at) gaps.push({ start: at, end: span.start });
    at = Math.max(at, span.end);
  }
  if (total > at) gaps.push({ start: at, end: total });
  return gaps;
}

/** Task 33.1: the longest stretch with no narration. A video with no narration at all is one stretch. */
export const longestSilence = (spans: readonly Span[], total: number): Span =>
  narrationGaps(spans, total).reduce((most, each) => (each.end - each.start > most.end - most.start ? each : most), { start: 0, end: 0 });

/**
 * How long a still slide holds its last frame beyond its recorded footage, before planScenes().
 * With no narration it holds up to its budget. With narration it holds nothing here, because
 * planScenes() then holds exactly as long as the sentence needs (its length plus SLIDE_HOLD_S, 1.7 s), so a
 * slide never waits on its budget after its words end.
 */
export function slidePad(footage: number, budget: number, narration: number | null): number {
  return narration === null ? Math.max(0, budget - footage) : 0;
}

// ---------------------------------------------------------------------------------------------
// Missing audio and length (task 29.1).

/** The note that a full tour (--full) prints. It is never the video for the submission (task 32.1). */
export const FULL_NOTE = 'full tour, not for the submission';
/** The video is never longer than this, in seconds, in any mode (requirement 16.13: under 3 minutes). */
export const HARD_LIMIT_S = 180;
/** The wait before each scene that still lacks audio gets one more try at the end of the run. */
export const END_RETRY_WAIT_MS = 30_000;

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Gets the audio of each scene with `get`. A scene that fails is tried once more after the others,
 * after `wait` ms. When the daily quota is used up, `get` is called with `offline` set, so it may
 * use the cache but must not ask Gemini, and there is no end-of-run retry.
 */
export async function narrateAll<T>(
  names: readonly string[],
  get: (name: string, offline: boolean) => Promise<T>,
  options: { sleep: (ms: number) => Promise<void>; wait?: number },
): Promise<{ done: Map<string, T>; failed: Map<string, string> }> {
  const done = new Map<string, T>();
  const failed = new Map<string, string>();
  let offline = false;
  const attempt = async (name: string): Promise<void> => {
    try {
      done.set(name, await get(name, offline));
      failed.delete(name);
    } catch (error) {
      failed.set(name, reasonOf(error));
      if (error instanceof DailyLimitError) offline = true;
    }
  };
  for (const name of names) await attempt(name);
  if (failed.size > 0 && !offline) {
    await options.sleep(options.wait ?? END_RETRY_WAIT_MS);
    for (const name of [...failed.keys()]) await attempt(name);
  }
  return { done, failed };
}

export interface SceneAudio {
  name: string;
  /** Whether demo/narration.json has a line for the scene. */
  hasLine: boolean;
  hasAudio: boolean;
  /** Why the audio is missing, when known. */
  reason?: string;
}

export interface RunCheckInput {
  scenes: readonly SceneAudio[];
  /** The total length of the video, in seconds. */
  total: number;
  narrate: boolean;
  allowSilent: boolean;
  allowLong: boolean;
  /** Task 32.1: a full tour (--full). It has no length limit, so the length stop and the warning do not apply. */
  full?: boolean;
  /** Task 34.1: the voice's name in the warning ("Gemini speech" unless said), and the plain message that says its limit is used up. */
  voice?: string;
  limitMessage?: string;
  /** Task 35.2: a --live run. Its length stop applies with or without a voice, and a video over the limit comes with LIVE_LONG_ADVICE. */
  live?: boolean;
  /** Task 35.2: the three longest scenes, for the advice of a live run that is too long. */
  longest?: readonly { name: string; duration: number }[];
}

/** Task 35.2: what a live run that would be over the limit says, after the three longest scenes. It writes nothing. */
export const LIVE_LONG_ADVICE = 'Run again without --live for the real-websites scenes, or use --allow-long';

export interface RunCheck {
  /** The scenes that have a narration line but no audio. Empty without --narrate. */
  missing: string[];
  /** Why the audio is missing, in plain words. Empty when nothing is missing. */
  reason: string;
  tooLong: boolean;
  /** Whether the run stops without writing the video and the SRT file. */
  stop: boolean;
  /** The lines to print: all together at the end of the run, or as the reason for stopping. */
  lines: string[];
}

/**
 * Decides whether a run may write its video. Missing audio stops a --narrate run unless
 * --allow-silent is given. A total over MAX_VIDEO_S stops a --narrate run unless --allow-long is
 * given. A total over HARD_LIMIT_S is a warning in any mode. Each flag lifts only its own check.
 */
export function checkRun({ scenes, total, narrate, allowSilent, allowLong, full = false, voice = 'Gemini speech', limitMessage = DAILY_LIMIT_MESSAGE, live = false, longest = [] }: RunCheckInput): RunCheck {
  const lacking = narrate ? scenes.filter((scene) => scene.hasLine && !scene.hasAudio) : [];
  const missing = lacking.map((scene) => scene.name);
  const reasons = [...new Set(lacking.map((scene) => scene.reason).filter((reason): reason is string => reason !== undefined && reason !== ''))];
  const reason = missing.length === 0 ? '' : reasons.includes(limitMessage) ? limitMessage : `${voice}: ${reasons.join(' ') || 'no audio came back.'} The audio made so far is kept, so run the same command again to finish.`;
  const limit = narrate || live ? MAX_VIDEO_S : HARD_LIMIT_S;
  const tooLong = !full && total > limit;
  const stopSilent = missing.length > 0 && !allowSilent;
  const stopLong = (narrate || live) && tooLong && !allowLong;
  const lines: string[] = [];
  if (missing.length > 0) {
    lines.push(`WARNING: ${missing.length === 1 ? 'this scene has' : 'these scenes have'} no narration audio: ${missing.map((name) => `"${name}"`).join(', ')}. ${reason}`);
  }
  if (tooLong) lines.push(`WARNING: the video is ${total.toFixed(1)} s long, which is over the limit of ${limit} s.`);
  if (tooLong && live) {
    if (longest.length > 0) lines.push(`The three longest scenes are: ${longest.slice(0, 3).map((each) => `"${each.name}" (${each.duration.toFixed(1)} s)`).join(', ')}.`);
    lines.push(`${LIVE_LONG_ADVICE}.`);
  }
  if (stopSilent || stopLong) {
    const how = [stopSilent ? '--allow-silent' : '', stopLong ? '--allow-long' : ''].filter(Boolean).join(' and ');
    lines.push(`The video and the SRT file were not written. To write them anyway, run again with ${how}.`);
  } else if (missing.length > 0 || tooLong) {
    lines.push('The video and the SRT file were written anyway.');
  }
  return { missing, reason, tooLong, stop: stopSilent || stopLong, lines };
}

// ---------------------------------------------------------------------------------------------
// The SRT file.

function srtTime(seconds: number): string {
  const ms = Math.round(seconds * 1_000);
  const part = (value: number, size: number): string => String(value).padStart(size, '0');
  return `${part(Math.floor(ms / 3_600_000), 2)}:${part(Math.floor(ms / 60_000) % 60, 2)}:${part(Math.floor(ms / 1_000) % 60, 2)},${part(ms % 1_000, 3)}`;
}

export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** An SRT file: numbered cues with their start and end times. */
export function srtOf(cues: readonly Cue[]): string {
  return cues.map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`).join('\n');
}

/**
 * The cues of each narrated scene (task 33.1): one for the `before` part and one for the `after` part, from their place in the
 * video. A part with no audio gets about 0.35 s for each word, from where it would start, and never past the end of the scene.
 */
export function cuesOf(plan: readonly SceneTiming[], script: readonly SceneNarration[]): Cue[] {
  const cues: Cue[] = [];
  for (const scene of plan) {
    const line = script.find((each) => each.scene === scene.name);
    if (line === undefined) continue;
    const estimate = (text: string): number => text.split(/\s+/).length * 0.35;
    const beforeStart = scene.before?.start ?? scene.speechStart;
    const before = scene.before ?? { start: beforeStart, end: Math.min(beforeStart + estimate(line.before), scene.start + scene.duration) };
    const afterStart = scene.after?.start ?? before.end + PART_GAP_S;
    const after = scene.after ?? { start: afterStart, end: Math.min(afterStart + estimate(line.after), scene.start + scene.duration) };
    // Task 42.1: the Ghost's own words come between the narrator's two parts, marked as the Ghost's.
    const voices = scene.voices.map((each) => ({ start: each.start, end: each.end, text: `${GHOST_CUE_PREFIX}${each.text}` }));
    cues.push({ start: before.start, end: before.end, text: line.before }, ...voices, { start: after.start, end: Math.max(after.start, after.end), text: line.after });
  }
  return cues;
}

// ---------------------------------------------------------------------------------------------
// The macOS voice and the loudness of the sound (task 30.2). No request leaves the computer here.

/** The voices to look for, best first. */
export const MAC_VOICE_NAMES: readonly string[] = ['Samantha', 'Ava', 'Allison', 'Serena', 'Daniel'];

/** The plain message for a system that is not macOS, where `say` does not exist. */
export const MAC_ONLY_MESSAGE = '--mac-voice only works on a Mac. Run again with --narrate to use Gemini\'s voice instead.';

/** The message to print and stop with when `--mac-voice` can't be used on this system, or null when it can. */
export function macVoiceUnavailable(platform: string): string | null {
  return platform === 'darwin' ? null : MAC_ONLY_MESSAGE;
}

/**
 * The voice to use, from the text of `say -v '?'`. It is the first of MAC_VOICE_NAMES that is installed
 * with an English locale, and for that name the Premium version first, then Enhanced, then the plain one.
 * Null means no voice is listed, so `say` uses the default voice. The name is given as listed, such as
 * "Samantha (Enhanced)", which is what `say -v` needs.
 */
export function pickMacVoice(listing: string): string | null {
  let best: { name: string; rank: number } | null = null;
  for (const line of listing.split('\n')) {
    const match = /^(.+?)\s+([a-z]{2,3})_[A-Za-z0-9]+\s+#/.exec(line.trim());
    if (match === null || match[2] !== 'en') continue;
    const listed = (match[1] ?? '').trim();
    const base = listed.replace(/\s*\((?:Premium|Enhanced)\)\s*$/i, '').toLowerCase();
    const order = MAC_VOICE_NAMES.findIndex((each) => each.toLowerCase() === base);
    if (order < 0) continue;
    const quality = /\(Premium\)/i.test(listed) ? 0 : /\(Enhanced\)/i.test(listed) ? 1 : 2;
    const rank = order * 3 + quality;
    if (best === null || rank < best.rank) best = { name: listed, rank };
  }
  return best?.name ?? null;
}

export interface MacSceneNeed {
  name: string;
  /** Whether demo/narration.json has a line for the scene. */
  hasLine: boolean;
  /** Whether a cached Gemini WAV file exists for it (only looked at with --narrate). */
  hasGeminiAudio: boolean;
}

/**
 * The scenes that get macOS audio. A scene with no narration line never does. With --narrate, the cached Gemini
 * audio is kept and only the gaps are filled. With --mac-voice alone, every scene with a line is.
 */
export function macVoiceScenes(scenes: readonly MacSceneNeed[], narrate: boolean): string[] {
  return scenes.filter((scene) => scene.hasLine && (!narrate || !scene.hasGeminiAudio)).map((scene) => scene.name);
}

/** What the macOS pipeline runs. The real ones are `say` and ffmpeg; the tests pass fakes. */
export interface MacTools {
  say: (args: string[]) => Promise<unknown>;
  ffmpeg: (args: string[]) => Promise<unknown>;
}

/**
 * One text as a 24 kHz mono WAV file made with macOS `say` and then ffmpeg. The text follows `--`, so a text that
 * starts with a dash is never taken for an option. `voice` null uses the default voice. `scratch` is a file
 * path without an extension for the temporary AIFF file, which is removed. Gives the WAV bytes through `read`.
 */
export async function macWav(
  text: string,
  voice: string | null,
  scratch: string,
  tools: MacTools,
  read: (file: string) => Promise<Buffer> = readFile,
): Promise<Buffer> {
  const aiff = `${scratch}.aiff`;
  const wav = `${scratch}.wav`;
  try {
    await tools.say([...(voice === null ? [] : ['-v', voice]), '-o', aiff, '--', text]);
    await tools.ffmpeg(['-y', '-v', 'error', '-i', aiff, '-ar', String(SPEECH_SAMPLE_RATE), '-ac', '1', '-c:a', 'pcm_s16le', '-fflags', '+bitexact', '-flags:a', '+bitexact', wav]);
    return await read(wav);
  } finally {
    await rm(aiff, { force: true });
    await rm(wav, { force: true });
  }
}

/** The loudness of each narration track in the final mix: about -16 LUFS, with a true peak of -1.5 dB. */
export const LOUDNORM = 'loudnorm=I=-16:TP=-1.5:LRA=11';

/**
 * The ffmpeg arguments that bring one narration WAV file to about -16 LUFS, into a 48 kHz mono WAV file. This is a
 * step of its own, before the mix: with `loudnorm` inside the mixing graph, ffmpeg writes silence. Every voice goes
 * through it. The test tone does not: its level is set when it is made (TONE_PEAK).
 */
export function normaliseArgs(input: string, output: string): string[] {
  return ['-y', '-v', 'error', '-i', input, '-af', `${LOUDNORM},aresample=48000`, '-ac', '1', '-c:a', 'pcm_s16le', output];
}

/** The ffmpeg filter of one narration track in the mix: it starts `startMs` after the start of the video. */
export function voiceFilter(input: number, name: string, startMs: number): string {
  return `[${input}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(startMs)}:all=1[${name}]`;
}

/** The final audio is called too quiet when its mean volume is below this, in dB. */
export const QUIET_MEAN_DB = -30;

/** The mean volume in dB from the text of ffmpeg's `volumedetect`, or null when there is none. */
export function parseMeanVolume(text: string): number | null {
  const found = /mean_volume:\s*(-?\d+(?:\.\d+)?|-inf)\s*dB/.exec(text)?.[1];
  return found === undefined ? null : found === '-inf' ? Number.NEGATIVE_INFINITY : Number(found);
}

/** The plain warning when the sound is quieter than QUIET_MEAN_DB, or null when it is loud enough. */
export function quietWarning(meanDb: number): string | null {
  return meanDb < QUIET_MEAN_DB
    ? `WARNING: the sound is very quiet (mean ${Number.isFinite(meanDb) ? meanDb.toFixed(1) : 'silent'} dB, the least is ${QUIET_MEAN_DB} dB), so it may sound like no sound at all.`
    : null;
}
