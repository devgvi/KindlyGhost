// Where the cloud provider sends its requests (design.md Key Decision 3). The release build
// posts to Google. Only the test build made with `vite build --mode cloud-stub` posts to a local
// stub server, so tests never call the real Gemini API. This file reads no import.meta.env, so
// manifest.config.ts and vite.config.ts can import it; cloud.ts picks the address for the build.

/** Google's Gemini API, the only website that the release build connects to. */
export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
/** The Vite mode of the test build that talks to the local stub. */
export const CLOUD_STUB_BUILD_MODE = 'cloud-stub';
/** The local stub server's address, used only in the cloud-stub test build. */
export const CLOUD_STUB_ORIGIN = 'http://127.0.0.1:8787';
