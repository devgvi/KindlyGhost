// The Caregiver_Panel (design.md "Caregiver_Panel"; 13.1, 13.5, 13.6). One page with a native,
// labelled control per setting. Each accepted change is one chrome.storage.local.set, and the
// service worker passes it on to every tab (src/background/settings-push.ts). A rejected value
// leaves the saved one as it is and shows its message next to the control. Changing a setting
// never moves focus. The AI helper section, with Model_Location and the API key, is in ai.ts.
import { readLocal, writeLocal } from '../background/storage.ts';
import { readSettings, validateSetting, type PanelKey } from '../shared/settings.ts';
import type { Settings } from '../shared/types.ts';
import { UI_COLORS, uiFontPx } from '../ui/styles.ts';
import { aiSection } from './ai.ts';
import { voiceTestPart } from './voice-test.ts';
import { ADD_LABEL, FIELD_LABELS, LOCAL_VOICE_HINT, PANEL_TITLE, SAVED_MESSAGE, SECTION_TITLES, STOP_TRUSTING_LABEL, TEXT_SAMPLE, TRUSTED_SITES_HINT } from './text.ts';

type Kind = 'number' | 'checkbox' | 'text' | 'email' | 'tel';

const SECTIONS: { title: keyof typeof SECTION_TITLES; fields: [PanelKey, Kind][] }[] = [
  { title: 'help', fields: [['offerBudget', 'number'], ['quietMode', 'checkbox'], ['hesitationMs', 'number'], ['abandonMs', 'number']] },
  { title: 'voice', fields: [['voiceOutput', 'checkbox'], ['localVoiceFallback', 'checkbox']] },
  { title: 'text', fields: [['textSize', 'number']] },
  { title: 'contacts', fields: [['name', 'text'], ['email', 'email'], ['phone', 'tel']] },
];

const CSS = `
body { margin: 0; font-family: system-ui, sans-serif; font-size: 20px; line-height: 1.5;
  color: ${UI_COLORS.text}; background: ${UI_COLORS.background}; }
main { max-width: 40em; padding: 1em; }
section { margin-block: 1.5em; }
.field { margin-block: 1em; }
label { display: block; }
.checkbox label { display: flex; gap: 0.5em; align-items: center; }
input { font: inherit; color: inherit; background: ${UI_COLORS.background};
  border: 0.1em solid ${UI_COLORS.border}; border-radius: 0.2em; padding: 0.2em 0.4em;
  box-sizing: border-box; max-width: 100%; }
input[type="checkbox"], input[type="radio"] { width: 1.5em; height: 1.5em; margin: 0; }
.choice label { display: flex; gap: 0.5em; align-items: center; }
fieldset { border: 0.1em solid ${UI_COLORS.border}; border-radius: 0.2em; margin: 0; }
button { font: inherit; min-height: 1.5em; }
button.small { font-size: 0.85em; }
button[aria-disabled="true"] { cursor: not-allowed; }
a { color: ${UI_COLORS.focus}; }
dialog { max-width: 30em; color: inherit; background: ${UI_COLORS.background};
  border: 0.1em solid ${UI_COLORS.border}; border-radius: 0.2em; }
input[aria-invalid="true"] { border-width: 0.2em; }
.message { margin: 0.25em 0 0; font-weight: bold; }
:focus-visible { outline: 0.15em solid ${UI_COLORS.focus}; outline-offset: 0.15em; }
`;

/** The stored value of a setting, in what its control shows: seconds for the two times. */
function shownValue(settings: Settings, key: PanelKey): string | boolean {
  switch (key) {
    case 'name':
    case 'email':
    case 'phone':
      return settings.caregiver[key];
    case 'hesitationMs':
    case 'abandonMs':
      return String(settings[key] / 1_000);
    case 'voiceOutput':
    case 'localVoiceFallback':
    case 'quietMode':
      return settings[key];
    case 'trustedSite':
      return '';                                 // the list shows the saved websites, not this text box
    default:
      return String(settings[key]);
  }
}

function withValue(settings: Settings, key: PanelKey, value: unknown): Settings {
  if (key === 'name' || key === 'email' || key === 'phone') {
    return { ...settings, caregiver: { ...settings.caregiver, [key]: value } };
  }
  return { ...settings, [key]: value };
}

async function savedSettings(): Promise<Settings> {
  return readSettings((await readLocal('settings')).settings);
}

export type Persist = (change: (current: Settings) => Settings) => void;

/**
 * The Trusted websites section (17.4): a labelled text box with an Add button, and a list with a
 * Remove button per website. Each change is saved from the latest saved settings. Only the
 * Caregiver adds a website here, because no button on a warning card can trust a site (17.4).
 */
