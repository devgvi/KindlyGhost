// Task 34.1: the ElevenLabs voice for the demo video (--elevenlabs). The request, the cache key, the request
// count, the flag conflicts, and the plain error messages. tools/record-demo.ts uses it. Nothing here runs at import,
// so the unit tests can load it, and no test makes a real request.
//
// The key comes in as an argument and goes only in the xi-api-key header. It is never printed, never written to a
// file, never in the cache key, and never in an error message: every line goes through the logger of
// tools/demo-narration.ts (makeLogger), which removes it first.
//
// The API was checked against ElevenLabs' own documentation on 2026-11-24:
//   https://elevenlabs.io/docs/api-reference/text-to-speech/convert (the endpoint, query, and body)
//   https://elevenlabs.io/docs/overview/models (the models)
//   https://elevenlabs.io/docs/overview/capabilities/voices and
//   https://elevenlabs.io/docs/help-center/product/voices/my-voices/what-are-default-voices (the voices)
//   https://elevenlabs.io/docs/help-center/technical/api-error-code-400-or-401 and ...-429 (the errors)
//
// What the documentation confirms, and where it differs from the task text:
//  - Endpoint: POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}, key in the xi-api-key header. As in the task.
//  - Output format: `output_format` is a QUERY parameter, not a body field. `pcm_24000` (raw 16-bit little-endian mono
//    PCM at 24 kHz) is allowed, and so is `wav_24000`. The docs say PCM and WAV at 44.1 kHz need the Pro plan, so 24 kHz
//    is also the highest rate a free plan can use. We take `pcm_24000` and wrap it in a WAV header ourselves (wavOfPcm),
//    because a streamed WAV header can carry no length. The sample rate then equals Gemini's, so the mix is shared.
//  - Model: `eleven_multilingual_v2` is the documented default of this endpoint, "most stable on long-form", and takes
//    voice_settings with speed. The task text says "or the newest equivalent", and the newest is `eleven_v4`, but its page
//    says "Style and Speed sliders are not available in Eleven v4", so the slow speed of 0.9 would be ignored. The docs
//    list the `eleven_multilingual_v2` limit as 10,000 characters a request, far above a part of the narration.
//  - voice_settings: `stability`, `similarity_boost`, `style`, and `speed` are all documented, with the values below.
//    `speed` below 1 slows the voice down. `use_speaker_boost` is left at its default.
//  - previous_text and next_text: supported, as optional strings. They only give context, and are not spoken.
//  - Voices: this differs from the task text. The docs say that the Default (premade) voices expire on December 31, 2026
//    and are only available for accounts created before March 2026, and that Voice Library voices (which include the
//    replacements) are "not available via the API to free tier users". So no voice id is certain to work on a new free
//    account. A voice that a plan cannot use is answered with a plain message (voiceNotAllowed), and ELEVENLABS_VOICE_ID
//    overrides the default.
//  - Errors: 400 and 401 hold `detail.status` (`invalid_api_key`, `voice_not_found`, `quota_exceeded`, ...). A used-up
//    quota comes back as one of these, not as a 429. A 429 means `too_many_concurrent_requests` or `system_busy`, which
//    a retry may fix.
//
// Task 35.1: the HTTP 400 of the first real run, and what the documentation says about each suspect.
// The real run got "HTTP 400" on every request with no reason, because the reply body was never read. It is read now
// (readErrorInfo), and `--check-voice` makes one request to show it. What the docs (re-read on 2026-11-24) say:
//  - `output_format=pcm_24000`: allowed, and the page names only 44.1 kHz PCM and WAV as Pro-plan formats. Not the likely cause.
//    If a plan still refuses it, the request asks for `mp3_44100_128` (the documented default) and ffmpeg makes the 24 kHz WAV.
//  - `speed`: a documented voice setting. A check of the live API by a third-party project found that `eleven_multilingual_v2`
//    takes 0.7 to 1.2, so 0.9 is inside. Not the likely cause. (ElevenLabs does not state the range on its reference page.)
//  - `previous_text` and `next_text`: documented optional strings for this endpoint. Not the likely cause.
//  - The voice: the most likely cause. Our default voice (Sarah) is a Default voice, and the docs say Default voices are
//    only for accounts made before March 2026 and end on December 31, 2026. For a voice that an account does not have,
//    ElevenLabs answers HTTP 400 (`voice_not_found`, and in older SDK reports `voice_does_not_exist`), which the first
//    version did not name. The replacement voices are Voice Library voices, which the docs say a free plan cannot use through
//    the API (a 402 `paid_plan_required`). So a new free account must set ELEVENLABS_VOICE_ID to a voice from its own
//    "My Voices" list. `--check-voice` shows which of these it is.
//  - A 400 or a 422 whose detail names one of our options is answered with one retry without that option (retryWithout).
import { wavOfPcm } from '../src/shared/pcm.ts';
import { DailyLimitError, RETRY_WAITS_MS, scrub, wavSeconds } from './demo-narration.ts';

