// The Local_Fallback (design.md Key Decision 2, "Local_Fallback"; 4.3 to 4.5, 4.9, 5.4, 7.11,
// 7.12). It builds the Page_Summary and the Guidance_Steps from the Page_Outline with fixed rules
// and the templates in text.ts, with no AI_Model. It is pure, so the same outline always gives the
// same answer, and it never throws. Its answers still go through checkAnswer() like any other.
import { APPLY_WORDS, DECLINE_WORDS, MAX_STEPS, PAY_WORDS, SIGN_IN_WORDS, SUBMIT_WORDS } from '../shared/constants.ts';
import type { HelpTask, OutlineControl, OutlineField, PageOutline } from '../shared/types.ts';
import { matchesWordList } from '../shared/words.ts';
import { isRealForm, isSearchText } from '../watcher/real-form.ts';
import type { ModelProvider, StepsAnswer, SummaryAnswer } from './provider.ts';
import {
  FALLBACK_NOT_SURE,
  FALLBACK_QUESTION,
  FALLBACK_PURPOSE,
  FALLBACK_READING,
  fallbackAfterDialog,
  fallbackStep,
  fallbackWants,
  type FallbackStep,
  type FormWant,
  type PagePurpose,
} from './text.ts';

type OutlineForm = PageOutline['forms'][number];

/** The label to quote, or null when it is blank. */
const labelOf = (control: OutlineControl): string | null => (control.label.trim() === '' ? null : control.label);

/** Whether the field is a search box: marked by isSearchBox(), of type search, or labeled search, query, or q. */
const isSearchField = (field: OutlineField): boolean => field.search === true || field.type === 'search' || isSearchText(field.label);

/** The form's fields that are not search boxes. */
const fillable = (form: OutlineForm): OutlineField[] => form.fields.filter((field) => !isSearchField(field));

/**
 * The real form (isRealForm(), task 20.1) with the most fields that are not search boxes, the
 * first in page order on a tie, or null when there is no real form, as on an article with a search bar.
 */
function mainForm(outline: PageOutline): OutlineForm | null {
  let best: OutlineForm | null = null;
  let bestCount = 0;
  for (const form of outline.forms) {
    const count = fillable(form).length;
    const real = isRealForm(form.fields.map((field) => ({ type: field.type, search: isSearchField(field) })));
    if (real && (best === null || count > bestCount)) {
      best = form;
      bestCount = count;
    }
  }
  return best;
}

/** Every field that is not a search box, in page order. */
const allFields = (outline: PageOutline): OutlineField[] => outline.forms.flatMap(fillable);

const emptyRequired = (form: OutlineForm): OutlineField[] => fillable(form).filter((field) => field.required && !field.filled);

/** The form's submit button, or else its first button whose label matches SUBMIT_WORDS. */
function submitButton(form: OutlineForm): OutlineControl | null {
  return form.buttons.find((button) => button.submit === true) ?? form.buttons.find((button) => matchesWordList(button.label, SUBMIT_WORDS)) ?? null;
}

function purposeOf(outline: PageOutline, form: OutlineForm | null): PagePurpose {
  const titles = [outline.title, ...outline.headings.filter((heading) => heading.level <= 2).map((heading) => heading.text)].join('\n');
  if (matchesWordList(titles, SIGN_IN_WORDS)) return 'sign-in';
  if (matchesWordList(titles, PAY_WORDS)) return 'pay';
  if (matchesWordList(titles, APPLY_WORDS)) return 'apply';
  const fields = allFields(outline);
  if (fields.some((field) => field.type === 'password')) return 'sign-in';
  if (fields.some((field) => field.kind === 'payment' || field.type.startsWith('cc-'))) return 'pay';
  return form === null ? 'read' : 'apply';
}

/** What the fields want: a fix, the empty required fields, or a last check. Null when there is no field. */
function formWant(outline: PageOutline, form: OutlineForm | null, purpose: PagePurpose): FormWant | null {
  const error = allFields(outline).find((field) => field.hasError);
  if (error !== undefined) return { kind: 'fix', label: labelOf(error) };
  if (form === null) return null;
  const empty = emptyRequired(form);
  const first = empty[0];
  if (first !== undefined) return { kind: 'fill', count: empty.length, label: labelOf(first), purpose };
  const button = submitButton(form);
  return { kind: 'check', button: button === null ? null : labelOf(button) };
}

/**
 * The dialogs that are not chat or help widgets, which the Local_Fallback never names or steps on
 * (task 21.5), and that the outline does not mark as hidden. A box that the User can't see is
 * never mentioned (task 24.2); buildOutline() lists only visible ones, each marked `visible`.
 */
