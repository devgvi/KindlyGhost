// The Caregiver_Panel's AI helper section (design.md "Caregiver_Panel"; 7.1, 7.4, 7.7 to 7.10,
// 7.13, 7.16). Two radio buttons save Model_Location. Choosing Gemini opens a modal dialog that
// says what goes to Google, and Confirm saves the choice only with a saved or entered key. The
// key box shows only whether a key is saved. The On_Device_Status line comes from
// `LanguageModel.availability()`, which this extension page may call itself, and the download
// button calls `LanguageModel.create()` from its click so Chrome sees the user activation.
// Tabs get Model_Location through toTabSettings(), never the key.
import { cloudProblemOf } from '../helper/cloud-problem.ts';
import { statusFromAvailability } from '../helper/on-device.ts';
import { optionsFor, type Availability, type OptionsChoice, type Reading } from '../helper/prompt-api.ts';
import { validateSetting } from '../shared/settings.ts';
import type { CloudProblem, TestHelperMessage, TestHelperReply } from '../shared/messages.ts';
import type { ModelLocation, OnDeviceStatus, Settings } from '../shared/types.ts';
import { answeredByText, cloudProblemText, isBusy, isKeyProblem } from '../ui/answered-by.ts';
import { onWindows, type PlatformInfo } from '../ui/caregiver-message.ts';
import { DETAILS_LABELS, FLAG_ADDRESSES, POLICY_ADDRESSES, diagnose, readFacts, type DiagnosisKind, type Facts } from './diagnosis.ts';
import type { Persist } from './panel.ts';
import {
  CHECK_AGAIN_LABEL,
  CLOUD_CANCEL_LABEL,
  CLOUD_CONFIRM_LABEL,
  CLOUD_CONSENT_TEXT,
  CLOUD_DIALOG_TITLE,
  COPIED_MESSAGE,
  COPY_FAILED,
  COPY_LABEL,
  COPY_NAMES,
  DETAILS_SUMMARY,
  DETAILS_VALUES,
  DIAGNOSIS_STEPS,
  DIAGNOSIS_TITLE,
  DOWNLOAD_FAILED,
  DOWNLOAD_LABEL,
  DOWNLOAD_PROGRESS,
  FIELD_LABELS,
  FLAG_EXPLAINER,
  FLAG_NAMES_NOTE,
  KEY_LINK_TEXT,
  KEY_STATUS,
  MODEL_LABELS,
  MISSING_AFTER,
  MODEL_LEGEND,
  NEED_KEY_MESSAGE,
  ON_DEVICE_STATUS_TEXT,
  PASTE_KEYS,
  REMOVE_KEY_LABEL,
  SAVE_KEY_LABEL,
  SECTION_TITLES,
  STATED_NEEDS,
  STATED_NEEDS_NOTE,
  TEST_CLOUD_HINT,
  TEST_DIRECT_ANSWER,
  TEST_DIRECT_FAILED,
  TEST_DIRECT_PROMPT,
  TEST_ERRORS,
  TEST_HELPER_HINT,
  TEST_HELPER_LABEL,
  TEST_ONLY_LABELS,
  TEST_MODEL,
  TEST_NOT_THERE,
  TEST_NOTE_HINTS,
  TEST_REJECTED_HINT,
  TEST_RUNNING,
  TEST_TIME,
  TALK_TO_ME_DENIED,
  TALK_TO_ME_HINT,
  TALK_TO_ME_LABEL,
  POLICY_NOTE,
  UNAVAILABLE_AFTER,
  UNAVAILABLE_STEPS,
  UNAVAILABLE_SUMMARY,
} from './text.ts';

export const KEY_PAGE_URL = 'https://aistudio.google.com/apikey';

/** What a Gemini model id looks like, such as gemini-3.8-flash. Anything else is not shown. */
const MODEL_ID = /^gemini-[\w.-]{1,60}$/;

/** The part of a download monitor that the panel uses. */
interface DownloadMonitor {
  addEventListener(type: 'downloadprogress', listener: (event: { loaded: number }) => void): void;
}

/** The part of the Prompt API's `LanguageModel` global that the panel uses. */
export interface PanelLanguageModel {
  availability(options?: unknown): Promise<Availability>;
  create(options: {
    monitor?(monitor: DownloadMonitor): void;
    signal?: AbortSignal;
    expectedInputs?: unknown;
    expectedOutputs?: unknown;
  }): Promise<{ destroy?(): void; prompt?(input: string, options?: { signal?: AbortSignal; expectedInputs?: unknown; expectedOutputs?: unknown }): Promise<string> }>;
}

