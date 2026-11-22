// The Caregiver_Panel (design.md "Caregiver_Panel"; 13.1, 13.5, 13.6). One page with a native,
// labelled control per setting. Each accepted change is one chrome.storage.local.set, and the
// service worker passes it on to every tab (src/background/settings-push.ts). A rejected value
// leaves the saved one as it is and shows its message next to the control. Changing a setting
// never moves focus. The AI helper section, with Model_Location and the API key, is in ai.ts.
import { readLocal, writeLocal } from '../background/storage.ts';
import { DEFAULT_SETTINGS, DETAIL_OF_KEY, isMyDetailKey, MY_DETAIL_KEYS, readSettings, validateSetting, type PanelKey } from '../shared/settings.ts';
import type { Settings } from '../shared/types.ts';
import { UI_COLORS, uiFontPx } from '../ui/styles.ts';
import { aiSection } from './ai.ts';
import { voiceTestPart } from './voice-test.ts';
import { welcomePanel, type Welcome } from './welcome.ts';
import { ADD_LABEL, CORNER_HINT, DETAILS_HINT, REMOVE_DETAILS_LABEL, REMOVE_DETAILS_NO, REMOVE_DETAILS_QUESTION, REMOVE_DETAILS_YES, CORNER_LABELS, CORNER_LEGEND, FIELD_LABELS, LOCAL_VOICE_HINT, MORE_SETTINGS_HINT, MORE_SETTINGS_SUMMARY, PANEL_TITLE, SAVED_MESSAGE, SECTION_TITLES, STOP_TRUSTING_LABEL, TEXT_SAMPLE, TRUSTED_SITES_HINT, WELCOME_AGAIN_LABEL } from './text.ts';

type Kind = 'number' | 'checkbox' | 'text' | 'email' | 'tel';

/** The id of the closed "More settings" box (task 27.2). The welcome opens it through openMoreSettings(). */
export const MORE_SETTINGS_ID = 'more-settings';

type SectionTitle = keyof typeof SECTION_TITLES;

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
summary { font-weight: bold; padding-block: 0.3em; min-height: 1.5em; cursor: pointer; }
.message { margin: 0.25em 0 0; font-weight: bold; }
:focus-visible { outline: 0.15em solid ${UI_COLORS.focus}; outline-offset: 0.15em; }
.welcome { border: 0.1em solid ${UI_COLORS.border}; border-radius: 0.2em; padding: 0 1em 1em; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; }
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
    case 'myFullName':
    case 'myStreet':
    case 'myCity':
    case 'myPostcode':
    case 'myPhone':
    case 'myEmail':
      return settings.myDetails[DETAIL_OF_KEY[key]];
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
  if (isMyDetailKey(key)) {
    return { ...settings, myDetails: { ...settings.myDetails, [DETAIL_OF_KEY[key]]: value } };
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

/**
 * The "Ghost button on the page" radio group (task 27.1): a fieldset with a legend, a short hint,
 * and one radio button for each place. Each change is one save, and focus stays where it is.
 */
function cornerGroup(doc: Document, settings: Settings, status: HTMLElement, persist: Persist): HTMLElement {
  const fieldset = doc.createElement('fieldset');
  fieldset.id = 'setting-cornerGhost';
  const legend = doc.createElement('legend');
  legend.textContent = CORNER_LEGEND;
  const hint = doc.createElement('p');
  hint.id = 'setting-cornerGhost-hint';
  hint.textContent = CORNER_HINT;
  fieldset.setAttribute('aria-describedby', hint.id);
  fieldset.append(legend, hint);
  for (const place of ['bottom-right', 'bottom-left', 'off'] as const) {
    const radio = doc.createElement('input');
    radio.type = 'radio';
    radio.name = 'cornerGhost';
    radio.value = place;
    radio.id = `setting-cornerGhost-${place}`;
    radio.checked = settings.cornerGhost === place;
    const label = doc.createElement('label');
    label.htmlFor = radio.id;
    label.append(radio, CORNER_LABELS[place]);
    const field = doc.createElement('div');
    field.className = 'field choice';
    field.append(label);
    fieldset.append(field);
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      const check = validateSetting('cornerGhost', radio.value);
      if (!check.ok) return;
      status.textContent = '';
      persist((current) => ({ ...current, cornerGhost: check.value }));
    });
  }
  return fieldset;
}

