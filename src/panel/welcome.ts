// The first-run welcome (task 27.3), at the top of the settings page. It shows one step at a time:
// the Ghost says hello, Text size, "Read my words out loud", who to ask for help, and which helper
// to use. Each choice saves at once through validateSetting(), and a rejected value shows its
// message next to the control, as on the rest of this page. Step 5 reuses the Gemini choice, key
// box, and consent dialog from ai.ts. "Skip the welcome" is always shown. Skip and Done both set
// `welcomeDone`, so the welcome does not open again by itself. The Ghost only explains here, and
// the User makes every choice.
import { validateSetting } from '../shared/settings.ts';
import type { Settings } from '../shared/types.ts';
import { createSpeaker, localVoices, type Speaker } from '../ui/speaker.ts';
import { uiFontPx } from '../ui/styles.ts';
import { modelChoicePart } from './ai.ts';
import type { Persist } from './panel.ts';
import {
  FIELD_LABELS,
  TEXT_SAMPLE,
  WELCOME_BACK_LABEL,
  WELCOME_CONTACTS_HINT,
  WELCOME_DONE_LABEL,
  WELCOME_FINAL_TEXT,
  WELCOME_FINAL_TITLE,
  WELCOME_HEAR_LABEL,
  WELCOME_HELLO,
  WELCOME_HELPER_HINT,
  WELCOME_HELPER_LABELS,
  WELCOME_NEXT_LABEL,
  WELCOME_NO_VOICE,
  WELCOME_ON_DEVICE_HINT,
  WELCOME_SAMPLE_SPEECH,
  WELCOME_SKIP_LABEL,
  WELCOME_SPEAKING,
  WELCOME_STEP_COUNT,
  WELCOME_STEP_TITLES,
  WELCOME_TEXT_HINT,
  WELCOME_TITLE,
  WELCOME_VOICE_HINT,
} from './text.ts';

/** The five steps, then the last panel. */
const STEPS = 5;
const FINAL = STEPS + 1;

export interface WelcomeHost {
  /** The saved settings when the welcome opens. */
  settings: Settings;
  /** The page's status line, which says "Saved." */
  status: HTMLElement;
  persist: Persist;
  /** Resolves when every save so far is written. */
  whenSaved(): Promise<void>;
  /** Runs after Skip or Done has saved, with the panel already removed. */
  onClose(): void;
}

export interface Welcome {
  element: HTMLElement;
  /** Moves focus to the heading of the step now shown. */
  focusStep(): void;
}

function button(doc: Document, text: string): HTMLButtonElement {
  const element = doc.createElement('button');
  element.type = 'button';
  element.textContent = text;
  return element;
}

function paragraph(doc: Document, text: string): HTMLParagraphElement {
  const element = doc.createElement('p');
  element.textContent = text;
  return element;
}