/** How long the page's own test prompt may run. */
const DIRECT_TIMEOUT_MS = 30_000;

/** What the page's own test prompt found. */
type DirectResult = { ok: true; answer: string; ms: number } | { ok: false; error: string; ms: number };

const errorName = (error: unknown): string => {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === 'string' && name !== '' ? name : 'Error';
};

/** Copies text with the clipboard. A page with no clipboard, or a refusal, gives false. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const languageModel = (): PanelLanguageModel | undefined =>
  (globalThis as { LanguageModel?: PanelLanguageModel }).LanguageModel;

/** The On_Device_Status for what this page found. An old Chrome, no `LanguageModel`, or a failed check means it cannot run. */
function statusOf(facts: Facts): OnDeviceStatus {
  const kind = diagnose(facts);
  return statusFromAvailability(kind === 'available' || kind === 'downloadable' || kind === 'downloading' ? kind : undefined);
}

/**
 * Saves the status for the service worker, which has no other way to learn it (task 24.3). The
 * service worker also asks the offscreen document itself, so a failed save changes nothing.
 */
function saveStatus(status: OnDeviceStatus): void {
  try {
    void chrome.storage?.session?.set({ onDeviceStatus: status })?.catch(() => undefined);
  } catch {
    // nothing to do: the service worker asks again
  }
}

function button(doc: Document, text: string): HTMLButtonElement {
  const element = doc.createElement('button');
  element.type = 'button';
  element.textContent = text;
  return element;
}

/** The part of `navigator` that the microphone permission step uses. */
export interface MicrophoneAccess {
  mediaDevices: { getUserMedia(constraints: { audio: true }): Promise<{ getTracks(): { stop(): void }[] }> };
}

/**
 * Asks Chrome for the microphone from this extension page (task 23.2; 12.9), never from a
 * website. The grant belongs to the extension's origin, so the offscreen recorder can use it
 * later. Every track stops at once: nothing is recorded here.
 */
export async function askMicrophone(access: MicrophoneAccess | undefined = globalThis.navigator as MicrophoneAccess | undefined): Promise<boolean> {
  try {
    if (access?.mediaDevices?.getUserMedia === undefined) return false;
    const stream = await access.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
    return true;
  } catch {
    return false;
  }
}

/**
 * The "Talk to me" checkbox (task 23.2), enabled only while Gemini is chosen. Turning it on asks
 * for the microphone first, and a refusal keeps it off with a calm message next to it.
 */
function talkToMePart(doc: Document, settings: Settings, status: HTMLElement, persist: Persist): { part: HTMLElement; sync: (cloud: boolean) => void } {
  const part = doc.createElement('div');
  part.className = 'field checkbox';
  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.id = 'setting-talkToMe';
  input.name = 'talkToMe';
  input.checked = settings.talkToMe;
  input.disabled = settings.modelLocation !== 'cloud';
  const label = doc.createElement('label');
  label.htmlFor = input.id;
  label.append(input, TALK_TO_ME_LABEL);
  const hint = doc.createElement('p');
  hint.id = `${input.id}-hint`;
  hint.textContent = TALK_TO_ME_HINT;
  const message = doc.createElement('p');
  message.id = `${input.id}-message`;
  message.className = 'message';
  input.setAttribute('aria-describedby', hint.id);
  const clearMessage = (): void => {
    message.textContent = '';
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', hint.id);
  };
  input.addEventListener('change', () => {
    status.textContent = '';
    if (!input.checked) {
      clearMessage();
      persist((current) => ({ ...current, talkToMe: false }));
      return;
    }
    input.checked = false;                       // stays off until the microphone is allowed
    void askMicrophone().then((allowed) => {
      if (!allowed) {
        message.textContent = TALK_TO_ME_DENIED;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', `${hint.id} ${message.id}`);
        return;
      }
      clearMessage();
      input.checked = true;
      persist((current) => ({ ...current, talkToMe: true }));
    });
  });
  part.append(label, hint, message);
  return { part, sync: (cloud) => (input.disabled = !cloud) };
}

/** What the choice between Gemini and the AI on this computer shows, and the elements that other parts use. */
export interface ModelChoice {
  fieldset: HTMLElement;
  keyField: HTMLElement;
  dialog: HTMLDialogElement;
  radios: Record<ModelLocation, HTMLInputElement>;
}

