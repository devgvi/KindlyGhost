// Checks the Local_Fallback and its templates (design.md "Local_Fallback", task 7.3): the summary
// and steps follow the fixed rules and order, every template is one Plain_Language sentence even
// with long labels, and the provider answers pass checkAnswer().
// Criteria: 4.3, 4.4, 4.5, 4.9, 5.4, 7.11, 7.12.
import { describe, expect, it } from 'vitest';
import { checkAnswer, sentenceProblem } from '../../src/helper/answers.ts';
import { fallbackSteps, fallbackSummary, localFallback } from '../../src/helper/local-fallback.ts';
import { FALLBACK_NOT_SURE, FALLBACK_PURPOSE, FALLBACK_READING, fallbackAfterDialog, fallbackStep, fallbackWants, type FallbackStep } from '../../src/helper/text.ts';
import { MAX_STEPS } from '../../src/shared/constants.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const LONG = 'Your full legal name exactly as it appears on your government-issued identification document';
const STEP_KINDS: FallbackStep[] = ['close-dialog', 'fix', 'type', 'email', 'password', 'choose', 'choose-many', 'tick', 'radio', 'submit'];

const signInForm = pageOutline({
  title: 'Sign in',
  forms: [
    {
      selector: '#login',
      fields: [
        outlineField('#email', 'Email', { type: 'email', required: true }),
        outlineField('#pw', 'Password', { type: 'password', required: true, kind: 'sensitive' }),
      ],
      buttons: [{ selector: '#go', label: 'Continue', submit: true }],
    },
  ],
});

describe('Local_Fallback templates', () => {
  it('gives one Plain_Language sentence for every template, with short and long labels', () => {
    for (const label of ['Email', LONG]) {
      const outline = pageOutline({ forms: [{ selector: null, fields: [outlineField('#a', label)], buttons: [] }] });
      const sentences = [
        ...Object.values(FALLBACK_PURPOSE),
        ...(['cookie', 'dialog', 'nothing'] as const).map((want) => fallbackWants(want)),
        fallbackWants({ kind: 'fix', label }),
        fallbackWants({ kind: 'fill', count: 3, label, purpose: 'pay' }),
        fallbackAfterDialog({ kind: 'fill', count: 1, label, purpose: 'sign-in' }),
        fallbackAfterDialog({ kind: 'check', button: label }),
        ...STEP_KINDS.map((kind) => fallbackStep(kind, label)),
      ];
      for (const sentence of sentences) expect([sentence, sentenceProblem(sentence, outline)]).toEqual([sentence, null]);
    }
  });
});

describe('fallbackSummary()', () => {
  it('says a sign-in page wants its empty required boxes filled in', () => {
    expect(fallbackSummary(signInForm)).toEqual({
      purpose: FALLBACK_PURPOSE['sign-in'],
      wants: 'It wants you to fill in 2 boxes to sign in, starting with "Email".',
    });
  });

  it('puts a cookie message first, then the form, and says a page with no fields is for reading', () => {
    const withCookie = { ...signInForm, dialogs: [{ selector: '#c', text: 'Cookies', cookie: true, buttons: [] }] };
    const summary = fallbackSummary(withCookie);
    expect(summary.wants).toBe(fallbackWants('cookie'));
    expect(summary.extra).toBe('After that, it wants you to fill in 2 boxes to sign in, starting with "Email".');
    expect(fallbackSummary(pageOutline({ text: ['Some news.'] }))).toEqual(FALLBACK_READING);
  });

  it('says it is not sure on a page that fits no rule, and the answer passes checkAnswer() (21.5)', () => {
    const empty = pageOutline({ buttons: [{ selector: '#menu', label: 'Menu' }] });
    expect(fallbackSummary(empty)).toEqual(FALLBACK_NOT_SURE);
    expect(`${FALLBACK_NOT_SURE.purpose} ${FALLBACK_NOT_SURE.wants}`).toBe("I'm not sure what this page wants. You can read it, or ask someone.");
    expect(checkAnswer('summary', fallbackSummary(empty), empty).ok).toBe(true);
  });
});

describe('chat and help widgets (21.5)', () => {
  const widget = { selector: '#chat', text: 'Hi, I can answer your questions.', cookie: false, widget: true, buttons: [{ selector: '#ask', label: 'Ask Hiring Assistant' }] };
  const careers = pageOutline({ title: 'Careers', headings: [{ level: 1, text: 'Join our team' }], text: ['See our open jobs.'], dialogs: [widget] });

  it('never names a widget as a cookie message or a box, and makes no step on it', () => {
    const summary = fallbackSummary(careers);
    expect(summary).toEqual(FALLBACK_READING);
    expect(JSON.stringify(summary)).not.toMatch(/cookie|Ask Hiring Assistant/i);
    expect(fallbackSteps(careers).steps).toEqual([]);
  });

  it('still uses a real cookie message beside a widget', () => {
    const cookie = { selector: '#c', text: 'We use cookies.', cookie: true, buttons: [{ selector: '#no', label: 'Reject all' }] };
    const outline = { ...careers, dialogs: [widget, cookie] };
    expect(fallbackSummary(outline).wants).toBe(fallbackWants('cookie'));
    expect(fallbackSteps(outline).steps).toEqual([{ selector: '#no', instruction: 'Press "Reject all" to close this message.' }]);
  });
});

