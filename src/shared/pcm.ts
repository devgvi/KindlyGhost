// Speech audio from Gemini (task 23.3, 24.4). Google's TTS guide says the 3.8 TTS models send a
// WAV file (24 kHz, mono, 16-bit signed little-endian PCM) for a single reply, and older models
// raw PCM ("audio/L16;rate=24000"). The service worker keeps Google's WAV file as it came, or
// wraps raw PCM in a WAV header (speechWav), and the offscreen document plays that file with an
// <audio> element. Only the Web Audio fallback needs the PCM back (pcmOfReply, pcmSamples).
import { SPEECH_SAMPLE_RATE } from './constants.ts';

/** Raw 16-bit little-endian mono PCM as base64, with its sample rate. */
export interface Pcm {
  audio: string;
  sampleRate: number;
}

/** A whole WAV file as base64, with its sample rate (task 24.4). */
export interface WavAudio {
  audio: string;
  sampleRate: number;
}

/** The bytes of base64 data, or null when it is broken. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const tag = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));

interface ParsedWav {
  pcm: Pcm;
  /** Whether the sizes in the header match the file, so that a player reads it to the end. */
  clean: boolean;
}

/** The PCM in a WAV file of 16-bit mono PCM, or null for any other file. */
function parseWav(bytes: Uint8Array): ParsedWav | null {
  if (bytes.length < 12 || tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WAVE') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sampleRate = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = tag(bytes, at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const bits = view.getUint16(body + 14, true);
      if (format !== 1 || channels !== 1 || bits !== 16) return null;
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === 'data') {
      // A streamed WAV may give a size past the end, so the data runs to the end of the file then.
      const end = Math.min(body + size, bytes.length);
      if (sampleRate <= 0) return null;
      const clean = view.getUint32(4, true) === bytes.length - 8 && body + size === bytes.length;
      return { pcm: { audio: base64Of(bytes.subarray(body, end)), sampleRate }, clean };
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** The size of base64 data in bytes. */
export function base64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/** A WAV file of raw 16-bit little-endian mono PCM: the 44-byte header, then the samples. As base64. */
export function wavOfPcm({ audio, sampleRate }: Pcm): string {
  const data = bytesOf(audio) ?? new Uint8Array(0);
  const wav = new Uint8Array(44 + data.length);
  const view = new DataView(wav.buffer);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < value.length; i++) wav[at + i] = value.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + data.length, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);                   // PCM
  view.setUint16(22, 1, true);                   // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);      // bytes each second
  view.setUint16(32, 2, true);                   // bytes each sample
  view.setUint16(34, 16, true);                  // bits each sample
  text(36, 'data');
  view.setUint32(40, data.length, true);
  wav.set(data, 44);
  return base64Of(wav);
}

/**
 * The WAV file to play from Gemini's inlineData (task 24.4): Google's own WAV as it came, when
 * its header sizes are right, and a new header around its PCM when they are not, or around raw
 * PCM ("audio/L16"). Null when the reply is neither a 16-bit mono WAV nor raw 16-bit PCM.
 */
export function speechWav(data: string, mimeType: string): WavAudio | null {
  if (mimeType.toLowerCase().includes('wav')) {
    const bytes = bytesOf(data);
    const parsed = bytes === null ? null : parseWav(bytes);
    if (parsed === null) return null;
    return parsed.clean ? { audio: data, sampleRate: parsed.pcm.sampleRate } : { audio: wavOfPcm(parsed.pcm), sampleRate: parsed.pcm.sampleRate };
  }
  const pcm = pcmOfReply(data, mimeType);
  return pcm === null ? null : { audio: wavOfPcm(pcm), sampleRate: pcm.sampleRate };
}

/** Raw PCM and its sample rate from Gemini's inlineData, or null when it is neither WAV nor raw 16-bit PCM. */
export function pcmOfReply(data: string, mimeType: string): Pcm | null {
  const type = mimeType.toLowerCase();
  if (type.includes('wav')) {
    const bytes = bytesOf(data);
    return bytes === null ? null : (parseWav(bytes)?.pcm ?? null);
  }
  if (type.startsWith('audio/l16') || type.includes('pcm')) {
    const rate = Number(/rate=(\d+)/.exec(type)?.[1] ?? SPEECH_SAMPLE_RATE);
    return data === '' || !(rate > 0) ? null : { audio: data, sampleRate: rate };
  }
  return null;
}

/** The samples of raw 16-bit little-endian PCM, from -1 to 1, for an AudioBuffer. Empty when the base64 is broken. */
export function pcmSamples(audio: string): Float32Array<ArrayBuffer> {
  const bytes = bytesOf(audio);
  if (bytes === null) return new Float32Array(0);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 0x8000;
  return samples;
}