const realDialogs = (outline: PageOutline): PageOutline['dialogs'] =>
  outline.dialogs.filter((dialog) => dialog.widget !== true && dialog.visible !== false);

/** Whether the Page has something to read: body text or a heading. */
const hasReading = (outline: PageOutline): boolean => outline.text.length > 0 || outline.headings.length > 0;

/**
 * The Page_Summary: what the Page is for and what it wants, and a third sentence after a dialog.
 * A Page with no real form, no dialog, and no field with a Form_Error is for reading (task 20.2)
 * when it has text or a heading, and otherwise gets FALLBACK_NOT_SURE (task 21.5). A dialog is
 * a cookie message only when the outline marks it `cookie`, and widgets are left out.
 */
export function fallbackSummary(outline: PageOutline): SummaryAnswer {
  const form = mainForm(outline);
  const kind = purposeOf(outline, form);
  const purpose = FALLBACK_PURPOSE[kind];
  const want = formWant(outline, form, kind);
  const dialog = realDialogs(outline)[0];
  if (dialog === undefined && want === null) return hasReading(outline) ? { ...FALLBACK_READING } : { ...FALLBACK_NOT_SURE };
  if (dialog !== undefined) {
    const wants = fallbackWants(dialog.cookie ? 'cookie' : 'dialog');
    return want === null ? { purpose, wants } : { purpose, wants, extra: fallbackAfterDialog(want) };
  }
  return { purpose, wants: fallbackWants(want ?? 'nothing') };
}

/** The template for an empty required field of this type. */
function fieldStep(field: OutlineField): FallbackStep {
  switch (field.type) {
    case 'email':
      return 'email';
    case 'password':
      return 'password';
    case 'select-one':
      return 'choose';
    case 'select-multiple':
      return 'choose-many';
    case 'checkbox':
      return 'tick';
    case 'radio':
      return 'radio';
    default:
      return 'type';
  }
}

/**
 * Up to MAX_STEPS Guidance_Steps in the fixed order: the open dialog's close button, the fields
 * with a Form_Error, the main form's empty required fields, then its submit button. No element
 * comes twice, and chat or help widgets, search boxes and controls with no label to quote are left out. A Page for
 * reading gets no steps, so Show_Me_Mode gives the 5.13 no-step message.
 */
export function fallbackSteps(outline: PageOutline): StepsAnswer {
  const steps: StepsAnswer['steps'] = [];
  const used = new Set<string>();
  const add = (control: OutlineControl, step: FallbackStep): void => {
    const label = labelOf(control);
    if (label === null || used.has(control.selector) || steps.length >= MAX_STEPS) return;
    used.add(control.selector);
    steps.push({ selector: control.selector, instruction: fallbackStep(step, label) });
  };

  const dialog = realDialogs(outline).find((open) => open.buttons.some((button) => labelOf(button) !== null));
  if (dialog !== undefined) {
    const labelled = dialog.buttons.filter((button) => labelOf(button) !== null);
    const close = labelled.find((button) => matchesWordList(button.label, DECLINE_WORDS)) ?? labelled[0];
    if (close !== undefined) add(close, 'close-dialog');
  }
  for (const field of allFields(outline)) if (field.hasError) add(field, 'fix');
  const form = mainForm(outline);
  if (form !== null) {
    // One step per run of radio buttons, because each button of a group is its own field.
    let previous: OutlineField | null = null;
    for (const field of emptyRequired(form)) {
      if (!(field.type === 'radio' && previous?.type === 'radio')) add(field, fieldStep(field));
      previous = field;
    }
    const submit = submitButton(form);
    if (submit !== null) add(submit, 'submit');
  }
  return { steps };
}

/**
 * The Local_Fallback as the last provider in every chain (7.11, 7.12). It ignores the signal,
 * because it answers at once. It can't answer a typed question, so it says which helpers can,
 * and points to the settings (task 23.1).
 */
export const localFallback: ModelProvider = {
  name: 'local-fallback',
  run(task: HelpTask, outline: PageOutline): Promise<unknown> {
    if (task === 'question') return Promise.resolve({ answer: FALLBACK_QUESTION, evidence: '' });
    // The no-AI result of "Is this safe?" comes from the facts, not the outline (noAiSafety(), task 27.4).
    if (task === 'safety') return Promise.reject(new Error('NoSafetyAnswer'));
    try {
      return Promise.resolve(task === 'summary' ? fallbackSummary(outline) : fallbackSteps(outline));
    } catch {
      return Promise.resolve(task === 'summary' ? { ...FALLBACK_READING } : { steps: [] });
    }
  },
};