export const ELEVENLABS_ORIGIN = 'https://api.elevenlabs.io';
export const ELEVENLABS_KEY_VARIABLE = 'ELEVENLABS_API_KEY';
export const ELEVENLABS_VOICE_VARIABLE = 'ELEVENLABS_VOICE_ID';
export const ELEVENLABS_MODEL_ID = 'eleven_multilingual_v2';
/** Raw mono 16-bit PCM at 24 kHz, the same rate as Gemini's speech. The Pro plan is needed for 44.1 kHz. */
export const ELEVENLABS_OUTPUT_FORMAT = 'pcm_24000';
export const ELEVENLABS_SAMPLE_RATE = 24_000;

/**
 * The default voice is Sarah, a premade female English voice. ElevenLabs describes her as "Mature, Reassuring,
 * Confident", which is the calm and kind tone that people aged 65 and over need. She is a Default voice, so she
 * works on free-plan keys of accounts made before March 2026, and she is withdrawn on December 31, 2026 (see above).
 * A newer account sets ELEVENLABS_VOICE_ID to a voice that its plan can use.
 */
export const DEFAULT_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL';
/** The voice settings for a slow, calm delivery. */
export const VOICE_SETTINGS = { stability: 0.6, similarity_boost: 0.75, style: 0, speed: 0.9 } as const;

/** ElevenLabs bills by character, and the free plan has about 10,000 a month. */
export const FREE_PLAN_CHARACTERS = 10_000;
/** A run above this many characters prints a warning. */
export const CHARACTER_WARNING = 3_000;

export const KEY_REJECTED_MESSAGE = 'ElevenLabs did not accept the key.';
export const LIMIT_MESSAGE = 'ElevenLabs limit reached, nothing already made is lost, run the same command again.';
export const VOICE_NOT_FOUND_MESSAGE = `ElevenLabs could not find that voice in your account. Open "My Voices" in ElevenLabs, copy the ID of a voice you can use, and set ${ELEVENLABS_VOICE_VARIABLE} to it.`;
export const VOICE_NOT_ALLOWED_MESSAGE = `Your ElevenLabs plan cannot use that voice from a program. Set ${ELEVENLABS_VOICE_VARIABLE} to a voice from your own "My Voices" list.`;

/** The `detail.status` words that mean the voice itself is the problem. Every other request of the run would fail the same way. */
const VOICE_MISSING_STATUSES: readonly string[] = ['voice_not_found', 'voice_does_not_exist'];

/** The most characters of any value that is printed from an ElevenLabs error reply. */
export const DETAIL_MAX_CHARS = 200;
/** The audio type that every plan can use, and that ffmpeg turns into the 24 kHz mono WAV. */
export const FALLBACK_OUTPUT_FORMAT = 'mp3_44100_128';
/** The text of the one-request voice check (--check-voice). */
export const CHECK_TEXT = 'Hello, this is a test.';
/** The file that the voice check writes, in the demo folder. */
export const VOICE_CHECK_FILE = 'voice-check.wav';