/**
 * The two Model_Location radio buttons, the key box with its link, and the Gemini consent dialog
 * (7.1, 7.4, 7.7, 7.16). The AI helper section and the first-run welcome (task 27.3) both use it.
 * `prefix` goes in front of every id and the radio group name, so the page can hold two of them.
 * `labels` can give the radio buttons other words.
 */
export function modelChoicePart(
  doc: Document,
  settings: Settings,
  status: HTMLElement,
  persist: Persist,
  { prefix = '', labels = MODEL_LABELS, hints = {} }: { prefix?: string; labels?: Readonly<Record<ModelLocation, string>>; hints?: Partial<Readonly<Record<ModelLocation, string>>> } = {},
): ModelChoice {
  // Model_Location radio buttons.
  const fieldset = doc.createElement('fieldset');
  const legend = doc.createElement('legend');
  legend.textContent = MODEL_LEGEND;
  fieldset.append(legend);
  const radios = {} as Record<ModelLocation, HTMLInputElement>;
  for (const location of ['on-device', 'cloud'] as const) {
    const radio = doc.createElement('input');
    radio.type = 'radio';
    radio.name = `${prefix}modelLocation`;
    radio.value = location;
    radio.id = `${prefix}setting-modelLocation-${location}`;
    radio.checked = settings.modelLocation === location;
    const label = doc.createElement('label');
    label.htmlFor = radio.id;
    label.append(radio, labels[location]);
    const field = doc.createElement('div');
    field.className = 'field choice';
    field.append(label);
    const hintText = hints[location];
    if (hintText) {
      const hint = doc.createElement('p');
      hint.id = `${radio.id}-hint`;
      hint.className = 'hint';
      hint.textContent = hintText;
      radio.setAttribute('aria-describedby', hint.id);
      field.append(hint);
    }
    fieldset.append(field);
    radios[location] = radio;
  }

  // The key box. It never shows a saved key: it empties after saving.
  let keySaved = settings.cloudApiKey !== '';
  const keyField = doc.createElement('div');
  keyField.className = 'field';
  const keyInput = doc.createElement('input');
  keyInput.id = `${prefix}setting-cloudApiKey`;
  keyInput.name = 'cloudApiKey';
  keyInput.type = 'password';
  keyInput.autocomplete = 'off';
  keyInput.spellcheck = false;
  const keyLabel = doc.createElement('label');
  keyLabel.htmlFor = keyInput.id;
  keyLabel.textContent = FIELD_LABELS.cloudApiKey;
  const keyState = doc.createElement('p');
  keyState.id = `${keyInput.id}-state`;
  keyState.textContent = keySaved ? KEY_STATUS.saved : KEY_STATUS.none;
  const keyMessage = doc.createElement('p');
  keyMessage.id = `${keyInput.id}-message`;
  keyMessage.className = 'message';
  const save = button(doc, SAVE_KEY_LABEL);
  const remove = button(doc, REMOVE_KEY_LABEL);
  const link = doc.createElement('a');
  link.href = KEY_PAGE_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = KEY_LINK_TEXT;
  const linkLine = doc.createElement('p');
  linkLine.append(link);
  keyField.append(keyLabel, keyState, keyInput, keyMessage, save, ' ', remove, linkLine);

  const showKeyMessage = (text: string): void => {
    keyMessage.textContent = text;
    keyInput.setAttribute('aria-invalid', 'true');
    keyInput.setAttribute('aria-describedby', keyMessage.id);
  };
  const clearKeyMessage = (): void => {
    keyMessage.textContent = '';
    keyInput.removeAttribute('aria-invalid');
    keyInput.removeAttribute('aria-describedby');
  };
  const keptKey = (): void => {
    keyInput.value = '';
    keySaved = true;
    keyState.textContent = KEY_STATUS.saved;
    clearKeyMessage();
  };

  // Confirm with no key asks for one (7.16). The Gemini choice then waits for the key, so saving
  // the key as the message says finishes the choice that was already confirmed (7.4, task 22.4).
  let cloudWaitsForKey = false;

  save.addEventListener('click', () => {
    status.textContent = '';
    const check = validateSetting('cloudApiKey', keyInput.value);
    if (!check.ok) {
      showKeyMessage(check.message);
      return;
    }
    keptKey();
    if (cloudWaitsForKey) {
      cloudWaitsForKey = false;
      radios.cloud.checked = true;
      persist((current) => ({ ...current, cloudApiKey: check.value, modelLocation: 'cloud' }));
      return;
    }
    persist((current) => ({ ...current, cloudApiKey: check.value }));
  });

  remove.addEventListener('click', () => {
    status.textContent = '';
    cloudWaitsForKey = false;
    keyInput.value = '';
    keySaved = false;
    keyState.textContent = KEY_STATUS.none;
    clearKeyMessage();
    // Gemini cannot run without a key, so the AI on this computer takes over.
    radios['on-device'].checked = true;
    persist((current) => ({ ...current, cloudApiKey: '', modelLocation: 'on-device' }));
  });

  // The Gemini dialog (7.4, 7.16).
  const dialog = doc.createElement('dialog');
  dialog.setAttribute('aria-labelledby', `${prefix}cloud-dialog-title`);
  dialog.setAttribute('aria-describedby', `${prefix}cloud-dialog-text`);
  const dialogTitle = doc.createElement('h3');
  dialogTitle.id = `${prefix}cloud-dialog-title`;
  dialogTitle.textContent = CLOUD_DIALOG_TITLE;
  const dialogText = doc.createElement('p');
  dialogText.id = `${prefix}cloud-dialog-text`;
  dialogText.textContent = CLOUD_CONSENT_TEXT;
  const confirm = button(doc, CLOUD_CONFIRM_LABEL);
  const cancel = button(doc, CLOUD_CANCEL_LABEL);
  dialog.append(dialogTitle, dialogText, confirm, ' ', cancel);

  /** Where focus goes when the dialog closes: the checked radio button, or the key box. */
  let focusAfter: HTMLElement = radios['on-device'];

  // A click, not a change: while Gemini waits for a key this radio button is already checked.
  radios['on-device'].addEventListener('click', () => {
    cloudWaitsForKey = false;
  });

  radios['on-device'].addEventListener('change', () => {
    if (!radios['on-device'].checked) return;
    status.textContent = '';
    persist((current) => ({ ...current, modelLocation: 'on-device' }));
  });

  radios.cloud.addEventListener('change', () => {
    if (!radios.cloud.checked) return;
    status.textContent = '';
    // Until Confirm, the AI on this computer stays chosen.
    radios['on-device'].checked = true;
    focusAfter = radios['on-device'];
    dialog.showModal();
  });

  confirm.addEventListener('click', () => {
    const entered = keyInput.value.trim();
    if (entered !== '') {
      const check = validateSetting('cloudApiKey', entered);
      if (!check.ok) {
        showKeyMessage(check.message);
        cloudWaitsForKey = true;
        focusAfter = keyInput;
        dialog.close();
        return;
      }
      keptKey();
      radios.cloud.checked = true;
      focusAfter = radios.cloud;
      persist((current) => ({ ...current, cloudApiKey: check.value, modelLocation: 'cloud' }));
    } else if (keySaved) {
      radios.cloud.checked = true;
      focusAfter = radios.cloud;
      persist((current) => ({ ...current, modelLocation: 'cloud' }));
    } else {
      showKeyMessage(NEED_KEY_MESSAGE);
      cloudWaitsForKey = true;
      focusAfter = keyInput;
    }
    dialog.close();
  });

  cancel.addEventListener('click', () => {
    cloudWaitsForKey = false;
    dialog.close();
  });

  // Esc fires "cancel" before "close". It leaves Gemini unchosen, as the Cancel button does.
  dialog.addEventListener('cancel', () => {
    cloudWaitsForKey = false;
  });

  // Runs after Confirm, Cancel, and Esc alike. Esc fires "cancel" and then "close".
  dialog.addEventListener('close', () => {
    focusAfter.focus();
  });

  return { fieldset, keyField, dialog, radios };
}

