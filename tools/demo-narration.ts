// The narration of the demo video (task 26.3): the script, the speech request to Gemini, the cache
// of the audio files, the timing of each scene, and the SRT file. tools/record-demo.ts uses it.
// Nothing here runs at import, so the unit tests can load it.
//
// The key comes in as an argument and goes only in the x-goog-api-key header. It is never printed,
// never written to a file, and never part of an error message: every line goes through a logger
// that removes the key first (makeLogger).
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { buildSpeechRequest } from '../src/helper/cloud-request.ts';
import { SPEECH_MODEL_ID, SPEECH_SAMPLE_RATE, SPEECH_VOICE_NAME } from '../src/shared/constants.ts';
import { base64Bytes, bytesOf, pcmOfReply, speechWav, wavOfPcm } from '../src/shared/pcm.ts';

// ---------------------------------------------------------------------------------------------
// The script.

export interface SceneNarration {
  /** The name of the scene, as in record-demo.ts. */
  readonly scene: string;
  /** What the scene's captions say, or the line of its title card. */
  readonly caption: string;
  /** One or two plain sentences to read aloud, under 25 words. */
  readonly narration: string;
}

/** The narration of each scene, in the order of the scenes in record-demo.ts. */
export const NARRATION: readonly SceneNarration[] = [
  {
    scene: 'Kindly Ghost',
    caption: 'A calm helper for people who find websites hard',
    narration: 'This is Kindly Ghost, a calm helper for people who find websites hard.',
  },
  {
    scene: 'Always there',
    caption: 'The Ghost waits in the corner of the page. Click it, and the Ghost says hello.',
    narration: 'The Ghost waits in the corner of every page. Click it, and it says hello.',
  },
  {
    scene: 'Stuck on a form',
    caption: 'When you get stuck, the Ghost offers to help. It says what the page wants, then points to each box.',
    narration: 'Margaret is stuck on a form. The Ghost notices, and offers help once, calmly.',
  },
  {
    scene: 'A page error',
    caption: 'When the page says no, the Ghost says why.',
    narration: 'The page says no to an email address. The Ghost quotes the page, and says why.',
  },
  {
    scene: 'Ask the Ghost',
    caption: 'Ask a question, and the Ghost points to the answer.',
    narration: 'Margaret types a question. The Ghost answers, and points to the postcode box.',
  },
  {
    scene: 'My details',
    caption: 'Save your postcode once. The Ghost shows it on the right step. Press "Copy your postcode", then paste it yourself.',
    narration: 'The Ghost shows your saved postcode. You copy it, then paste it yourself.',
  },
  {
    scene: 'Ask the Ghost about this',
    caption: 'Select words that are hard to read, then ask the Ghost. It explains them in plain words.',
    narration: 'Select words you find hard, and ask the Ghost. It explains them in plain words.',
  },
  {
    scene: 'Careful with passwords and cards',
    caption: 'The Ghost helps with cookies and warns you about passwords. Before you type a card number, check the address bar.',
    narration: 'The Ghost helps you say no to cookies. Before a password or a card number, it gives a quiet reminder.',
  },
  {
    scene: 'No nagging',
    caption: 'Say no once, and the Ghost stays quiet. Quiet mode turns offers off.',
    narration: 'Margaret says no, and the Ghost stays quiet. In settings, quiet mode turns offers off.',
  },
  {
    scene: 'A fake PayPal',
    caption: 'A fake address. The Ghost warns you. It helps you ask someone you trust.',
    narration: 'The address is paypa1.com, with a number 1. The Ghost warns you, and helps you ask someone you trust.',
  },
  {
    scene: 'A fake tech-support alert',
    caption: 'Real companies do not lock your screen and ask you to call.',
    narration: 'This page says your computer is locked. The Ghost warns you that it might be a trick.',
  },
  {
    scene: 'The real PayPal',
    caption: 'A real address. No warning.',
    narration: 'This is the real paypal.com address. The Ghost stays quiet.',
  },
  {
    scene: 'Is this safe?',
    caption: 'Not sure about a message? Press "Is this safe?" The Ghost shows the signs, with words from the message. Then it helps you ask someone you trust.',
    narration: 'This email asks for gift cards. The Ghost says it looks like a scam, and shows why.',
  },
  {
    scene: 'Settings',
    caption: 'Someone you trust can set up the Ghost for you.',
    narration: 'Someone you trust can set up the Ghost. Here, they try the helper and add a safe website.',
  },
  {
    scene: 'Kindly Ghost.',
    caption: 'Built with Kiro.',
    narration: 'Kindly Ghost was built with Kiro. You stay in charge.',
  },
];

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

export function scrub(text: string, key: string): string {
  let clean = key === '' ? text : text.split(key).join('[key]');
  clean = clean.replace(/AIza[\w-]{20,}/g, '[key]');
  return clean;
}