/** The options of a request that a retry may leave out. */
export type DroppableOption = 'output_format' | 'speed' | 'previous_text' | 'next_text' | 'voice_settings';
export const DROPPABLE_OPTIONS: readonly DroppableOption[] = ['output_format', 'previous_text', 'next_text', 'speed', 'voice_settings'];

/** One plain line for each option that a retry leaves out. */
export const DROPPED_LINES: Record<DroppableOption, string> = {
  output_format: 'ElevenLabs did not take the audio type. I asked for a different type and then changed it.',
  speed: 'ElevenLabs did not accept the speed setting, so the voice now speaks at its normal speed.',
  previous_text: 'ElevenLabs did not accept the text before the line, so I now ask without it.',
  next_text: 'ElevenLabs did not accept the text after the line, so I now ask without it.',
  voice_settings: 'ElevenLabs did not accept the voice settings, so I now ask without them.',
};

/** What a run remembers between requests, so a refused option is left out of every later request and not asked about again. */
export interface ElevenLabsSession {
  /** The options that every request leaves out, because a retry without them worked. */
  dropped: DroppableOption[];
  /** The options that the last good request left out. The cache key of its audio is made from this. */
  used: readonly DroppableOption[];
}

export const newSession = (): ElevenLabsSession => ({ dropped: [], used: [] });

/** What to print when the key is missing: how to set it in the terminal without it being shown or saved. */
export const missingKeyLines = (): string[] => [
  `This needs your ElevenLabs key in the ${ELEVENLABS_KEY_VARIABLE} environment variable. Set it in the terminal like this:`,
  '',
  `  read -s ${ELEVENLABS_KEY_VARIABLE} && export ${ELEVENLABS_KEY_VARIABLE}`,
  '',
  'Paste the key and press Enter. Nothing shows while you type. Then run the same command again. The key is sent only to ElevenLabs. It is never printed or saved in a file.',
];

/** The message when --elevenlabs is used with another voice, or null. The run stops before any request. */
export function elevenLabsConflict(flags: ReadonlySet<string>): string | null {
  if (!flags.has('--elevenlabs')) return null;
  const clash = ['--narrate', '--mac-voice', '--fake-narration'].filter((flag) => flags.has(flag));
  return clash.length === 0 ? null : `--elevenlabs does not work with ${clash.join(' or ')}. Each of them is a different voice, so use only one. Nothing was sent.`;
}

/** The voice id to use: ELEVENLABS_VOICE_ID when it is set, else the default. An id that is not plain letters and digits is refused. */
export function chooseVoiceId(value: string | undefined): { voiceId: string } | { error: string } {
  const wanted = (value ?? '').trim();
  if (wanted === '') return { voiceId: DEFAULT_VOICE_ID };
  return /^[A-Za-z0-9]{10,40}$/.test(wanted) ? { voiceId: wanted } : { error: `${ELEVENLABS_VOICE_VARIABLE} does not look like a voice id. It has letters and digits only.` };
}

/** The text before and after a part, which ElevenLabs reads for context and does not speak. */
export interface SpeechContext {
  previousText?: string;
  nextText?: string;
}

/** The output format of a request that leaves out `dropped`: pcm_24000, or the plain MP3 type when that was refused. */
const formatOf = (dropped: readonly DroppableOption[]): string => (dropped.includes('output_format') ? FALLBACK_OUTPUT_FORMAT : ELEVENLABS_OUTPUT_FORMAT);

/** The URL of a speech request. The voice id is a path part and the output format is a query parameter. */
export const elevenLabsUrl = (voiceId: string, dropped: readonly DroppableOption[] = []): string =>
  `${ELEVENLABS_ORIGIN}/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${formatOf(dropped)}`;

export interface ElevenLabsBody {
  text: string;
  model_id: string;
  voice_settings?: { stability: number; similarity_boost: number; style: number; speed?: number };
  previous_text?: string;
  next_text?: string;
}