/**
 * The "Remove all my details" button and its confirmation, a native dialog (task 27.6). Only the
 * "Yes" button clears the details; "No" and Esc leave them. Focus goes back to the button.
 */
function removeDetails(doc: Document, boxes: readonly HTMLInputElement[], status: HTMLElement, persist: Persist): { button: HTMLButtonElement; dialog: HTMLDialogElement } {
  const remove = doc.createElement('button');
  remove.type = 'button';
  remove.textContent = REMOVE_DETAILS_LABEL;
  const dialog = doc.createElement('dialog');
  dialog.id = 'remove-details-dialog';
  dialog.setAttribute('aria-labelledby', 'remove-details-question');
  const question = doc.createElement('p');
  question.id = 'remove-details-question';
  question.textContent = REMOVE_DETAILS_QUESTION;
  const yes = doc.createElement('button');
  yes.type = 'button';
  yes.textContent = REMOVE_DETAILS_YES;
  const no = doc.createElement('button');
  no.type = 'button';
  no.textContent = REMOVE_DETAILS_NO;
  dialog.append(question, yes, ' ', no);
  remove.addEventListener('click', () => dialog.showModal());
  no.addEventListener('click', () => dialog.close());
  yes.addEventListener('click', () => {
    for (const box of boxes) {
      box.value = '';
      box.removeAttribute('aria-invalid');
      box.removeAttribute('aria-describedby');
      const message = doc.getElementById(`${box.id}-message`);
      if (message !== null) message.textContent = '';
    }
    dialog.close();
    remove.focus();
    persist((current) => ({ ...current, myDetails: { ...DEFAULT_SETTINGS.myDetails } }));
  });
  return { button: remove, dialog };
}

/** Opens the "More settings" box, for example when the welcome (task 27.3) points at a setting inside it. */
export function openMoreSettings(doc: Document): void {
  const box = doc.getElementById(MORE_SETTINGS_ID);
  if (box instanceof HTMLDetailsElement) box.open = true;
}

/** A section with its plain heading, which names it for a screen reader. */
function sectionFor(doc: Document, title: SectionTitle): HTMLElement {
  const section = doc.createElement('section');
  const heading = doc.createElement('h2');
  heading.textContent = SECTION_TITLES[title];
  heading.id = `section-${title}`;
  section.setAttribute('aria-labelledby', heading.id);
  section.append(heading);
  return section;
}

/**
 * The closed "More settings" box (task 27.2): a native details element, so the summary is a
 * real keyboard control. It opens by itself when the page address points at something inside it
 * (such as #setting-cloudApiKey), and when a value inside it is rejected, so its message shows.
 */
function advancedBox(doc: Document): HTMLDetailsElement {
  const box = doc.createElement('details');
  box.id = MORE_SETTINGS_ID;
  const summary = doc.createElement('summary');
  summary.textContent = MORE_SETTINGS_SUMMARY;
  const hint = doc.createElement('p');
  hint.textContent = MORE_SETTINGS_HINT;
  box.append(summary, hint);
  new MutationObserver(() => {
    if (box.querySelector('[aria-invalid="true"]') !== null) box.open = true;
  }).observe(box, { attributes: true, attributeFilter: ['aria-invalid'], subtree: true });
  return box;
}

/** Opens the box and brings the element into view when the address has a # that points inside it. */
function openForHash(doc: Document, box: HTMLDetailsElement): void {
  let id = doc.defaultView?.location.hash.slice(1) ?? '';
  try {
    id = decodeURIComponent(id);
  } catch {
    // keep the text as it is
  }
  const target = id === '' ? null : doc.getElementById(id);
  if (target === null || target === box || !box.contains(target)) return;
  box.open = true;
  target.scrollIntoView?.();
}