export function makeLogger(key: string, write: { log: (line: string) => void; error: (line: string) => void } = console): Logger {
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

interface SpeechReply {
  candidates?: { content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] } }[];
}

/**
 * Asks Gemini's speech model to read one text, with the request body of the extension
 * (buildSpeechRequest). Gives a whole WAV file. A 429 or 503 is tried again up to three times,
 * after the waits in RETRY_WAITS_MS. Every thrown message holds a status or a short reason, never the key.
 */
export async function requestSpeech(text: string, key: string, deps: SpeechDeps): Promise<Buffer> {
  const body = JSON.stringify(buildSpeechRequest(text));
  for (let attempt = 0; ; attempt++) {
    const response = await deps.fetch(speechUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
      signal: AbortSignal.timeout(60_000),
    });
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

/**
 * A quiet sine tone as a WAV file, about 0.35 s for each word of the text, for testing the
 * mixing without the API (--fake-narration). The tone is at a low level, so a test run is never loud.
 */
export function fakeWav(text: string): Buffer {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const count = Math.round(words * 0.35 * SPEECH_SAMPLE_RATE);
  const samples = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) samples.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / SPEECH_SAMPLE_RATE) * 1_200), i * 2);
  return Buffer.from(wavOfPcm({ audio: samples.toString('base64'), sampleRate: SPEECH_SAMPLE_RATE }), 'base64');
}

interface CacheEntry {
  key: string;
}

/**
 * The audio of one scene from the cache in `dir`, or from one speech request that is then kept.
 * The file is `<slug>.wav`, next to `<slug>.json` that holds the hash of the text, voice, and model.
 * A file with the same hash is reused and makes no request.
 */
export async function cachedNarration(
  dir: string,
  slug: string,
  text: string,
  ask: (text: string) => Promise<Buffer>,
): Promise<{ wav: Buffer; fromCache: boolean }> {
  const key = narrationKey(text);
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
  await writeFile(keyPath, `${JSON.stringify({ key } satisfies CacheEntry)}\n`);
  return { wav, fromCache: false };
}

// ---------------------------------------------------------------------------------------------
// Timing.

/** How long after its title card a narration starts, in seconds. */
export const NARRATION_DELAY_S = 0.5;
/** How long a scene keeps showing after its narration ends, in seconds. */
export const NARRATION_TAIL_S = 0.4;
/** The video stays under this length, in seconds (2 minutes 55 seconds). */
export const MAX_VIDEO_S = 175;

export interface SceneTimingInput {
  name: string;
  /** The length of the recorded footage, in seconds. */
  footage: number;
  /** When the title card ends in the footage, in seconds. */
  cardEnd: number;
  /** The length of the narration audio, or null when the scene has none. */
  narration: number | null;
}

export interface SceneTiming {
  name: string;
  /** When the scene starts in the video. */
  start: number;
  /** The scene's length in the video, with any held last frame. */
  duration: number;
  /** How long the last frame is held, 0 when the footage is long enough. */
  hold: number;
  /** When a narration would start in the video, with or without audio. */
  speechStart: number;
  /** When the narration audio starts in the video, or null. */
  narrationStart: number | null;
  /** When the narration ends in the video, or null. */
  narrationEnd: number | null;
}

/**
 * Where each scene and narration falls in the video. A narration starts NARRATION_DELAY_S after
 * the title card ends. When it would end after the footage, the last frame is held so the
 * sentence is not cut.
 */
export function planScenes(inputs: readonly SceneTimingInput[]): SceneTiming[] {
  const plan: SceneTiming[] = [];
  let start = 0;
  for (const input of inputs) {
    const narrationStart = input.narration === null ? null : input.cardEnd + NARRATION_DELAY_S;
    const narrationEnd = narrationStart === null || input.narration === null ? null : narrationStart + input.narration;
    const needed = narrationEnd === null ? 0 : narrationEnd + NARRATION_TAIL_S;
    const duration = Math.max(input.footage, needed);
    plan.push({
      name: input.name,
      start,
      duration,
      hold: duration - input.footage,
      speechStart: start + input.cardEnd + NARRATION_DELAY_S,
      narrationStart: narrationStart === null ? null : start + narrationStart,
      narrationEnd: narrationEnd === null ? null : start + narrationEnd,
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

/** The cue of each narrated scene, from its narration and its place in the video. A scene with no audio gets about 0.35 s for each word. */
export function cuesOf(plan: readonly SceneTiming[], script: readonly SceneNarration[]): Cue[] {
  const cues: Cue[] = [];
  for (const scene of plan) {
    const line = script.find((each) => each.scene === scene.name);
    if (line === undefined) continue;
    const words = line.narration.split(/\s+/).length;
    const start = scene.narrationStart ?? scene.speechStart;
    const end = scene.narrationEnd ?? Math.min(start + words * 0.35, scene.start + scene.duration);
    cues.push({ start, end, text: line.narration });
  }
  return cues;
}