/** The body of a speech request. `dropped` lists the options that a retry leaves out, and the rest stays as it is. */
export function elevenLabsBody(text: string, context: SpeechContext = {}, dropped: readonly DroppableOption[] = []): ElevenLabsBody {
  const withoutSpeed = { stability: VOICE_SETTINGS.stability, similarity_boost: VOICE_SETTINGS.similarity_boost, style: VOICE_SETTINGS.style };
  return {
    text,
    model_id: ELEVENLABS_MODEL_ID,
    ...(dropped.includes('voice_settings') ? {} : { voice_settings: dropped.includes('speed') ? withoutSpeed : VOICE_SETTINGS }),
    ...(context.previousText === undefined || dropped.includes('previous_text') ? {} : { previous_text: context.previousText }),
    ...(context.nextText === undefined || dropped.includes('next_text') ? {} : { next_text: context.nextText }),
  };
}

/**
 * What decides the audio of a part, for the cache: the voice id, the model, the output format, the voice settings, and
 * the text before and after it, all as the request that worked sent them (task 35.1: a retry without an option has its own
 * key). The text of the part itself is hashed next to this (cachedNarration). The key of the account is never part of it.
 */
export function elevenLabsVoiceKey(voiceId: string, context: SpeechContext = {}, dropped: readonly DroppableOption[] = []): string {
  const body = elevenLabsBody('', context, dropped);
  return `elevenlabs|${voiceId}|${ELEVENLABS_MODEL_ID}|${formatOf(dropped)}|${JSON.stringify(body.voice_settings ?? null)}|${JSON.stringify([body.previous_text ?? null, body.next_text ?? null])}`;
}

/**
 * Every cache key that a part may have been kept under: the original request, the request with what this run already left
 * out, and each single option left out. A part is found whichever of these made it, so a re-run asks for nothing twice.
 */
export function cacheKeyCandidates(voiceId: string, context: SpeechContext, session: ElevenLabsSession): string[] {
  const sets: (readonly DroppableOption[])[] = [[], session.dropped, ...DROPPABLE_OPTIONS.map((option) => [option] as const)];
  return [...new Set(sets.map((dropped) => elevenLabsVoiceKey(voiceId, context, dropped)))];
}

/** The ffmpeg arguments that turn the MP3 file `input` into the 24 kHz mono 16-bit WAV file `output`. */
export const mp3ToWavArgs = (input: string, output: string): string[] => [
  '-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-ac', '1', '-ar', String(ELEVENLABS_SAMPLE_RATE), '-c:a', 'pcm_s16le', output,
];

export interface ElevenLabsPart {
  text: string;
  /** Whether the audio is in the cache already. */
  kept: boolean;
}

/** The requests that a run makes (parts not in the cache) and the characters that they hold. Only the text of a part is counted. */
export function elevenLabsPlan(parts: readonly ElevenLabsPart[]): { requests: number; characters: number; lines: string[] } {
  const needed = parts.filter((part) => !part.kept);
  const characters = needed.reduce((sum, part) => sum + part.text.length, 0);
  const lines = [
    `This run will make ${needed.length} ElevenLabs speech ${needed.length === 1 ? 'request' : 'requests'} (one for each line not in the cache yet), with ${characters.toLocaleString('en-GB')} characters. ElevenLabs bills by characters, and the free plan has about ${FREE_PLAN_CHARACTERS.toLocaleString('en-GB')} a month.`,
    'If ElevenLabs stops the run, run the same command again later; the audio already made is kept.',
  ];
  if (characters > CHARACTER_WARNING) lines.push(`WARNING: ${characters.toLocaleString('en-GB')} characters is more than ${CHARACTER_WARNING.toLocaleString('en-GB')}. On the free plan it uses a large part of the month's ${FREE_PLAN_CHARACTERS.toLocaleString('en-GB')}.`);
  return { requests: needed.length, characters, lines };
}

/** A failure that every other request of the run would share (a refused key, a used-up limit, a voice that cannot be used), so the run stops asking. */
export class ElevenLabsStopError extends DailyLimitError {}