/**
 * Builds the AI helper section from the saved settings. "Talk to me" is returned apart from the
 * section, so the page can show it with "Read my words out loud" (task 27.2). It still follows
 * the Gemini choice made in the section.
 */
export function aiSection(doc: Document, settings: Settings, status: HTMLElement, savePanel: Persist): { section: HTMLElement; talk: HTMLElement } {
  const talk = talkToMePart(doc, settings, status, savePanel);
  // Each save here also enables or disables "Talk to me", which needs Gemini (task 23.2).
  const persist: Persist = (change) => {
    savePanel(change);
    talk.sync(choice.radios.cloud.checked);
  };
  const section = doc.createElement('section');
  const heading = doc.createElement('h2');
  heading.textContent = SECTION_TITLES.ai;
  heading.id = 'section-ai';
  section.setAttribute('aria-labelledby', heading.id);

  const choice = modelChoicePart(doc, settings, status, persist);
  const { fieldset, keyField, dialog } = choice;

  // The On_Device_Status line and the download button (7.8 to 7.10, 7.13).
  const deviceStatus = doc.createElement('p');
  deviceStatus.setAttribute('role', 'status');
  deviceStatus.id = 'on-device-status';
  deviceStatus.tabIndex = -1;                    // takes focus when the focused download button hides
  const download = button(doc, DOWNLOAD_LABEL);
  download.hidden = true;

  const diagnosis = diagnosisPart(doc, () => void refresh());

  /** What the last check found. The download and the test prompt use its options (task 24.5). */
  let lastFacts: Facts | undefined;
  const optionsNow = (): OptionsChoice => lastFacts?.options ?? 'english';

  const showStatus = (current: OnDeviceStatus, failed = false): void => {
    download.hidden = current !== 'needs a download';
    deviceStatus.textContent = failed && current === 'needs a download' ? DOWNLOAD_FAILED : ON_DEVICE_STATUS_TEXT[current];
  };
  const refresh = async (afterDownload = false): Promise<Facts> => {
    const facts = await readFacts();
    lastFacts = facts;
    const current = statusOf(facts);
    showStatus(current, afterDownload);
    diagnosis.show(facts);
    saveStatus(current);
    return facts;
  };

  download.addEventListener('click', () => {
    const api = languageModel();
    if (api === undefined) {
      showStatus('cannot run');
      return;
    }
    // Focus would be lost with the hidden button, so it moves to the status line.
    const hadFocus = doc.activeElement === download;
    download.hidden = true;
    if (hadFocus) deviceStatus.focus();
    let shown = -1;
    const progress = (fraction: number): void => {
      // Whole tens, so a screen reader is not flooded with numbers.
      const percent = Math.min(100, Math.max(0, Math.floor((fraction * 100) / 10) * 10));
      if (percent === shown) return;
      shown = percent;
      deviceStatus.textContent = DOWNLOAD_PROGRESS.replace('<percent>', String(percent));
    };
    progress(0);
    // create() must be called here, inside the click, to count as user activation.
    api
      .create({
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', (event) => progress(event.loaded));
        },
        ...optionsFor(optionsNow()),
      })
      .then(
        async (session) => {
          session.destroy?.();
          await refresh(true);
        },
        async () => {
          await refresh();
          deviceStatus.textContent = DOWNLOAD_FAILED;
        },
      );
  });

  /**
   * A real prompt from this page, with the same options as the download (task 24.5). Undefined
   * when this page does not see the AI as ready, so the helper path runs instead.
   */
  const direct = async (): Promise<DirectResult | undefined> => {
    const api = languageModel();
    if (api === undefined || lastFacts?.availability !== 'available') return undefined;
    const startedAt = Date.now();
    const options = optionsFor(optionsNow());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DIRECT_TIMEOUT_MS);
    let session: Awaited<ReturnType<PanelLanguageModel['create']>> | undefined;
    try {
      session = await api.create({ signal: controller.signal, ...options });
      if (session?.prompt === undefined) throw new TypeError('No prompt');
      const answer = await session.prompt(TEST_DIRECT_PROMPT, { signal: controller.signal, ...options });
      return { ok: true, answer: String(answer).trim(), ms: Date.now() - startedAt };
    } catch (error) {
      return { ok: false, error: errorName(error), ms: Date.now() - startedAt };
    } finally {
      clearTimeout(timer);
      try {
        session?.destroy?.();
      } catch {
        // nothing to do
      }
    }
  };

  section.append(heading, fieldset, keyField, deviceStatus, download, diagnosis.part, dialog, testHelperPart(doc, { step: diagnosis.step, check: refresh, direct }));
  void refresh();
  return { section, talk: talk.part };
}

