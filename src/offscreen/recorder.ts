// Records one voice question in the offscreen document (task 23.2; 12.8, 12.9). The service worker
// sends record-start only after the User presses the microphone button in the Speech_Bubble. The
// microphone grant belongs to the extension's origin, so the permission given on the settings
// page applies here, and this page never shows a prompt of its own. Recording stops on
// record-stop, after maxMs, or after silenceMs of quiet, and every track stops at that moment.
// The audio goes back in the reply once, as base64, and nothing here keeps it.
import { VOICE_LEVEL_EVERY_MS, VOICE_MAX_MS, VOICE_SILENCE_LEVEL } from '../shared/constants.ts';
import type { RecordReply, RecordStartMessage } from '../shared/messages.ts';

/** The part of a MediaStream that the recorder uses. */
export interface StreamLike {
  getTracks(): { stop(): void }[];
}
/** The part of a MediaRecorder that the recorder uses. */
export interface RecorderLike {
  readonly mimeType: string;
  ondataavailable: ((event: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
/** A loudness meter for the stream: the level now, from 0 to 1. */
export interface MeterLike {
  level(): number;
  close(): void;
}
export interface RecorderDeps {
  getUserMedia(constraints: MediaStreamConstraints): Promise<StreamLike>;
  createRecorder(stream: StreamLike): RecorderLike;
  meter(stream: StreamLike): MeterLike;
}

/** One voice, cleaned up by the browser. The settings page asks with `{ audio: true }`, which covers this. */
export const AUDIO_CONSTRAINTS: MediaStreamConstraints = {
  audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};
/** The recording formats to try, in order. Gemini reads Ogg and WebM audio with Opus. */
export const MIME_CHOICES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'] as const;
/** How long to wait for the recorder's stop event after a stop, before giving up. */
const STOP_GRACE_MS = 1_000;

const FAILED: RecordReply = { ok: false, error: 'failed' };

/** The MIME type without its parameters, such as "audio/webm", for Gemini's inlineData. */
export function baseMimeType(type: string): string {
  return type.split(';')[0]?.trim() || 'audio/webm';
}

/** A Blob's bytes as base64. */
export async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function stopTracks(stream: StreamLike): void {
  for (const track of stream.getTracks()) track.stop();
}

/** The browser's own microphone, recorder, and meter. */
function browserDeps(): RecorderDeps {
  return {
    getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
    createRecorder: (stream) => {
      const mimeType = MIME_CHOICES.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream as MediaStream, { ...(mimeType === undefined ? {} : { mimeType }), audioBitsPerSecond: 32_000 });
      const like: RecorderLike = {
        get mimeType() {
          return recorder.mimeType;
        },
        ondataavailable: null,
        onstop: null,
        onerror: null,
        start: () => recorder.start(),
        stop: () => recorder.stop(),
      };
      recorder.ondataavailable = (event) => like.ondataavailable?.(event);
      recorder.onstop = () => like.onstop?.();
      recorder.onerror = () => like.onerror?.();
      return like;
    },
    meter: (stream) => {
      const context = new AudioContext();
      const source = context.createMediaStreamSource(stream as MediaStream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2_048;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      void context.resume().catch(() => undefined);
      return {
        level() {
          // A context that isn't running hears nothing, so it never counts as silence: only the
          // time limit and the User's press stop the recording then.
          if (context.state !== 'running') return 1;
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          return Math.sqrt(sum / samples.length);
        },
        close() {
          source.disconnect();
          void context.close().catch(() => undefined);
        },
      };
    },
  };
}

let active: { stop(): void } | null = null;

/** Stops the recording now, for record-stop. Does nothing when none runs. */
export function stopRecording(): void {
  active?.stop();
}

/** Whether a recording runs now. For tests. */
export function isRecording(): boolean {
  return active !== null;
}

/**
 * Records one voice question for record-start. A missing microphone grant comes back as
 * 'no-permission', and a second record-start while one runs as 'busy'.
 */
export async function record(message: RecordStartMessage, deps: RecorderDeps = browserDeps()): Promise<RecordReply> {
  if (active !== null) return { ok: false, error: 'busy' };
  let stopEarly = false;
  let finish = (): void => {
    stopEarly = true;
  };
  active = { stop: () => finish() };
  try {
    let stream: StreamLike;
    try {
      stream = await deps.getUserMedia(AUDIO_CONSTRAINTS);
    } catch (error) {
      const name = typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined;   // a DOMException
      return { ok: false, error: name === 'NotAllowedError' || name === 'SecurityError' ? 'no-permission' : 'failed' };
    }
    if (stopEarly) {
      stopTracks(stream);
      return FAILED;
    }
    return await new Promise<RecordReply>((resolve) => {
      let recorder: RecorderLike;
      let meter: MeterLike;
      try {
        recorder = deps.createRecorder(stream);
        meter = deps.meter(stream);
      } catch {
        stopTracks(stream);
        resolve(FAILED);
        return;
      }
      const chunks: Blob[] = [];
      let ended = false;
      let quietMs = 0;
      let grace: ReturnType<typeof setTimeout> | undefined;
      const end = (): void => {
        if (ended) return;
        ended = true;
        clearTimeout(limit);
        clearInterval(poll);
        meter.close();
        try {
          recorder.stop();
        } catch {
          // already stopped
        }
        stopTracks(stream);                      // the microphone goes off the moment recording ends
        grace = setTimeout(() => resolve(FAILED), STOP_GRACE_MS);
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        end();
        clearTimeout(grace);
        const blob = new Blob(chunks, { type: recorder.mimeType });
        chunks.length = 0;
        base64Of(blob).then(
          (audio) => resolve(audio === '' ? FAILED : { ok: true, audio, mimeType: baseMimeType(recorder.mimeType) }),
          () => resolve(FAILED),
        );
      };
      recorder.onerror = () => {
        end();
        clearTimeout(grace);
        resolve(FAILED);
      };
      finish = end;
      const limit = setTimeout(end, Math.min(message.maxMs, VOICE_MAX_MS));   // never longer than VOICE_MAX_MS
      const poll = setInterval(() => {
        quietMs = meter.level() < VOICE_SILENCE_LEVEL ? quietMs + VOICE_LEVEL_EVERY_MS : 0;
        if (quietMs >= message.silenceMs) end();
      }, VOICE_LEVEL_EVERY_MS);
      recorder.start();
    });
  } finally {
    active = null;
  }
}