export interface ElevenLabsDeps {
  fetch: (
    url: string,
    init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
  ) => Promise<{ status: number; ok: boolean; arrayBuffer: () => Promise<ArrayBuffer>; json: () => Promise<unknown> }>;
  sleep: (ms: number) => Promise<void>;
  /** Every secret to remove from printed text besides the ElevenLabs key: the Gemini key (task 35.1). */
  secrets?: readonly string[];
  /** Where plain one-line notes go. In the recorder this is its `out` logger, which removes both keys as well. */
  log?: (line: string) => void;
  /** Turns MP3 audio into a 24 kHz mono WAV file with ffmpeg (mp3ToWavArgs). Only the MP3 fallback needs it. */
  mp3ToWav?: (mp3: Buffer) => Promise<Buffer>;
}

/** What an error reply says, ready to print: each value is scrubbed of the keys and cut to DETAIL_MAX_CHARS. */
export interface ErrorInfo {
  /** `detail.status`, such as `voice_not_found`. Empty for the list form. */
  status: string;
  /** `detail.message`, or for the list form every `loc: msg` joined. */
  message: string;
  /** The words to print: `status: message`, or the list form. Empty when the reply had no readable detail. */
  text: string;
  /** The whole detail in lower case, to find the option that it names. Never printed. */
  haystack: string;
}

function cut(value: string, secrets: readonly string[]): string {
  const clean = scrub(value, secrets).replace(/\s+/g, ' ').trim();
  return clean.length > DETAIL_MAX_CHARS ? `${clean.slice(0, DETAIL_MAX_CHARS - 1)}…` : clean;
}

/**
 * Reads the reason of a reply that was not OK. Two shapes are documented: `detail: { status, message }` for 400, 401, and
 * 402 replies, and `detail: [{ loc, msg, type }]` for 422 validation errors. A plain `detail` string is read too.
 * The request headers are never part of it, and the keys are removed from every value before it is cut.
 */
export async function readErrorInfo(response: { json: () => Promise<unknown> }, secrets: readonly string[] = []): Promise<ErrorInfo> {
  let detail: unknown;
  try {
    detail = ((await response.json()) as { detail?: unknown } | null)?.detail;
  } catch {
    detail = undefined;
  }
  const word = (value: unknown): string => (typeof value === 'string' ? value : '');
  if (Array.isArray(detail)) {
    const items = detail.slice(0, 5).map((item: unknown) => {
      const entry = item as { loc?: unknown; msg?: unknown } | null;
      const place = entry?.loc;
      return { loc: Array.isArray(place) ? place.map(String).join('.') : '', msg: word(entry?.msg) };
    });
    const message = items.map(({ loc, msg }) => (loc === '' ? cut(msg, secrets) : `${cut(loc, secrets)}: ${cut(msg, secrets)}`)).join('; ');
    return { status: '', message, text: message, haystack: items.map(({ loc, msg }) => `${loc} ${msg}`).join(' ').toLowerCase() };
  }
  if (typeof detail === 'string') return { status: '', message: cut(detail, secrets), text: cut(detail, secrets), haystack: detail.toLowerCase() };
  const fields = (detail ?? {}) as { status?: unknown; message?: unknown };
  const status = cut(word(fields.status), secrets);
  const message = cut(word(fields.message), secrets);
  return { status, message, text: [status, message].filter((part) => part !== '').join(': '), haystack: `${word(fields.status)} ${word(fields.message)}`.toLowerCase() };
}

/**
 * The option of the request that a 400 or 422 detail names, which a retry leaves out, or null. Only an option that the
 * request really holds and has not left out yet counts, so a retry always changes the request.
 */
