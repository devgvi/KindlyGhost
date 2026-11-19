// Runs On_Device_Model prompts in the offscreen document (design.md Key Decision 1, "Helper",
// "Providers"; 6.4, 7.8). A base `LanguageModel` session holds the fixed HELPER_INSTRUCTIONS.
// Each `model-run` clones it, prompts with the answer schema as `responseConstraint`, and
// destroys the clone, so no Page's outline stays in the model's context.
import { MODEL_MISSING, optionsFor, readOptions } from '../helper/prompt-api.ts';
import { HELPER_INSTRUCTIONS } from '../helper/text.ts';
import type { ModelRunMessage, ModelRunReply } from '../shared/messages.ts';

/** The part of a Prompt API session that the Helper uses. */
interface LanguageModelSession {
  clone(options?: { signal?: AbortSignal }): Promise<LanguageModelSession>;
  prompt(input: string, options?: { responseConstraint?: unknown; signal?: AbortSignal; expectedInputs?: unknown; expectedOutputs?: unknown }): Promise<string>;
  destroy(): void;
}

/** The part of the Prompt API's `LanguageModel` global that the Helper uses. */
export interface LanguageModelApi {
  create(options: { initialPrompts: { role: 'system'; content: string }[]; expectedInputs?: unknown; expectedOutputs?: unknown }): Promise<LanguageModelSession>;
}

const languageModel = (): LanguageModelApi | undefined =>
  (globalThis as { LanguageModel?: LanguageModelApi }).LanguageModel;

let base: Promise<LanguageModelSession> | null = null;
/** The options that the base session was made with. `prompt()` gets the same ones (task 24.5). */
let options: ReturnType<typeof optionsFor> = optionsFor('english');

/** The base session, made once. A failed create is forgotten, so the next request tries again. */
function baseSession(api: LanguageModelApi): Promise<LanguageModelSession> {
  base ??= (async () => {
    // Chrome may call the English options unavailable and the plain call available, so use the one that works.
    options = optionsFor(await readOptions());
    return api.create({ initialPrompts: [{ role: 'system', content: HELPER_INSTRUCTIONS }], ...options });
  })().catch((error: unknown) => {
    base = null;
    throw error;
  });
  return base;
}

/** Forgets the base session. For tests. */
export function resetBaseSession(): void {
  base = null;
  options = optionsFor('english');
}

/** Answers one `model-run`. The reply names only an error's type, never page text. */
export async function answerModelRun(message: ModelRunMessage): Promise<ModelRunReply> {
  const api = languageModel();
  if (api === undefined) return { ok: false, error: MODEL_MISSING };
  const signal = AbortSignal.timeout(message.timeoutMs);
  let session: LanguageModelSession | null = null;
  try {
    session = await (await baseSession(api)).clone({ signal });
    const text = await session.prompt(message.prompt, { responseConstraint: message.schema, signal, ...options });
    return { ok: true, json: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.name : 'Error' };
  } finally {
    session?.destroy();
  }
}
