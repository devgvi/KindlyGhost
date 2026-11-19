// The cloud provider (design.md Key Decision 3, "Helper"; 6.3, 6.4, 7.4, 7.5, 7.7, 7.14). It runs
// in the service worker only. It reads the API key from chrome.storage.local and sends it only
// to Google, in the x-goog-api-key header, never in the URL and never to a tab. Each request
// holds the fixed instructions and the Page_Outline as JSON, and nothing else from the Page.
//
// Request fields from Google's structured-output and thinking docs for generateContent
// (https://ai.google.dev/gemini-api/docs/structured-output, now served from
// aistudio.google.com/docs/structured-output?generate-content=true), checked again for task 22.3.
// Every Python, JavaScript, and Go example there sets responseMimeType "application/json" with
// responseJsonSchema, which the official SDKs send as generationConfig.responseMimeType and
// generationConfig.responseJsonSchema. Only the curl examples show the newer
// generationConfig.responseFormat.text form, so cloud-request.ts builds the form that every SDK
// sends, with the lowest thinking level the model takes (the note there names the source).
// Thought parts come back only with includeThoughts, which is never set, and answerText() skips
// them anyway. tools/check-gemini.ts (npm run check:gemini) sends the same body to each model
// against the real API and prints how long each call took.
// A real run (22.5) got HTTP 503 UNAVAILABLE, "high demand", and a later run (22.8) found
// Flash-Lite answered in about 1 s while the larger Flash models were busy, so Flash-Lite goes
// first. Since task 23.10, runCloud() starts the backup models beside it in hedged requests.
import { readLocal } from '../background/storage.ts';
import { CLOUD_MODEL_ID } from '../shared/constants.ts';
import { readSettings } from '../shared/settings.ts';
import { CLOUD_STUB_BUILD_MODE, CLOUD_STUB_ORIGIN, GEMINI_ORIGIN } from './cloud-endpoint.ts';
import { makeCloudProvider, makeCloudSpeech, makeCloudTranscriber } from './cloud-run.ts';
import type { ModelProvider } from './provider.ts';

export { buildCloudRequest, buildRewriteRequest, buildTranscribeRequest, CLOUD_THINKING_LEVEL, type CloudRequest } from './cloud-request.ts';
export { nextStep } from './cloud-run.ts';

/**
 * Google's address, or the local stub's in the cloud-stub test build. Vite writes "production"
 * for import.meta.env.MODE in the release build, so the bundler drops the stub address from it.
 */
const CLOUD_ORIGIN = import.meta.env.MODE === CLOUD_STUB_BUILD_MODE ? CLOUD_STUB_ORIGIN : GEMINI_ORIGIN;

/** The generateContent address for one model. It holds no key. */
export const cloudUrl = (model: string): string => `${CLOUD_ORIGIN}/v1beta/models/${model}:generateContent`;

/** The generateContent address for CLOUD_MODEL_ID. */
export const CLOUD_URL = cloudUrl(CLOUD_MODEL_ID);

async function readApiKey(): Promise<string> {
  const { settings } = await readLocal('settings');
  return readSettings(settings).cloudApiKey;
}

/**
 * The Cloud_Model as a provider. The chain uses it only with a saved key and Share_Consent (7.5).
 * The tries, retries, and backup models are in cloud-run.ts.
 */
export const cloudProvider: ModelProvider = makeCloudProvider({ readKey: readApiKey, url: cloudUrl });

/** Writes down a recorded voice question with Gemini (task 23.2), with the same key and address. */
export const cloudTranscribe = makeCloudTranscriber({ readKey: readApiKey, url: cloudUrl });

/** Reads a shown answer aloud with Gemini's speech model (task 23.3), with the same key and address. */
export const cloudSpeak = makeCloudSpeech({ readKey: readApiKey, url: cloudUrl });