export function retryWithout(info: ErrorInfo, context: SpeechContext, dropped: readonly DroppableOption[]): DroppableOption | null {
  const names: readonly [DroppableOption, RegExp][] = [
    ['output_format', /output_format/],
    ['previous_text', /previous_text/],
    ['next_text', /next_text/],
    ['speed', /\bspeed\b/],
    ['voice_settings', /voice_settings|stability|similarity_boost|\bstyle\b|speaker_boost/],
  ];
  const holds = (option: DroppableOption): boolean => {
    if (dropped.includes(option)) return false;
    if (option === 'previous_text') return context.previousText !== undefined;
    if (option === 'next_text') return context.nextText !== undefined;
    if (option === 'speed') return !dropped.includes('voice_settings');
    return true;
  };
  return names.find(([option, pattern]) => holds(option) && pattern.test(info.haystack))?.[0] ?? null;
}

/** What went wrong in a failed request, for the voice check. Kept apart from the message, which stays plain. */
export interface ElevenLabsFailure {
  httpStatus: number;
  detailStatus: string;
  detailMessage: string;
}

const failures = new WeakMap<Error, ElevenLabsFailure>();

/** The HTTP status and the detail of the reply behind an error from requestElevenLabs, or null when it has none. */
export const failureOf = (error: unknown): ElevenLabsFailure | null => (error instanceof Error ? (failures.get(error) ?? null) : null);

function failed<T extends Error>(error: T, httpStatus: number, info: ErrorInfo): T {
  failures.set(error, { httpStatus, detailStatus: info.status, detailMessage: info.message });
  return error;
}

/** The WAV file of good audio: raw PCM gets a header, and MP3 (after a refused pcm format) goes through ffmpeg. */
async function wavOfReply(audio: Buffer, dropped: readonly DroppableOption[], deps: ElevenLabsDeps): Promise<Buffer> {
  if (audio.length < 2) throw new Error('The ElevenLabs reply held no audio.');
  if (dropped.includes('output_format')) {
    if (deps.mp3ToWav === undefined) throw new Error('The MP3 audio from ElevenLabs could not be turned into a WAV file.');
    return deps.mp3ToWav(audio);
  }
  return Buffer.from(wavOfPcm({ audio: audio.subarray(0, audio.length - (audio.length % 2)).toString('base64'), sampleRate: ELEVENLABS_SAMPLE_RATE }), 'base64');
}

export interface RequestOptions {
  /** What the run has learned about refused options. A new one is made when it is not given. */
  session?: ElevenLabsSession;
  /** Makes this one request only: no wait and retry of a 429 or 503, and no retry without an option. For --check-voice. */
  once?: boolean;
}

/**
 * Asks ElevenLabs to read one text, and gives a whole 24 kHz mono WAV file. A 429 or 503 is tried again up to three
 * times, after the waits of requestSpeech. Task 35.1: a 400 or 422 whose detail names one of our options (retryWithout) is
 * tried once more without that option, and the options left out are kept in the session for the next requests. Every
 * thrown message is plain, holds a status and the reason that ElevenLabs gave (cut and scrubbed), and never the key.
 */
