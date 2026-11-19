// Speech audio from Gemini (task 23.3). Google's TTS guide says the 3.8 TTS models send a WAV
// file (24 kHz, mono, 16-bit signed little-endian PCM) for a single reply, and older models raw
// PCM ("audio/L16;rate=24000"). The service worker turns either into raw PCM with its sample
// rate, and the content script turns raw PCM into the numbers that an AudioBuffer holds.
import { SPEECH_SAMPLE_RATE } from './constants.ts';

/** Raw 16-bit little-endian mono PCM as base64, with its sample rate. */
export interface Pcm {
  audio: string;
  sampleRate: number;
}

function bytesOf(base64: string): Uint8Array | null {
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

/** The PCM in a WAV file of 16-bit mono PCM, or null for any other file. */
function wavPcm(bytes: Uint8Array): Pcm | null {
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
      return sampleRate > 0 ? { audio: base64Of(bytes.subarray(body, end)), sampleRate } : null;
    }
    at = body + size + (size % 2);
  }
  return null;
}

/** Raw PCM and its sample rate from Gemini's inlineData, or null when it is neither WAV nor raw 16-bit PCM. */
export function pcmOfReply(data: string, mimeType: string): Pcm | null {
  const type = mimeType.toLowerCase();
  if (type.includes('wav')) {
    const bytes = bytesOf(data);
    return bytes === null ? null : wavPcm(bytes);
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