/** Builds the welcome panel. It is not in the page until the caller puts it there. */
export function welcomePanel(doc: Document, host: WelcomeHost): Welcome {
  // What the welcome has saved so far, so that Back and Next show each choice again.
  let latest = host.settings;
  const save: Persist = (change) => {
    latest = change(latest);
    host.persist(change);
  };
  let speaker: Speaker | null = null;
  let step = 1;

  const panel = doc.createElement('section');
  panel.id = 'welcome';
  panel.className = 'welcome';
  const title = doc.createElement('h2');
  title.id = 'welcome-title';
  title.textContent = WELCOME_TITLE;
  panel.setAttribute('aria-labelledby', title.id);
  // Exists from the start, so a screen reader reads each new step (4.1.3).
  const announce = doc.createElement('p');
  announce.setAttribute('role', 'status');
  announce.className = 'visually-hidden';
  const body = doc.createElement('div');
  const nav = doc.createElement('div');
  nav.className = 'welcome-nav';
  const back = button(doc, WELCOME_BACK_LABEL);
  const next = button(doc, WELCOME_NEXT_LABEL);
  const done = button(doc, WELCOME_DONE_LABEL);
  const skip = button(doc, WELCOME_SKIP_LABEL);
  nav.append(back, ' ', next, ' ', done, ' ', skip);
  panel.append(title, announce, body, nav);

  /** One labelled box for one setting, with its message beside it and its saving. */
  function boxFor(key: 'textSize' | 'name' | 'email' | 'phone', onSaved?: (value: number | string) => void): HTMLElement {
    const field = doc.createElement('div');
    field.className = 'field';
    const input = doc.createElement('input');
    input.id = `welcome-setting-${key}`;
    input.name = key;
    input.type = key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text';
    if (key === 'textSize') input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.value = key === 'textSize' ? String(latest.textSize) : latest.caregiver[key];
    const label = doc.createElement('label');
    label.htmlFor = input.id;
    label.textContent = FIELD_LABELS[key];
    const message = doc.createElement('p');
    message.id = `${input.id}-message`;
    message.className = 'message';
    field.append(label, input, message);
    input.addEventListener('change', () => {
      const check = validateSetting(key, input.value);
      host.status.textContent = '';
      if (!check.ok) {
        message.textContent = check.message;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', message.id);
        return;
      }
      message.textContent = '';
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      input.value = String(check.value);
      if (key === 'textSize') {
        const size = check.value as number;
        save((current) => ({ ...current, textSize: size }));
      } else {
        const text = check.value as string;
        save((current) => ({ ...current, caregiver: { ...current.caregiver, [key]: text } }));
      }
      onSaved?.(check.value);
    });
    return field;
  }

  function textStep(): HTMLElement[] {
    const sample = paragraph(doc, TEXT_SAMPLE);
    sample.style.fontSize = `${uiFontPx(latest.textSize)}px`;
    const box = boxFor('textSize', (value) => {
      sample.style.fontSize = `${uiFontPx(value as number)}px`;
    });
    return [paragraph(doc, WELCOME_TEXT_HINT), box, sample];
  }

  function voiceStep(): HTMLElement[] {
    const field = doc.createElement('div');
    field.className = 'field checkbox';
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.id = 'welcome-setting-voiceOutput';
    input.name = 'voiceOutput';
    input.checked = latest.voiceOutput;
    const label = doc.createElement('label');
    label.htmlFor = input.id;
    label.append(input, FIELD_LABELS.voiceOutput);
    const message = doc.createElement('p');
    message.id = `${input.id}-message`;
    message.className = 'message';
    field.append(label, message);
    input.addEventListener('change', () => {
      const check = validateSetting('voiceOutput', input.checked);
      host.status.textContent = '';
      if (!check.ok) {
        message.textContent = check.message;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', message.id);
        return;
      }
      message.textContent = '';
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
      save((current) => ({ ...current, voiceOutput: check.value }));
    });

    // The sample uses the voice on this computer only, and says so plainly when there is none.
    const hear = button(doc, WELCOME_HEAR_LABEL);
    const result = doc.createElement('p');
    result.setAttribute('role', 'status');
    hear.addEventListener('click', () => {
      const synth = globalThis.speechSynthesis as SpeechSynthesis | undefined;
      const hasVoice = synth !== undefined && localVoices(synth.getVoices()).length > 0;
      speaker ??= hasVoice ? createSpeaker() : null;
      if (!hasVoice || speaker === null) {
        result.textContent = WELCOME_NO_VOICE;
        return;
      }
      result.textContent = WELCOME_SPEAKING;
      speaker.speak(WELCOME_SAMPLE_SPEECH);
    });
    return [paragraph(doc, WELCOME_VOICE_HINT), field, hear, result];
  }

  function contactsStep(): HTMLElement[] {
    return [paragraph(doc, WELCOME_CONTACTS_HINT), boxFor('name'), boxFor('email'), boxFor('phone')];
  }

  function helperStep(): HTMLElement[] {
    const choice = modelChoicePart(doc, latest, host.status, save, { prefix: 'welcome-', labels: WELCOME_HELPER_LABELS, hints: { 'on-device': WELCOME_ON_DEVICE_HINT } });
    return [choice.fieldset, choice.keyField, choice.dialog, paragraph(doc, WELCOME_HELPER_HINT)];
  }

  const builders: (() => HTMLElement[])[] = [
    () => [paragraph(doc, WELCOME_HELLO)],
    textStep,
    voiceStep,
    contactsStep,
    helperStep,
  ];

  /** Shows the current step and returns its heading. */
  function render(): HTMLElement {
    speaker?.stop();
    const heading = doc.createElement('h3');
    heading.tabIndex = -1;
    heading.textContent = step === FINAL ? WELCOME_FINAL_TITLE : (WELCOME_STEP_TITLES[step - 1] ?? '');
    const parts: HTMLElement[] = [heading];
    if (step === FINAL) {
      parts.push(paragraph(doc, WELCOME_FINAL_TEXT));
    } else {
      const count = WELCOME_STEP_COUNT.replace('<n>', String(step));
      parts.unshift(paragraph(doc, count));
      parts.push(...(builders[step - 1]?.() ?? []));
      announce.textContent = `${count}. ${heading.textContent}`;
    }
    if (step === FINAL) announce.textContent = `${heading.textContent}. ${WELCOME_FINAL_TEXT}`;
    body.replaceChildren(...parts);
    back.hidden = step === 1;
    next.hidden = step === FINAL;
    done.hidden = step !== FINAL;
    return heading;
  }

  const go = (to: number): void => {
    step = Math.min(FINAL, Math.max(1, to));
    render().focus();
  };
  back.addEventListener('click', () => go(step - 1));
  next.addEventListener('click', () => go(step + 1));

  /** Saves that the welcome is finished, then removes the panel. */
  const finish = (): void => {
    speaker?.dispose();
    speaker = null;
    save((current) => ({ ...current, welcomeDone: true }));
    void host.whenSaved().then(() => {
      panel.remove();
      host.onClose();
    });
  };
  skip.addEventListener('click', finish);
  done.addEventListener('click', finish);

  render();
  return {
    element: panel,
    focusStep() {
      body.querySelector('h3')?.focus();
    },
  };
}