/** One line for one `availability()` result in the "Details" box. */
function readingText(reading: Reading): string {
  if (reading.value === 'error') return reading.error === undefined ? DETAILS_VALUES.none : DETAILS_VALUES.threw.replace('<error>', reading.error);
  return reading.value === 'missing' ? DETAILS_VALUES.none : reading.value;
}

/** The words in the "Details" box: the Chrome version, and both `availability()` results with any error. */
function detailLines(facts: Facts): string[] {
  const version = facts.chromeMajor === undefined ? DETAILS_VALUES.unknown : String(facts.chromeMajor);
  return [
    `${DETAILS_LABELS.chrome}: ${version}`,
    `${DETAILS_LABELS.api}: ${facts.hasLanguageModel ? DETAILS_VALUES.found : DETAILS_VALUES.absent}`,
    `${DETAILS_LABELS.withOptions}: ${readingText(facts.readings.withOptions)}`,
    `${DETAILS_LABELS.withoutOptions}: ${readingText(facts.readings.withoutOptions)}`,
    `${DETAILS_LABELS.used}: ${facts.options === 'english' ? DETAILS_VALUES.english : DETAILS_VALUES.plain}`,
    `${DETAILS_LABELS.browser}: ${facts.userAgent === '' ? DETAILS_VALUES.unknown : facts.userAgent}`,
  ];
}