function trustedSection(doc: Document, settings: Settings, status: HTMLParagraphElement, persist: Persist): HTMLElement {
  const section = doc.createElement('section');
  const heading = doc.createElement('h2');
  heading.textContent = SECTION_TITLES.trusted;
  heading.id = 'section-trusted';
  section.setAttribute('aria-labelledby', heading.id);

  const hint = doc.createElement('p');
  hint.textContent = TRUSTED_SITES_HINT;

  const field = doc.createElement('div');
  field.className = 'field';
  const input = doc.createElement('input');
  input.id = 'setting-trustedSite';
  input.name = 'trustedSite';
  input.type = 'text';
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  const label = doc.createElement('label');
  label.htmlFor = input.id;
  label.textContent = FIELD_LABELS.trustedSite;
  const message = doc.createElement('p');
  message.id = `${input.id}-message`;
  message.className = 'message';
  const add = doc.createElement('button');
  add.type = 'button';
  add.textContent = ADD_LABEL;
  field.append(label, input, message, add);

  const list = doc.createElement('ul');
  let sites = [...settings.trustedSites];
  function render(): void {
    list.replaceChildren(
      ...sites.map((site) => {
        const item = doc.createElement('li');
        const name = doc.createElement('span');
        name.textContent = site;
        const remove = doc.createElement('button');
        remove.type = 'button';
        remove.textContent = STOP_TRUSTING_LABEL;
        remove.setAttribute('aria-label', `${STOP_TRUSTING_LABEL} ${site}`);
        remove.addEventListener('click', () => {
          sites = sites.filter((other) => other !== site);
          render();
          // The button is gone with its entry, so focus goes to the text box that adds websites.
          input.focus();
          status.textContent = '';
          persist((current) => ({ ...current, trustedSites: current.trustedSites.filter((other) => other !== site) }));
        });
        item.append(name, ' ', remove);
        return item;
      }),
    );
  }
  render();

  add.addEventListener('click', () => {
    const check = validateSetting('trustedSite', input.value, sites);
    status.textContent = '';
    if (!check.ok) {
      message.textContent = check.message;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', message.id);
      return;
    }
    const site = check.value;
    message.textContent = '';
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
    input.value = '';
    sites = [...sites, site];
    render();
    persist((current) =>
      current.trustedSites.includes(site) ? current : { ...current, trustedSites: [...current.trustedSites, site] },
    );
  });

  section.append(heading, hint, field, list);
  return section;
}

/** Builds the Caregiver_Panel inside the document's main element, filled with the saved settings. */
export async function startPanel(doc: Document): Promise<void> {
  const main = doc.querySelector('main') ?? doc.body.appendChild(doc.createElement('main'));
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.append(style);
  const heading = doc.createElement('h1');
  heading.textContent = PANEL_TITLE;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  main.replaceChildren(heading, status);

  const settings = await savedSettings();
  let saving = Promise.resolve();
  // One save at a time, each from the latest saved settings, so no change is lost.
  const persist: Persist = (change) => {
    saving = saving
      .then(async () => writeLocal({ settings: change(await savedSettings()) }))
      .then(
        () => {
          status.textContent = SAVED_MESSAGE;
        },
        () => undefined,
      );
  };
  let sample: HTMLParagraphElement | null = null;

  for (const { title, fields } of SECTIONS) {
    const section = doc.createElement('section');
    const sectionHeading = doc.createElement('h2');
    sectionHeading.textContent = SECTION_TITLES[title];
    sectionHeading.id = `section-${title}`;
    section.setAttribute('aria-labelledby', sectionHeading.id);
    section.append(sectionHeading);

    for (const [key, kind] of fields) {
      const field = doc.createElement('div');
      field.className = kind === 'checkbox' ? 'field checkbox' : 'field';
      const input = doc.createElement('input');
      input.id = `setting-${key}`;
      input.name = key;
      const label = doc.createElement('label');
      label.htmlFor = input.id;
      label.textContent = FIELD_LABELS[key];
      const message = doc.createElement('p');
      message.id = `${input.id}-message`;
      message.className = 'message';
      const value = shownValue(settings, key);
      let hintId = '';
      if (kind === 'checkbox') {
        input.type = 'checkbox';
        input.checked = value === true;
        label.prepend(input);
        field.append(label, message);
        if (key === 'localVoiceFallback') {
          // A short plain explanation under the checkbox, linked to it.
          const hint = doc.createElement('p');
          hint.id = `${input.id}-hint`;
          hint.textContent = LOCAL_VOICE_HINT;
          field.insertBefore(hint, message);
          hintId = hint.id;
          input.setAttribute('aria-describedby', hint.id);
        }
      } else {
        input.type = kind === 'number' ? 'text' : kind;
        if (kind === 'number') input.inputMode = 'numeric';
        input.autocomplete = 'off';
        input.value = String(value);
        field.append(label, input, message);
      }
      input.addEventListener('change', () => {
        const check = validateSetting(key, kind === 'checkbox' ? input.checked : input.value);
        status.textContent = '';
        if (!check.ok) {
          message.textContent = check.message;
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', hintId === '' ? message.id : `${message.id} ${hintId}`);
          return;
        }
        message.textContent = '';
        input.removeAttribute('aria-invalid');
        if (hintId === '') input.removeAttribute('aria-describedby');
        else input.setAttribute('aria-describedby', hintId);
        if (kind !== 'checkbox') input.value = shownValue(withValue(settings, key, check.value), key) as string;
        if (key === 'textSize' && sample !== null) sample.style.fontSize = `${uiFontPx(check.value as number)}px`;
        persist((current) => withValue(current, key, check.value));
      });
      section.append(field);
    }

    // "Try the voice" sits under "Read my words out loud" (task 24.4).
    if (title === 'voice') section.append(voiceTestPart(doc, settings));
    if (title === 'text') {
      sample = doc.createElement('p');
      sample.textContent = TEXT_SAMPLE;
      sample.style.fontSize = `${uiFontPx(settings.textSize)}px`;
      section.append(sample);
    }
    main.append(section);
    if (title === 'help') main.append(aiSection(doc, settings, status, persist));
  }
  main.append(trustedSection(doc, settings, status, persist));
}
