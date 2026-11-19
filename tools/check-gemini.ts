// npm run check:gemini (tasks 22.3, 22.5, 22.7, 22.8, and 23.10; Requirements 7.5, 7.7, 7.14). For the
// main model and each backup model, in the order cloud.ts tries them (CLOUD_MODEL_ID, then
// CLOUD_BACKUP_MODEL_IDS), it sends Gemini's generateContent the very body that
// src/helper/cloud.ts sends (buildCloudRequest() in src/helper/cloud-request.ts: responseMimeType
// with responseJsonSchema, and the lowest thinking level), once with the built-in sample outline
// and once with a large outline near OUTLINE_MAX_CHARS. It prints the size of each request body
// in bytes, and for each call the time it took in ms, Google's HTTP status, its error.status and
// error.message, and the start of the reply text. A 503 means that model is busy now. Compare the
// times with CLOUD_TIMEOUT_MS and CLOUD_HEDGE_MS. First, for each outline, it makes one hedged call
// through makeCloudProvider() in src/helper/cloud-run.ts, as the extension does, and prints each
// model that it started, when, and how that request ended, then which model answered and the
// whole time. The key comes only from the GEMINI_API_KEY
// environment variable, goes only in the x-goog-api-key header, and is never printed. Nothing
// from a real Page is sent: both outlines are written by hand.
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { cloudProblemOf, googleSaid, tidySaid, SAID_MAX } from '../src/helper/cloud-problem.ts';
import { buildCloudRequest } from '../src/helper/cloud-request.ts';
import { makeCloudProvider } from '../src/helper/cloud-run.ts';
import { passes } from '../src/helper/run-chain.ts';
import { SAMPLE_OUTLINE } from '../src/helper/sample-outline.ts';
import { CLOUD_BACKUP_MODEL_IDS, CLOUD_MODEL_ID, OUTLINE_MAX_CHARS } from '../src/shared/constants.ts';
import type { PageOutline } from '../src/shared/types.ts';

const endpoint = (model: string): string => `${GEMINI_ORIGIN}/v1beta/models/${model}:generateContent`;
const TIMEOUT_MS = 60_000;
/** One made-up paragraph, repeated to fill the large outline. */
const FILLER = 'The library is open every day from nine to five. You can borrow up to ten books at a time, and you can renew them online.';

/** The sample outline with body text added until its JSON is as near OUTLINE_MAX_CHARS as one more paragraph allows. */
function largeOutline(base: PageOutline = SAMPLE_OUTLINE): PageOutline {
  const outline: PageOutline = { ...base, text: [...base.text] };
  for (let n = 1; ; n += 1) {
    const line = `${n}. ${FILLER}`;
    if (JSON.stringify({ ...outline, text: [...outline.text, line] }).length > OUTLINE_MAX_CHARS) return outline;
    outline.text.push(line);
  }
}

interface Reply {
  candidates?: { content?: { parts?: { text?: unknown; thought?: unknown }[] } }[];
}

/** The reply's non-thought text, or nothing when the body isn't a generateContent reply. */
function replyText(body: string): string {
  try {
    const parts = (JSON.parse(body) as Reply).candidates?.[0]?.content?.parts ?? [];
    return parts.filter((part) => part.thought !== true && typeof part.text === 'string').map((part) => part.text as string).join('');
  } catch {
    return '';
  }
}

async function tryOne(key: string, model: string, body: string): Promise<void> {
  const startedAt = performance.now();
  const took = (): string => `${Math.round(performance.now() - startedAt)} ms`;
  try {
    const response = await fetch(endpoint(model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    console.log(`    Time: ${took()}`);
    console.log(`    HTTP status: ${response.status}`);
    console.log(`    Google error: ${googleSaid(text, key) ?? '(none)'}`);
    const answer = tidySaid(replyText(text), key).slice(0, SAID_MAX);
    console.log(`    Reply text: ${answer === '' ? '(none)' : answer}`);
  } catch (error) {
    const reason = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? `took too long (over ${TIMEOUT_MS} ms)` : "couldn't reach Google";
    console.log(`    Time: ${took()}`);
    console.log(`    No reply: ${reason}`);
  }
}

/**
 * One hedged call, as the extension makes it (task 23.10). It watches fetch to print each model
 * that the call started, when it started, and how its request ended.
 */
async function tryHedged(key: string, outline: PageOutline): Promise<void> {
  const realFetch = globalThis.fetch;
  const startedAt = performance.now();
  const at = (): number => Math.round(performance.now() - startedAt);
  const lines: string[] = [];
  globalThis.fetch = async (input, init) => {
    const model = String(input).match(/models\/([^:]+):/)?.[1] ?? '(unknown)';
    const start = at();
    try {
      const response = await realFetch(input, init);
      lines.push(`    ${model}: started at ${start} ms, HTTP ${response.status} at ${at()} ms`);
      return response;
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      lines.push(`    ${model}: started at ${start} ms, ${name === 'AbortError' ? 'stopped' : name} at ${at()} ms`);
      throw error;
    }
  };
  const provider = makeCloudProvider({ readKey: () => Promise.resolve(key), url: endpoint });
  let answered = '(none)';
  let outcome: string;
  try {
    await provider.run('summary', outline, AbortSignal.timeout(TIMEOUT_MS), (model) => (answered = model), undefined, passes('summary', outline));
    outcome = `answered by ${answered}`;
  } catch (error) {
    outcome = `no answer (${JSON.stringify(cloudProblemOf(error) ?? 'unknown')})`;
  } finally {
    globalThis.fetch = realFetch;
  }
  const total = at();
  await new Promise((resolve) => setTimeout(resolve, 100));          // lets the stopped requests report
  for (const line of lines) console.log(line);
  console.log(`    Result: ${outcome}, in ${total} ms`);
}

async function main(): Promise<void> {
  const large = largeOutline();
  const bodies = [
    { name: 'sample outline', outline: SAMPLE_OUTLINE, body: JSON.stringify(buildCloudRequest('summary', SAMPLE_OUTLINE)) },
    { name: `large outline (near ${OUTLINE_MAX_CHARS} characters)`, outline: large, body: JSON.stringify(buildCloudRequest('summary', large)) },
  ];
  console.log('Gemini check, with the request body that src/helper/cloud.ts sends');
  for (const { name, body } of bodies) console.log(`  ${name}: ${Buffer.byteLength(body)} bytes`);
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  if (key === '') {
    console.log('');
    console.log('This check needs your Gemini key in the GEMINI_API_KEY environment variable. Run it like this:');
    console.log('');
    console.log('  GEMINI_API_KEY=<your key> npm run check:gemini');
    console.log('');
    console.log('The key is sent only to Google and is never printed.');
    process.exitCode = 1;
    return;
  }
  for (const { name, outline } of bodies) {
    console.log('');
    console.log(`One hedged call, as the extension makes it, with the ${name}`);
    await tryHedged(key, outline);
  }
  const models = [
    { model: CLOUD_MODEL_ID, role: 'main model' },
    ...CLOUD_BACKUP_MODEL_IDS.map((model, index) => ({ model, role: `backup ${index + 1}` })),
  ];
  for (const { model, role } of models) {
    console.log('');
    console.log(`${model} (${role}), at ${endpoint(model)}`);
    for (const { name, body } of bodies) {
      console.log(`  ${name}, ${Buffer.byteLength(body)} bytes`);
      await tryOne(key, model, body);
    }
  }
}

await main();