/**
 * How to paste on this computer (task 24.7): "Command V" on a Mac, "Control V" on Windows, and
 * both when the computer is not known. It uses the platform check that the Caregiver_Message uses.
 */
export function pasteWording(nav: PlatformInfo = navigator): string {
  if (onWindows(nav)) return PASTE_KEYS.windows;
  const name = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac/i.test(name) ? PASTE_KEYS.mac : PASTE_KEYS.both;
}

/** The numbered steps for "unavailable", with the paste words for this computer. */
export function unavailableSteps(nav: PlatformInfo = navigator): string[] {
  const paste = pasteWording(nav);
  return UNAVAILABLE_STEPS.map((text) => text.replace('<paste>', paste));
}

/** The one next step for a case. Empty for a case with nothing to do. */
export function diagnosisStep(kind: DiagnosisKind, facts: Facts): string {
  return DIAGNOSIS_STEPS[kind].replace('<version>', String(facts.chromeMajor ?? ''));
}

/**
 * The diagnosis under the status line (task 24.3, 24.5): one next step in plain words, a "Check
 * again" button, and a "Details" box with the raw facts for a helper. When `LanguageModel` is
 * missing it shows the first flag address with a "Copy it" button. When Chrome says
 * "unavailable" it shows numbered steps with the two flag addresses inside steps 1 and 3, the
 * work or school policy note with its two names to copy, and "Chrome's stated needs" on a line of
 * its own, never as the cause. `step()` is the step now, or
 * "" when the AI is ready.
 */
