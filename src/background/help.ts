import { providerChain } from '../helper/chain.ts';
import { cloudProvider } from '../helper/cloud.ts';
import { localFallback } from '../helper/local-fallback.ts';
import { onDeviceProvider } from '../helper/on-device.ts';
import type { ModelProvider } from '../helper/provider.ts';
import { answerHelp } from '../helper/router.ts';
import { SAMPLE_OUTLINE } from '../helper/sample-outline.ts';
import type { HelpRequestMessage, HelpResult, TestHelperMessage, TestHelperReply } from '../shared/messages.ts';
import { readSettings } from '../shared/settings.ts';
import type { HelperName, ModelLocation, OnDeviceStatus } from '../shared/types.ts';
import { readLocal, readSession } from './storage.ts';

const STATUSES: readonly OnDeviceStatus[] = ['ready', 'needs a download', 'downloading', 'cannot run'];

interface HelpState {
  status: OnDeviceStatus;
  location: ModelLocation;
  hasKey: boolean;
}

/** The On_Device_Status, the Model_Location, and whether a key is saved. A missing or damaged status counts as "cannot run". */
async function helpState(): Promise<HelpState> {
  const [{ onDeviceStatus }, { settings }] = await Promise.all([readSession('onDeviceStatus'), readLocal('settings')]);
  const status = STATUSES.find((value) => value === onDeviceStatus) ?? 'cannot run';
  const { modelLocation, cloudApiKey } = readSettings(settings);
  return { status, location: modelLocation, hasKey: cloudApiKey !== '' };
}

/**
 * Answers a tab's help-request through the chosen AI (21.3). The Model_Location and the key are
 * read here, in the service worker, and the key never leaves it.
 */
export async function answerHelpRequest(message: HelpRequestMessage): Promise<HelpResult> {
  const receivedAt = Date.now();
  return answerHelp(message, { ...(await helpState()), receivedAt });
}

/** The real providers by name. Tests pass stand-ins. */
export type Providers = Readonly<Record<HelperName, ModelProvider>>;
const PROVIDERS: Providers = { cloud: cloudProvider, 'on-device': onDeviceProvider, 'local-fallback': localFallback };

/**
 * Runs the built-in sample outline for the Caregiver_Panel's "Try the helper" buttons (21.4):
 * through the chosen chain, or through one provider alone. The reply has the summary, the
 * provider that answered, and the time taken, or which helper didn't answer.
 */
export async function answerTestHelper(message: TestHelperMessage, providers: Providers = PROVIDERS): Promise<TestHelperReply> {
  const startedAt = Date.now();
  const state = await helpState();
  const ms = (): number => Date.now() - startedAt;
  // Notes which Gemini model answered, for the result line (22.5).
  let model: string | undefined;
  const noteModel = (id: string): void => {
    model = id;
  };
  const rewrite = providers.cloud.rewrite?.bind(providers.cloud);
  const cloud: ModelProvider = {
    name: 'cloud',
    run: (task, outline, signal) => providers.cloud.run(task, outline, signal, noteModel),
    // The one rewrite of a too-hard answer (22.6) also says which model answered.
    ...(rewrite === undefined ? {} : { rewrite: (task, answer, grade, signal) => rewrite(task, answer, grade, signal, noteModel) }),
  };
  let chain: ModelProvider[];
  switch (message.mode) {
    case 'chosen':
      chain = providerChain(state.location, state.status, true, state.hasKey).map((provider) => (provider.name === 'cloud' ? cloud : providers[provider.name]));
      break;
    case 'cloud':
      if (!state.hasKey) return { ok: false, error: 'cloud', ms: ms() };
      chain = [cloud];
      break;
    case 'on-device':
      if (state.status !== 'ready') return { ok: false, error: 'on-device-not-ready', ms: ms() };
      chain = [providers['on-device']];
      break;
    default:
      chain = [providers['local-fallback']];
  }
  const request: HelpRequestMessage = { type: 'help-request', requestId: 'test-helper', pageKey: 'sample', outline: SAMPLE_OUTLINE, task: 'summary', reason: 'summon' };
  const result = await answerHelp(request, { status: state.status, chain, receivedAt: startedAt });
  // Why Gemini didn't answer, for the result line (22.3). It holds no key and no page text.
  const why = result.cloudProblem === undefined ? {} : { cloudProblem: result.cloudProblem };
  if (result.ok && result.task === 'summary') {
    const which = result.answeredBy === 'cloud' && model !== undefined ? { model } : {};
    const note = result.answerNote === undefined ? {} : { answerNote: result.answerNote };
    return { ok: true, summary: result.summary.text, answeredBy: result.answeredBy, ms: ms(), ...why, ...which, ...note };
  }
  const error = message.mode === 'cloud' ? 'cloud' : message.mode === 'on-device' ? 'on-device' : 'none';
  return { ok: false, error, ms: ms(), ...why };
}
