// The "Try the voice" button in the Voice section (task 24.4). It asks the service worker to run
// the Gemini voice with a fixed short sentence, through the same steps that the Speech_Bubble's
// voice uses, and shows what each step did in plain words in a status region. Under the button it
// shows why the natural voice failed last (`lastVoiceProblem` in chrome.storage.session), or
// "None". The button always shows, and it is disabled with a note until Gemini is chosen and a key is saved. The key is never shown.
import { readSettings } from '../shared/settings.ts';
import type { Settings } from '../shared/types.ts';
import type { TestVoiceMessage, VoiceProblem, VoiceStep, VoiceTrace } from '../shared/messages.ts';
import {
  CHROME_SAID,
  LAST_PROBLEM,
  LAST_PROBLEM_NONE,
  TRY_VOICE_HINT,
  TRY_VOICE_LABEL,
  TRY_VOICE_NEEDS_GEMINI,
  TRY_VOICE_RUNNING,
  VOICE_REASONS,
  VOICE_STEP_NAMES,
  VOICE_TEST_LINES,
  VOICE_WAIT_REASON,
} from './text.ts';

const STEPS: readonly VoiceStep[] = ['request', 'offscreen', 'playback', 'wait'];

/** The words for a reason: a plain sentence for the few that have no message from the browser, else the message itself. */
function reasonText(detail: string): string {
  if (detail === '') return VOICE_REASONS.none;
  return Object.hasOwn(VOICE_REASONS, detail) ? VOICE_REASONS[detail as keyof typeof VOICE_REASONS] : detail;
}

const fill = (template: string, values: Record<string, string | number>): string =>
  Object.entries(values).reduce((text, [name, value]) => text.replace(`<${name}>`, String(value)), template);

/** The saved `lastVoiceProblem`, checked field by field, or null when there is none or it is damaged. */
export function readVoiceProblem(raw: unknown): VoiceProblem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { step, detail, at, chrome } = raw as Record<string, unknown>;
  if (!STEPS.includes(step as VoiceStep) || typeof detail !== 'string' || typeof at !== 'number' || !Number.isFinite(at)) return null;
  return { step: step as VoiceStep, detail, ...(typeof chrome === 'string' && chrome !== '' ? { chrome } : {}), at };
}

/** The "Last problem" line. */
export function lastProblemText(problem: VoiceProblem | null): string {
  if (problem === null) return LAST_PROBLEM_NONE;
  const text = fill(LAST_PROBLEM, {
    step: VOICE_STEP_NAMES[problem.step],
    reason: problem.step === 'wait' ? VOICE_WAIT_REASON : reasonText(problem.detail),
    time: new Date(problem.at).toLocaleTimeString(),
  });
  return problem.chrome === undefined ? text : `${text} ${fill(CHROME_SAID, { message: problem.chrome })}`;
}

/** The lines of a test result, one for each thing that each step reported, and the one sentence at the end. */
export function voiceTraceLines(trace: VoiceTrace): string[] {
  const lines: string[] = [];
  const { request, offscreen, playback, failed } = trace;
  lines.push(
    request.ok
      ? fill(VOICE_TEST_LINES.requestOk, {
          status: `HTTP ${request.status ?? 200}`,
          ms: request.ms,
          model: request.model,
          voice: request.voice,
          size: Math.max(1, Math.round(request.bytes / 1_024)),
        })
      : fill(VOICE_TEST_LINES.requestFailed, { ms: request.ms, reason: reasonText(request.error ?? '') }),
  );
  if (offscreen !== undefined) {
    const reasons = offscreen.reasons.join(', ');
    lines.push(
      !offscreen.ok
        ? fill(VOICE_TEST_LINES.offscreenFailed, { reason: reasonText(offscreen.error ?? '') })
        : fill(offscreen.created ? VOICE_TEST_LINES.offscreenCreated : VOICE_TEST_LINES.offscreenThere, { reasons: reasons === '' ? VOICE_REASONS.none : reasons }),
    );
  }
  if (playback !== undefined) {
    const error = playback.errorName === undefined ? '' : playback.errorMessage === undefined ? reasonText(playback.errorName) : `${playback.errorName}: ${playback.errorMessage}`;
    lines.push(playback.started ? fill(VOICE_TEST_LINES.started, { ms: playback.startMs }) : VOICE_TEST_LINES.notStarted);
    if (playback.started) {
      lines.push(playback.ended ? fill(VOICE_TEST_LINES.ended, { ms: playback.playMs }) : VOICE_TEST_LINES.notEnded);
      lines.push(fill(playback.via === 'web-audio' ? VOICE_TEST_LINES.playerBackup : VOICE_TEST_LINES.playerElement, { state: playback.state || VOICE_REASONS.none }));
    }
    if (error !== '') lines.push(fill(playback.started && playback.via === 'web-audio' ? VOICE_TEST_LINES.playerFirstError : VOICE_TEST_LINES.playerError, { error }));
  }
  lines.push(failed === undefined ? VOICE_TEST_LINES.allWorks : fill(VOICE_TEST_LINES.failed, { step: VOICE_STEP_NAMES[failed.step], reason: reasonText(failed.detail) }));
  if (failed?.chrome !== undefined) lines.push(fill(CHROME_SAID, { message: failed.chrome }));
  return lines;
}