/** Builds the Caregiver_Panel inside the document's main element, filled with the saved settings. */
export async function startPanel(doc: Document): Promise<void> {
  const main = doc.querySelector('main') ?? doc.body.appendChild(doc.createElement('main'));
  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.append(style);
  const heading = doc.createElement('h1');
  heading.tabIndex = -1;                         // focus goes here when the welcome closes
  heading.textContent = PANEL_TITLE;
  const status = doc.createElement('p');
  status.setAttribute('role', 'status');
  main.replaceChildren(heading, status);

  let settings = await savedSettings();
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

  /** One labelled control for one setting, with its message and its saving. */
  function fieldFor(key: PanelKey, kind: Kind): HTMLElement {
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
    return field;
  }

  /** A section made of plain fields, in the order given. */
  function fieldsSection(title: SectionTitle, fields: [PanelKey, Kind][]): HTMLElement {
    const section = sectionFor(doc, title);
    for (const [key, kind] of fields) section.append(fieldFor(key, kind));
    return section;
  }

  /** Every section below the welcome: the simple part, then the closed "More settings" box. */
  function buildSections(): HTMLElement[] {
    const ai = aiSection(doc, settings, status, persist);

    // The simple part is always shown, in the order that most people need (task 27.2).
    const text = fieldsSection('text', [['textSize', 'number']]);
    sample = doc.createElement('p');
    sample.textContent = TEXT_SAMPLE;
    sample.style.fontSize = `${uiFontPx(settings.textSize)}px`;
    text.append(sample);
    const voice = fieldsSection('voice', [['voiceOutput', 'checkbox']]);
    voice.append(ai.talk);
    const contacts = fieldsSection('contacts', [['name', 'text'], ['email', 'email'], ['phone', 'tel']]);
    const details = fieldsSection('details', [
      ['myFullName', 'text'],
      ['myStreet', 'text'],
      ['myCity', 'text'],
      ['myPostcode', 'text'],
      ['myPhone', 'tel'],
      ['myEmail', 'email'],
    ]);
    const detailsHint = doc.createElement('p');
    detailsHint.textContent = DETAILS_HINT;
    details.children[0]?.after(detailsHint);
    const detailBoxes = Object.values(MY_DETAIL_KEYS).map((key) => details.querySelector<HTMLInputElement>(`#setting-${key}`)).filter((box): box is HTMLInputElement => box !== null);
    const removal = removeDetails(doc, detailBoxes, status, persist);
    details.append(removal.button);
    const help = fieldsSection('help', [['quietMode', 'checkbox']]);
    help.append(cornerGroup(doc, settings, status, persist));

    // The advanced part is in a closed box, for the person who sets up the Ghost.
    const advanced = advancedBox(doc);
    const voiceMore = sectionFor(doc, 'voiceMore');
    voiceMore.append(voiceTestPart(doc, settings), fieldFor('localVoiceFallback', 'checkbox'));
    advanced.append(
      fieldsSection('timing', [['offerBudget', 'number'], ['hesitationMs', 'number'], ['abandonMs', 'number']]),
      ai.section,
      voiceMore,
    );
    advancedBoxes.push(advanced);
    // The confirmation dialog comes last, so it never comes before the AI helper's own dialog.
    return [text, voice, contacts, details, help, trustedSection(doc, settings, status, persist), advanced, removal.dialog];
  }
  const advancedBoxes: HTMLDetailsElement[] = [];
  let sections = buildSections();
  // The newest "More settings" box is the one on the page.
  function openHashBox(): void {
    const box = advancedBoxes.at(-1);
    if (box !== undefined) openForHash(doc, box);
  }
  doc.defaultView?.addEventListener('hashchange', openHashBox);

  // The first-run welcome (task 27.3): on top of the page, for the address that the install opens
  // and for the link at the bottom. It starts again from step 1 each time.
  const welcomeLink = doc.createElement('a');
  welcomeLink.href = '#welcome';
  welcomeLink.textContent = WELCOME_AGAIN_LABEL;
  const welcomeLine = doc.createElement('p');
  welcomeLine.append(welcomeLink);
  let welcome: Welcome | null = null;
  function showWelcome(): Welcome {
    welcome?.element.remove();
    const shown = welcomePanel(doc, {
      settings,
      status,
      persist,
      whenSaved: () => saving,
      onClose: () => {
        welcome = null;
        // The welcome changed some settings, so the boxes below show what is saved now.
        void savedSettings().then((saved) => {
          settings = saved;
          for (const old of sections) old.remove();
          sections = buildSections();
          welcomeLine.before(...sections);
          openHashBox();
          heading.focus();
        });
      },
    });
    welcome = shown;
    status.after(shown.element);
    return shown;
  }
  welcomeLink.addEventListener('click', (event) => {
    event.preventDefault();
    showWelcome().focusStep();
  });
  main.append(...sections, welcomeLine);
  openHashBox();
  const asked = new URLSearchParams(doc.defaultView?.location.search ?? '').get('welcome') === '1';
  if (asked && !settings.welcomeDone) showWelcome();
}