function diagnosisPart(doc: Document, check: () => void): { part: HTMLElement; show(facts: Facts): void; step(): string } {
  const part = doc.createElement('div');
  part.id = 'on-device-diagnosis';
  const title = doc.createElement('h3');
  title.textContent = DIAGNOSIS_TITLE;
  const stepLine = doc.createElement('p');
  stepLine.id = 'on-device-diagnosis-step';
  const addresses = doc.createElement('div');
  const after = doc.createElement('p');
  after.textContent = MISSING_AFTER;

  // The numbered steps for "unavailable", in a "Show me how" box that opens for that case (task 24.7).
  const how = doc.createElement('details');
  how.id = 'on-device-unavailable-how';
  const howSummary = doc.createElement('summary');
  howSummary.textContent = UNAVAILABLE_SUMMARY;
  const explainer = doc.createElement('p');
  explainer.textContent = FLAG_EXPLAINER;
  const steps = doc.createElement('ol');
  steps.id = 'on-device-unavailable-steps';
  const namesNote = doc.createElement('p');
  namesNote.textContent = FLAG_NAMES_NOTE;
  how.append(howSummary, explainer, steps, namesNote);
  const items = unavailableSteps().map((text) => {
    const item = doc.createElement('li');
    item.append(text);
    return item;
  });
  const needs = doc.createElement('p');
  needs.id = 'on-device-stated-needs';
  needs.textContent = `${STATED_NEEDS} ${STATED_NEEDS_NOTE}`;
  const stopLine = doc.createElement('p');
  stopLine.textContent = UNAVAILABLE_AFTER;
  // The work or school note, with the two policy names to copy (task 27.9).
  const policy = doc.createElement('div');
  policy.id = 'on-device-policy';
  const policyNote = doc.createElement('p');
  policyNote.textContent = POLICY_NOTE;
  policy.append(policyNote);
  how.hidden = policy.hidden = needs.hidden = stopLine.hidden = true;

  // Chrome blocks links to its own pages from an extension, so each address is text with a "Copy it"
  // button. Each address has its own status, so "Copied it." shows next to the one that was copied.
  const copyRow = (address: string, index: number): HTMLElement => {
    const row = doc.createElement('p');
    const code = doc.createElement('code');
    code.textContent = address;
    const copy = button(doc, COPY_LABEL);
    copy.setAttribute('aria-label', COPY_NAMES[index] ?? COPY_LABEL);
    const copied = doc.createElement('span');
    copied.setAttribute('role', 'status');
    copied.id = `on-device-copy-status-${index + 1}`;
    copy.addEventListener('click', () => {
      copied.textContent = '';
      void copyText(address).then((ok) => {
        copied.textContent = ok ? COPIED_MESSAGE : COPY_FAILED;
      });
    });
    row.append(code, ' ', copy, ' ', copied);
    return row;
  };
  const rows = FLAG_ADDRESSES.map(copyRow);
  policy.append(...POLICY_ADDRESSES.map((address, index) => copyRow(address, FLAG_ADDRESSES.length + index)));

  const again = button(doc, CHECK_AGAIN_LABEL);
  again.addEventListener('click', check);
  const details = doc.createElement('details');
  details.id = 'on-device-details';
  const summary = doc.createElement('summary');
  summary.textContent = DETAILS_SUMMARY;
  const lines = doc.createElement('div');
  details.append(summary, lines);
  part.append(title, stepLine, addresses, after, how, policy, needs, stopLine, again, details);
  let current = '';
  let previous: DiagnosisKind | undefined;
  return {
    part,
    step: () => current,
    show(facts) {
      const kind = diagnose(facts);
      stepLine.textContent = diagnosisStep(kind, facts);
      const unavailable = kind === 'unavailable';
      addresses.hidden = after.hidden = kind !== 'missing';
      how.hidden = policy.hidden = needs.hidden = stopLine.hidden = !unavailable;
      // "Show me how" opens when the case becomes "unavailable". A later check leaves it as the User set it.
      if (unavailable && previous !== 'unavailable') how.open = true;
      previous = kind;
      // The first row moves between the list and the "missing" box, so its address shows once.
      // The second row belongs to "unavailable" only: it is a step there, and "missing" does not use it.
      steps.replaceChildren(...(unavailable ? items : []));
      if (unavailable) {
        items[0]?.append(rows[0] as HTMLElement);
        items[2]?.append(rows[1] as HTMLElement);
      } else {
        addresses.append(rows[0] as HTMLElement);
        rows[1]?.remove();
      }
      current = kind === 'available' ? '' : stepLine.textContent;
      lines.replaceChildren(
        ...detailLines(facts).map((text) => {
          const item = doc.createElement('p');
          item.textContent = text;
          return item;
        }),
      );
    },
  };
}

type TestMode = TestHelperMessage['mode'];

/** Sends one test-helper request. A lost reply counts as no answer. */
async function askTestHelper(mode: TestMode): Promise<TestHelperReply> {
  try {
    const reply = (await chrome.runtime.sendMessage({ type: 'test-helper', mode } satisfies TestHelperMessage)) as TestHelperReply | undefined;
    return reply ?? { ok: false, error: 'none', ms: 0 };
  } catch {
    return { ok: false, error: 'none', ms: 0 };
  }
}

/**
 * The hint after the reason Gemini didn't answer, in the "Try just Gemini online" result. Only
 * errors 400, 401, and 403 mention the key, in the reason itself (22.7). A timeout's reason
 * already says to try again, and with no key saved there is nothing to try again.
 */
export function cloudHint(problem: CloudProblem): string[] {
  if (problem.kind === 'rejected' || isBusy(problem)) return [TEST_REJECTED_HINT];
  if (isKeyProblem(problem) || problem.kind === 'timeout' || problem.kind === 'no-key') return [];
  return [TEST_CLOUD_HINT];
}

/**
 * The "Try the helper" buttons (21.4): one runs the built-in sample outline through the chosen
 * AI and its fallbacks, and three smaller ones each try one helper alone. The result goes in a
 * status region that exists from the start. While a test runs the buttons are aria-disabled, not
 * disabled, so a focused button keeps focus.
 */
