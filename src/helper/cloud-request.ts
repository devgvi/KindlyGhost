// The body of each Gemini generateContent request (design.md "Helper"; 6.3, 6.4, 7.5). The
// cloud provider in cloud.ts sends it. It reads no chrome API and no import.meta.env, so
// tools/check-gemini.ts can send the very same body (task 22.7).
//
// Google's thinking docs (https://aistudio.google.com/docs/thinking, "Controlling thinking",
// checked again on 2026-11-18 for task 22.8) list minimal, low, medium, and high for
// gemini-3.5-flash-lite (default "minimal") and gemini-3.6-flash, but only low, medium, and high
// for gemini-3.8-flash, where "minimal" is not supported. So "low" is the lowest level every
// model in the order takes, and the same body works for every try. Flash-Lite answered this
// body with HTTP 200 in about 1 s in the real run of task 22.8.
import { SPEECH_MAX_CHARS, SPEECH_VOICE_NAME } from '../shared/constants.ts';
import type { HelpTask, PageOutline } from '../shared/types.ts';
import { helperPrompt, rewritePrompt } from './prompt.ts';
import { ANSWER_SCHEMAS, type AnyAnswer, type JsonSchema, type QuestionInput } from './provider.ts';
import { HELPER_INSTRUCTIONS, SPEECH_STYLE, TRANSCRIBE_INSTRUCTIONS } from './text.ts';

/** The thinking level sent with each request: the lowest that every model in the order supports (see the note at the top). */
export const CLOUD_THINKING_LEVEL = 'low';

/** The body of one generateContent request. */
export interface CloudRequest {
  systemInstruction: { parts: [{ text: string }] };
  contents: [{ role: 'user'; parts: [{ text: string }] }];
  generationConfig: {
    responseMimeType: 'application/json';
    responseJsonSchema: JsonSchema;
    thinkingConfig: { thinkingLevel: typeof CLOUD_THINKING_LEVEL };
  };
}

/**
 * The request body for one task: the fixed instructions, the outline prompt, and the answer
 * schema. A question request also holds the cleaned question and earlier turns (task 23.1).
 */
export function buildCloudRequest(task: HelpTask, outline: PageOutline, question?: QuestionInput): CloudRequest {
  return requestWith(task, helperPrompt(task, outline, question));
}

/**
 * The request body that asks Gemini to rewrite its own answer in simpler words (task 22.6): the
 * same fixed instructions and schema, with rewritePrompt() in place of the outline prompt.
 */
export function buildRewriteRequest(task: HelpTask, answer: AnyAnswer, grade: number): CloudRequest {
  return requestWith(task, rewritePrompt(answer, grade));
}

function requestWith(task: HelpTask, text: string): CloudRequest {
  return {
    systemInstruction: { parts: [{ text: HELPER_INSTRUCTIONS }] },
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: ANSWER_SCHEMAS[task],
      thinkingConfig: { thinkingLevel: CLOUD_THINKING_LEVEL },
    },
  };
}

/** The answer schema of a transcription request: one `text` field (task 23.2). */
export const TRANSCRIBE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
  additionalProperties: false,
};

/** The body of one transcription request: fixed instructions and the audio, as inlineData. */
export interface TranscribeRequest {
  systemInstruction: { parts: [{ text: string }] };
  contents: [{ role: 'user'; parts: [{ inlineData: { mimeType: string; data: string } }] }];
  generationConfig: CloudRequest['generationConfig'];
}

/**
 * The request body that asks Gemini to write down a voice question (task 23.2; 12.10): the
 * fixed TRANSCRIBE_INSTRUCTIONS and the recorded audio as base64 inlineData with its MIME type.
 * It holds no Page_Outline, no page text, and no earlier questions.
 */
export function buildTranscribeRequest(audio: string, mimeType: string): TranscribeRequest {
  return {
    systemInstruction: { parts: [{ text: TRANSCRIBE_INSTRUCTIONS }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: audio } }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: TRANSCRIBE_SCHEMA,
      thinkingConfig: { thinkingLevel: CLOUD_THINKING_LEVEL },
    },
  };
}

/**
 * The text that goes to the speech model: the shown answer, trimmed, with runs of white space
 * made single, and cut to SPEECH_MAX_CHARS at the last space before the limit (task 23.3).
 */
export function speechText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= SPEECH_MAX_CHARS) return clean;
  const cut = clean.slice(0, SPEECH_MAX_CHARS);
  const space = cut.lastIndexOf(' ');
  return space > 0 ? cut.slice(0, space) : cut;
}

/** The body of one speech request (task 23.3). */
export interface SpeechRequest {
  contents: [{ role: 'user'; parts: [{ text: string; speech_metadata: { style: string } }] }];
  generationConfig: {
    responseModalities: ['AUDIO'];
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
  };
}

/**
 * The request body that asks Gemini's speech model to read the shown answer aloud (task 23.3;
 * 12.1). Fields from Google's TTS guide and the Flash-Lite TTS model page (sources in
 * constants.ts, SPEECH_MODEL_ID): generateContent with responseModalities ['AUDIO'] and the
 * prebuilt voice in speechConfig. The model reads `text` word for word, so the fixed
 * SPEECH_STYLE goes in the part's `speech_metadata` as the model page says for generateContent.
 * The body holds the answer text from speechText() and fixed words only, never page text.
 */
export function buildSpeechRequest(text: string): SpeechRequest {
  return {
    contents: [{ role: 'user', parts: [{ text: speechText(text), speech_metadata: { style: SPEECH_STYLE } }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: SPEECH_VOICE_NAME } } },
    },
  };
}
