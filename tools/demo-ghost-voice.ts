// The Ghost's own voice in the demo video (task 42.1). Playwright records pictures but no sound, so the words that the
// Ghost reads out loud are put into the video afterwards, by tools/record-demo.ts. The extension asks Gemini's speech model
// for each line it reads (src/helper/cloud-request.ts, buildSpeechRequest). With --live the recorder passes that request on
// and keeps the answer, so the video has the Ghost's real voice. Without --live a stand-in answers it with a macOS voice that
// differs from the narrator's. The audio is kept in demo/ghost-voice/ by its text and voice, so a run again asks for no line
// that it already has. Nothing here runs at import, so the unit tests can load it.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { speechWav } from '../src/shared/pcm.ts';

/** A moment in the footage of one scene, in seconds: the Ghost starts a line (a cue), or the extension asks for one (a capture). */
export interface VoiceMoment {
  at: number;
  /** The words. A cue with no words takes the first line that the extension asked for at or after it. */
  text: string | null;
}

/** One line of the Ghost's voice, placed in a scene, in seconds from the start of the scene as played. */
export interface PlacedLine {
  start: number;
  end: number;
  text: string;
  file: string;
}

/** The words of a line, as the cache and the match compare them. */
export const normalText = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether a request body to Gemini asks for speech (responseModalities holds AUDIO). */
export function isSpeechRequest(body: unknown): boolean {
  const modalities = (body as { generationConfig?: { responseModalities?: unknown } } | null)?.generationConfig?.responseModalities;
  return Array.isArray(modalities) && modalities.includes('AUDIO');
}

/** The words of a speech request, or null. */
export function speechTextOf(body: unknown): string | null {
  const text = (body as { contents?: { parts?: { text?: unknown }[] }[] } | null)?.contents?.[0]?.parts?.[0]?.text;
  return typeof text === 'string' && text.trim() !== '' ? normalText(text) : null;
}

/** A reply in Gemini's shape that holds a WAV file, as the extension reads it (src/helper/cloud-run.ts, makeCloudSpeech). */
export const speechReply = (wavBase64: string): object => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: wavBase64 } }] } }] });

/** The WAV file in a reply from Gemini's speech model, as base64, or null when it holds no audio that the extension could play. */
export function wavOfSpeechReply(reply: unknown): string | null {
  const parts = (reply as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] } }[] } | null)?.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const { mimeType, data } = part.inlineData ?? {};
    const wav = typeof mimeType === 'string' && typeof data === 'string' ? speechWav(data, mimeType) : null;
    if (wav !== null) return wav.audio;
  }
  return null;
}

/** Where the audio of a line is kept: by its words and the voice that said it, so a new voice makes new files. */
export function ghostVoiceFile(dir: string, text: string, voice: string): string {
  return join(dir, `${createHash('sha256').update(JSON.stringify([normalText(text), voice])).digest('hex').slice(0, 24)}.wav`);
}

/** The macOS voices for the Ghost's stand-in, best first. None of them is the narrator's (MAC_VOICE_NAMES in tools/demo-narration.ts). */
export const GHOST_MAC_VOICES: readonly string[] = ['Karen', 'Moira', 'Tessa', 'Fiona', 'Victoria'];

/** The Ghost's stand-in voice from a `say -v '?'` listing: the first of GHOST_MAC_VOICES that is installed and is not the narrator's, or null. */
export function pickGhostMacVoice(listing: string, narrator: string | null): string | null {
  const installed = listing.split('\n').map((line) => line.trim().split(/\s{2,}|\s+(?=[a-z]{2}_[A-Z]{2})/)[0]?.trim() ?? '');
  return GHOST_MAC_VOICES.find((name) => name !== narrator && installed.some((each) => each === name || each.startsWith(`${name} (`))) ?? null;
}

/**
 * Places the Ghost's lines of one scene. Each cue is when its words show in the bubble, in seconds of the footage. A cue with
 * words takes the audio kept for those words. A cue with no words takes the first line that the extension asked for in the
 * same scene, at most `lead` seconds before the cue or after it. `time` turns seconds of the footage into seconds of the scene
 * as played, after fitting. A line starts `delay` seconds after its cue, and no line starts before the one before it ends.
 */
export function placeGhostLines(
  cues: readonly VoiceMoment[],
  captures: readonly VoiceMoment[],
  audio: ReadonlyMap<string, { file: string; seconds: number }>,
  time: (at: number) => number,
  { delay = 0.3, lead = 1 }: { delay?: number; lead?: number } = {},
): { lines: PlacedLine[]; missing: string[] } {
  const lines: PlacedLine[] = [];
  const missing: string[] = [];
  for (const cue of [...cues].sort((a, b) => a.at - b.at)) {
    const words = cue.text ?? captures.find((each) => each.text !== null && each.at >= cue.at - lead)?.text ?? null;
    const found = words === null ? undefined : audio.get(normalText(words));
    if (words === null || found === undefined) {
      missing.push(words ?? 'the line after the answer');
      continue;
    }
    const start = Math.max(time(cue.at) + delay, lines.at(-1)?.end ?? 0);
    lines.push({ start, end: start + found.seconds, text: normalText(words), file: found.file });
  }
  return { lines, missing };
}

/**
 * Places the Ghost's lines of a scene in the scene as played: each starts `delay` seconds after its moment in the footage, as
 * `time` maps it after fitting, and never before the line before it has ended.
 */
export function fitGhostLines(lines: readonly PlacedLine[], time: (at: number) => number, delay = 0.3): PlacedLine[] {
  const placed: PlacedLine[] = [];
  for (const line of lines) {
    const start = Math.max(time(line.start) + delay, placed.at(-1)?.end ?? 0);
    placed.push({ ...line, start, end: start + (line.end - line.start) });
  }
  return placed;
}