function testHelperPart(doc: Document, device: { step(): string; check(): Promise<unknown>; direct(): Promise<DirectResult | undefined> }): HTMLElement {
  const part = doc.createElement('div');
  part.className = 'field';
  const hint = doc.createElement('p');
  hint.textContent = TEST_HELPER_HINT;
  const main = button(doc, TEST_HELPER_LABEL);
  const only = (['cloud', 'on-device', 'rules'] as const).map((mode) => {
    const small = button(doc, TEST_ONLY_LABELS[mode]);
    small.className = 'small';
    return [mode, small] as const;
  });
  const buttons: (readonly [TestMode, HTMLButtonElement])[] = [['chosen', main], ...only];
  const result = doc.createElement('div');
  result.setAttribute('role', 'status');
  result.id = 'test-helper-result';
  let running = false;

  const line = (text: string): HTMLParagraphElement => {
    const paragraph = doc.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  };
  const setRunning = (value: boolean): void => {
    running = value;
    for (const [, each] of buttons) {
      if (value) each.setAttribute('aria-disabled', 'true');
      else each.removeAttribute('aria-disabled');
    }
  };

  for (const [mode, each] of buttons) {
    each.addEventListener('click', () => {
      if (running) return;
      setRunning(true);
      result.replaceChildren(line(TEST_RUNNING));
      // The AI-on-this-computer button first looks again, so its failure message is up to date.
      // The other buttons send at once.
      const run = mode === 'on-device' ? tryOnDevice() : askTestHelper(mode).then((reply) => showReply(reply, mode));
      void run.catch(() => undefined).then(() => setRunning(false));
    });
  }

  const secondsText = (ms: number): string => TEST_TIME.replace('<seconds>', (ms / 1_000).toFixed(1));

  /**
   * "Try just the AI on this computer" (task 24.5). When this page sees the AI as ready, it runs
   * a real prompt here and shows the answer and the time, or the name of the error. If that
   * works, the helper path (service worker, then offscreen document) runs too, and a failure
   * there says this page could use the AI and the other page could not.
   */
  async function tryOnDevice(): Promise<void> {
    await device.check().catch(() => undefined);
    const tried = await device.direct();
    if (tried === undefined) {
      showReply(await askTestHelper('on-device'), 'on-device');
      return;
    }
    if (!tried.ok) {
      result.replaceChildren(line(TEST_DIRECT_FAILED.replace('<error>', tried.error)), line(secondsText(tried.ms)));
      return;
    }
    const shown = [line(TEST_DIRECT_ANSWER.replace('<answer>', tried.answer)), line(secondsText(tried.ms))];
    result.replaceChildren(...shown);
    const reply = await askTestHelper('on-device');
    if (!reply.ok) result.replaceChildren(...shown, line(TEST_ERRORS[reply.error === 'cloud' ? 'none' : reply.error]), line(TEST_NOT_THERE));
  }

  function showReply(reply: TestHelperReply, mode: TestMode): void {
    const time = line(secondsText(reply.ms));
    // Why Gemini didn't answer, when it was tried (22.3).
    const problem = cloudProblemOf(reply.cloudProblem);
    const failed =
      reply.ok
        ? []
        : reply.error === 'cloud' && problem !== undefined
          ? [line(cloudProblemText(problem)), ...cloudHint(problem).map(line)]
          : [line(TEST_ERRORS[reply.error]), ...(mode === 'on-device' && reply.error === 'on-device-not-ready' ? [line(device.step() || TEST_NOT_THERE)] : [])];
    // Which Gemini model answered, when its id looks like a model id (22.5).
    const model = reply.ok && reply.answeredBy === 'cloud' && MODEL_ID.test(reply.model ?? '') ? [line(TEST_MODEL.replace('<model>', reply.model ?? ''))] : [];
    // How an AI answer that was too hard at first was used (22.6).
    const note = reply.ok && reply.answeredBy !== 'local-fallback' && (reply.answerNote === 'simpler' || reply.answerNote === 'kept') ? reply.answerNote : undefined;
    const noteHint = note === undefined ? [] : [line(TEST_NOTE_HINTS[note])];
    result.replaceChildren(...(reply.ok ? [line(reply.summary), line(answeredByText(reply.answeredBy, problem, note)), ...noteHint, ...model, time] : failed));
  }

  const smallRow = doc.createElement('p');
  for (const [, small] of only) smallRow.append(small, ' ');
  part.append(hint, main, smallRow, result);
  return part;
}