export async function requestElevenLabs(text: string, context: SpeechContext, key: string, voiceId: string, deps: ElevenLabsDeps, options: RequestOptions = {}): Promise<Buffer> {
  const session = options.session ?? newSession();
  const once = options.once === true;
  const secrets = [key, ...(deps.secrets ?? [])];
  let waits = 0;
  let trial: DroppableOption | null = null;
  for (;;) {
    const sent = [...session.dropped];
    const response = await deps.fetch(elevenLabsUrl(voiceId, sent), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
      body: JSON.stringify(elevenLabsBody(text, context, sent)),
      signal: AbortSignal.timeout(60_000),
    });
    if (response.ok) {
      const wav = await wavOfReply(Buffer.from(await response.arrayBuffer()), sent, deps);
      session.used = sent;
      if (trial !== null) deps.log?.(DROPPED_LINES[trial]);
      return wav;
    }
    const info = await readErrorInfo(response, secrets);
    // A retry that did not help leaves nothing behind: the option stays in the next request.
    const giveUp = <T extends Error>(error: T): T => {
      if (trial !== null) session.dropped = session.dropped.filter((option) => option !== trial);
      return failed(error, response.status, info);
    };
    const stop = (message: string): never => {
      if (info.text !== '') deps.log?.(`ElevenLabs says (HTTP ${response.status}): ${info.text}`);
      throw giveUp(new ElevenLabsStopError(message));
    };
    if (info.status === 'quota_exceeded') stop(LIMIT_MESSAGE);
    if ((response.status === 429 || response.status === 503) && !once && waits < RETRY_WAITS_MS.length) {
      await deps.sleep(RETRY_WAITS_MS[waits] ?? 20_000);
      waits++;
      continue;
    }
    if (response.status === 429) stop(LIMIT_MESSAGE);
    if (VOICE_MISSING_STATUSES.includes(info.status)) stop(VOICE_NOT_FOUND_MESSAGE);
    if (response.status === 402 || info.status === 'paid_plan_required') stop(VOICE_NOT_ALLOWED_MESSAGE);
    if (response.status === 401) stop(KEY_REJECTED_MESSAGE);
    if (!once && trial === null && (response.status === 400 || response.status === 422)) {
      const option = retryWithout(info, context, session.dropped);
      if (option !== null) {
        trial = option;
        session.dropped.push(option);
        continue;
      }
    }
    throw giveUp(new Error(`The ElevenLabs speech request failed with HTTP ${response.status}.${info.text === '' ? '' : ` ElevenLabs says: ${info.text}`}`));
  }
}

/** The result of the one-request voice check (--check-voice). */
export interface VoiceCheck {
  ok: boolean;
  /** The audio, on success. */
  wav: Buffer | null;
  seconds: number;
  /** The HTTP status and the detail, when ElevenLabs answered with an error. */
  failure: ElevenLabsFailure | null;
  /** What to do next, in plain words, when the failure is one that the run stops on. */
  advice: string;
  /** The scrubbed message of a failure that never got an answer (no network, for example). */
  reason: string;
}

/**
 * Makes exactly one request with CHECK_TEXT, the chosen voice, and the same settings as a run, and says what came back.
 * It does not wait, retry, or leave out any option, so the reply is the plain truth about the voice.
 */
export async function checkElevenLabsVoice(key: string, voiceId: string, deps: ElevenLabsDeps): Promise<VoiceCheck> {
  const quiet: ElevenLabsDeps = { fetch: deps.fetch, sleep: deps.sleep, ...(deps.secrets === undefined ? {} : { secrets: deps.secrets }) };
  try {
    const wav = await requestElevenLabs(CHECK_TEXT, {}, key, voiceId, quiet, { once: true });
    return { ok: true, wav, seconds: wavSeconds(wav), failure: null, advice: '', reason: '' };
  } catch (error) {
    return {
      ok: false,
      wav: null,
      seconds: 0,
      failure: failureOf(error),
      advice: error instanceof ElevenLabsStopError ? error.message : '',
      reason: scrub(error instanceof Error ? error.message : String(error), [key, ...(deps.secrets ?? [])]),
    };
  }
}

/** The lines that the voice check prints. On success: "ElevenLabs voice works" and the length. On failure: the status and the detail. */
export function voiceCheckLines(check: VoiceCheck, voiceId: string, file: string): string[] {
  if (check.ok) return [`ElevenLabs voice works. The test audio is ${check.seconds.toFixed(1)} s long.`, `Voice ID: ${voiceId}. The audio is saved in ${file}.`];
  const lines = [`The ElevenLabs voice check did not work. Voice ID: ${voiceId}.`];
  if (check.failure === null) lines.push(`ElevenLabs did not answer. ${check.reason}`);
  else lines.push(`HTTP status: ${check.failure.httpStatus}`, `detail.status: ${check.failure.detailStatus === '' ? '(none)' : check.failure.detailStatus}`, `detail.message: ${check.failure.detailMessage === '' ? '(none)' : check.failure.detailMessage}`);
  if (check.advice !== '') lines.push(check.advice);
  lines.push('Nothing was recorded.');
  return lines;
}