/** A result for a service worker that gave no usable answer. */
const NO_ANSWER: VoiceTrace = {
  request: { ok: false, ms: 0, model: '', voice: '', bytes: 0, error: 'NoReply' },
  failed: { step: 'request', detail: 'NoReply' },
};

/** Sends the test request. A lost or odd reply counts as no answer. */
async function askTestVoice(): Promise<VoiceTrace> {
  try {
    const reply = (await chrome.runtime.sendMessage({ type: 'test-voice' } satisfies TestVoiceMessage)) as VoiceTrace | undefined;
    return typeof reply === 'object' && reply !== null && typeof reply.request === 'object' && reply.request !== null ? reply : NO_ANSWER;
  } catch {
    return NO_ANSWER;
  }
}

/** The part of chrome.storage that the "Last problem" line reads. */
async function readProblem(): Promise<VoiceProblem | null> {
  try {
    const saved = await chrome.storage?.session?.get('lastVoiceProblem');
    return readVoiceProblem(saved?.lastVoiceProblem);
  } catch {
    return null;
  }
}

/**
 * Builds the button, the "Last problem" line, and the result region. The button always shows
 * (task 24.8). While Gemini is not chosen or no key is saved, it is aria-disabled with a plain
 * note, and a click does nothing. The result region (role="status") exists from the start. The
 * button is aria-disabled, not disabled, so a focused button keeps focus.
 */
export function voiceTestPart(doc: Document, settings: Settings): HTMLElement {
  const part = doc.createElement('div');
  part.id = 'try-voice';
  const controls = doc.createElement('div');
  controls.className = 'field';
  const hint = doc.createElement('p');
  hint.textContent = TRY_VOICE_HINT;
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = TRY_VOICE_LABEL;
  const note = doc.createElement('p');
  note.id = 'try-voice-note';
  note.textContent = TRY_VOICE_NEEDS_GEMINI;
  const last = doc.createElement('p');
  last.id = 'last-voice-problem';
  last.textContent = LAST_PROBLEM_NONE;
  controls.append(hint, button, note, last);
  const result = doc.createElement('div');
  result.setAttribute('role', 'status');
  result.id = 'try-voice-result';
  part.append(controls, result);

  const line = (text: string): HTMLParagraphElement => {
    const paragraph = doc.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  };
  const refreshLast = async (): Promise<void> => {
    last.textContent = lastProblemText(await readProblem());
  };
  let ready = false;
  let running = false;
  const paint = (): void => {
    note.hidden = ready;
    if (ready) button.removeAttribute('aria-describedby');
    else button.setAttribute('aria-describedby', note.id);
    if (ready && !running) button.removeAttribute('aria-disabled');
    else button.setAttribute('aria-disabled', 'true');
  };
  const sync = (current: Settings): void => {
    ready = current.modelLocation === 'cloud' && current.cloudApiKey !== '';
    paint();
  };
  sync(settings);
  void refreshLast();

  // The choice of Gemini and the key are saved from the AI helper section, so this follows the saved settings.
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes.settings !== undefined) sync(readSettings(changes.settings.newValue));
  });

  button.addEventListener('click', () => {
    if (running || !ready) return;
    running = true;
    paint();
    result.replaceChildren(line(TRY_VOICE_RUNNING));
    void askTestVoice().then(async (trace) => {
      result.replaceChildren(...voiceTraceLines(trace).map(line));
      await refreshLast();
      running = false;
      paint();
    });
  });
  return part;
}