describe('pages without a real form (task 20.2)', () => {
  const searchBar = { selector: null, fields: [outlineField('#q', 'Search this site', { type: 'search' })], buttons: [{ selector: '#find', label: 'Go' }] };

  it('calls an article with a search bar a page for reading, with no steps', () => {
    const article = pageOutline({ title: 'How to sign in to your bank', headings: [{ level: 1, text: 'Sign in safely' }], text: ['Some news.'], forms: [searchBar] });
    const summary = fallbackSummary(article);
    expect(summary).toEqual(FALLBACK_READING);
    expect(checkAnswer('summary', summary, article).ok).toBe(true);
    expect(fallbackSteps(article).steps).toEqual([]);
  });

  it('calls a page with only a search form, found by its flag or its label, a page for reading', () => {
    const fields = [outlineField('#a', 'Find', { search: true, required: true }), outlineField('#b', 'q', { required: true })];
    const outline = pageOutline({ text: ['Find a recipe.'], forms: [{ selector: '#search', fields, buttons: [{ selector: '#go', label: 'Find', submit: true }] }] });
    expect(fallbackSummary(outline)).toEqual(FALLBACK_READING);
    expect(fallbackSteps(outline).steps).toEqual([]);
  });

  it('picks the real form beside a search bar, and its steps skip the search box', () => {
    const form = signInForm.forms[0]!;
    const outline = { ...signInForm, forms: [{ ...searchBar, fields: [outlineField('#q', 'Search', { required: true })] }, { ...form, fields: [outlineField('#s', 'Query', { required: true }), ...form.fields] }] };
    expect(fallbackSummary(outline).wants).toBe('It wants you to fill in 2 boxes to sign in, starting with "Email".');
    expect(fallbackSteps(outline).steps.map((step) => step.selector)).toEqual(['#email', '#pw', '#go']);
  });

  it('still gives dialog steps on a page with only a dialog and a search bar', () => {
    const dialog = { selector: '#c', text: 'We use cookies', cookie: true, buttons: [{ selector: '#no', label: 'Reject all' }] };
    const outline = pageOutline({ forms: [searchBar], dialogs: [dialog] });
    expect(fallbackSummary(outline)).toEqual({ purpose: FALLBACK_PURPOSE.read, wants: fallbackWants('cookie') });
    expect(fallbackSteps(outline).steps).toEqual([{ selector: '#no', instruction: 'Press "Reject all" to close this message.' }]);
  });
});

describe('fallbackSteps()', () => {
  it('orders the dialog, error fields, empty required fields, then submit, with no element twice', () => {
    const outline = {
      ...signInForm,
      dialogs: [
        {
          selector: '#c',
          text: 'We use cookies',
          cookie: true,
          buttons: [
            { selector: '#yes', label: 'Accept all' },
            { selector: '#no', label: 'Reject all' },
          ],
        },
      ],
    };
    const form = outline.forms[0];
    if (form === undefined) throw new Error('no form');
    outline.forms = [{ ...form, fields: [{ ...form.fields[0]!, hasError: true }, form.fields[1]!] }];
    expect(fallbackSteps(outline).steps).toEqual([
      { selector: '#no', instruction: 'Press "Reject all" to close this message.' },
      { selector: '#email', instruction: 'Read the message next to "Email", then change your answer.' },
      { selector: '#pw', instruction: 'Type your password in the "Password" box.' },
      { selector: '#go', instruction: 'When you are ready, press "Continue".' },
    ]);
  });

  it('stops at MAX_STEPS, and the provider answers pass checkAnswer()', async () => {
    const fields = Array.from({ length: MAX_STEPS + 3 }, (_, i) => outlineField(`#f${i}`, LONG, { required: true }));
    const outline = pageOutline({ forms: [{ selector: '#form', fields, buttons: [] }] });
    const signal = new AbortController().signal;
    const steps = await localFallback.run('steps', outline, signal);
    expect((steps as { steps: unknown[] }).steps).toHaveLength(MAX_STEPS);
    expect(checkAnswer('steps', steps, outline).ok).toBe(true);
    expect(checkAnswer('summary', await localFallback.run('summary', outline, signal), outline).ok).toBe(true);
    expect(await localFallback.run('summary', outline, signal)).toEqual(await localFallback.run('summary', outline, signal));
  });
});
