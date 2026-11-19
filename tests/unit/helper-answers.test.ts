// Checks the Helper's answer checks (design.md "Helper", "Answer checks", task 7.2): an answer
// must match its JSON schema, each sentence field must be one Plain_Language sentence, and a
// Microsoft_Mark may appear only where the outline's text holds it.
// Criteria: 4.3, 4.4, 4.5, 4.9, 5.4, 15.6.
import { describe, expect, it } from 'vitest';
import { checkAnswer, sentenceProblem, summaryText } from '../../src/helper/answers.ts';
import { ANSWER_SCHEMAS } from '../../src/helper/provider.ts';
import { MAX_STEPS } from '../../src/shared/constants.ts';
import type { HelpTask } from '../../src/shared/types.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const OUTLINE = pageOutline({
  title: 'Apply for a bus pass',
  forms: [
    {
      selector: '#apply',
      fields: [outlineField('#name', 'Full name', { required: true }), outlineField('#size', 'Size', { type: 'select-one' })],
      buttons: [
        { selector: '#big', label: 'Order a 12" pizza' },
        { selector: '#send', label: 'Continue', submit: true },
      ],
    },
  ],
});

const SUMMARY = {
  purpose: 'This page is for applying for a bus pass.',
  wants: 'It wants you to type your name in the "Full name" box.',
};

const STEP = { selector: '#name', instruction: 'Type your name in the "Full name" box.' };
const LAST_STEP = { selector: '#send', instruction: 'When you are ready, press "Continue".' };

describe('checkAnswer: schemas', () => {
  it('passes answers that match their schemas, and gives back the same fields', () => {
    expect(checkAnswer('summary', SUMMARY, OUTLINE)).toEqual({ ok: true, answer: SUMMARY });
    const steps = { steps: [STEP, ...Array<typeof LAST_STEP>(MAX_STEPS - 1).fill(LAST_STEP)] };
    expect(checkAnswer('steps', steps, OUTLINE)).toEqual({ ok: true, answer: steps });
    expect(checkAnswer('steps', { steps: [] }, OUTLINE)).toEqual({ ok: true, answer: { steps: [] } });
  });

  it('passes a third sentence in "extra", and leaves out a blank one', () => {
    const extra = 'It takes about five minutes.';
    expect(checkAnswer('summary', { ...SUMMARY, extra }, OUTLINE)).toEqual({ ok: true, answer: { ...SUMMARY, extra } });
    expect(checkAnswer('summary', { ...SUMMARY, extra: '  ' }, OUTLINE)).toEqual({ ok: true, answer: SUMMARY });
  });

  it.each<[HelpTask, unknown]>([
    ['summary', null],
    ['summary', 'This page is for applying for a bus pass.'],
    ['summary', [SUMMARY]],
    ['summary', { purpose: SUMMARY.purpose }],
    ['summary', { ...SUMMARY, wants: 3 }],
    ['summary', { ...SUMMARY, extra: null }],
    ['summary', { ...SUMMARY, note: 'It is free.' }],
    ['steps', SUMMARY],
    ['steps', { steps: STEP }],
    ['steps', { steps: [{ selector: '#name' }] }],
    ['steps', { steps: [{ ...STEP, fieldKind: 'sensitive' }] }],
    ['steps', { steps: Array<typeof STEP>(MAX_STEPS + 1).fill(STEP) }],
  ])('fails a %s answer that does not match its schema: %j', (task, raw) => {
    expect(checkAnswer(task, raw, OUTLINE)).toEqual({ ok: false, problem: 'schema' });
  });

  it('keeps the schemas as plain JSON data, with at most MAX_STEPS steps', () => {
    expect(JSON.parse(JSON.stringify(ANSWER_SCHEMAS))).toEqual(ANSWER_SCHEMAS);
    expect(ANSWER_SCHEMAS.steps).toMatchObject({ properties: { steps: { maxItems: MAX_STEPS } } });
  });
});

describe('checkAnswer: one Plain_Language sentence per field', () => {
  it('passes a summary field with two sentences while the summary has at most 3 (4.4, task 22.4)', () => {
    const wants = 'It wants your name. Then it wants your address.';
    expect(checkAnswer('summary', { ...SUMMARY, wants }, OUTLINE)).toEqual({ ok: true, answer: { ...SUMMARY, wants } });
    // With "extra" too, the summary would have 4 sentences.
    const extra = 'It takes about five minutes.';
    expect(checkAnswer('summary', { ...SUMMARY, wants, extra }, OUTLINE)).toEqual({ ok: false, problem: 'sentence-count' });
    const purpose = 'This page is for a bus pass. You can apply here. It is free.';
    expect(checkAnswer('summary', { ...SUMMARY, purpose }, OUTLINE)).toEqual({ ok: false, problem: 'sentence-count' });
  });

  it('fails a Guidance_Step with two sentences (5.4)', () => {
    const instruction = 'Type your name in the "Full name" box. Then press "Continue".';
    expect(checkAnswer('steps', { steps: [{ ...STEP, instruction }] }, OUTLINE)).toEqual({
      ok: false,
      problem: 'sentence-count',
    });
  });

  it('fails a field with no words', () => {
    expect(checkAnswer('summary', { ...SUMMARY, wants: ' ' }, OUTLINE)).toEqual({ ok: false, problem: 'sentence-count' });
  });

  it('fails a summary whose sentences run together when joined', () => {
    const answer = { ...SUMMARY, purpose: 'This page is for applying for a bus pass' };
    expect(summaryText(answer)).toBe(`${answer.purpose} ${answer.wants}`);
    expect(checkAnswer('summary', answer, OUTLINE)).toEqual({ ok: false, problem: 'sentence-count' });
  });

  it('fails a field above PLAIN_GRADE_MAX with its grade and the checked answer (4.3, task 22.6)', () => {
    const wants = 'It wants you to authenticate your identity using the verification functionality.';
    expect(checkAnswer('summary', { ...SUMMARY, wants }, OUTLINE)).toEqual({
      ok: false,
      problem: 'reading-grade',
      grade: expect.closeTo(16.59, 2) as number,
      answer: { ...SUMMARY, wants },
    });
  });

  it('names another problem before the grade (task 22.6)', () => {
    const wants = 'It wants you to authenticate your identity. Then verify it. Then wait.';
    expect(checkAnswer('summary', { purpose: 'This page uses verification functionality.', wants, extra: 'Read it.' }, OUTLINE)).toEqual({
      ok: false,
      problem: 'sentence-count',
    });
  });

  it('scores a quoted label and the domain as one short word', () => {
    expect(sentenceProblem('Press "Continue to the secure registration confirmation page" to go on.', OUTLINE)).toBeNull();
    const text = 'This page on secure-banking-verification.example.co.uk is for signing in.';
    expect(sentenceProblem(text, pageOutline({ domain: 'secure-banking-verification.example.co.uk' }))).toBeNull();
    expect(sentenceProblem(text, OUTLINE)).toBe('reading-grade');
  });
});

describe('checkAnswer: labels that hold quote marks', () => {
  it('pairs a quoted label with an odd number of quote marks as one label, in straight or curly quotes', () => {
    expect(sentenceProblem('Press "Order a 12" pizza" to choose it.', OUTLINE)).toBeNull();
    expect(sentenceProblem('Press “Order a 12" pizza” to choose it.', OUTLINE)).toBeNull();
  });

  it('finds a sentence break after such a label, which plain pairing would hide inside a false label', () => {
    const instruction = 'Press "Order a 12" pizza". Then press "Continue".';
    expect(checkAnswer('steps', { steps: [{ ...STEP, instruction }] }, OUTLINE)).toEqual({
      ok: false,
      problem: 'sentence-count',
    });
  });

  it('fails a field whose quote marks do not pair up', () => {
    expect(sentenceProblem('Type your height, such as 5\' 10", in the "Size" box.', OUTLINE)).toBe('quote-marks');
  });
});

describe('checkAnswer: Microsoft_Marks (15.6)', () => {
  const wants = 'It wants you to sign in to your Microsoft account.';

  it('fails a mark that the outline does not hold', () => {
    expect(checkAnswer('summary', { ...SUMMARY, wants }, OUTLINE)).toEqual({ ok: false, problem: 'microsoft-mark' });
    const instruction = 'Press the 📎 button to add a file.';
    expect(checkAnswer('steps', { steps: [{ ...STEP, instruction }] }, OUTLINE)).toEqual({
      ok: false,
      problem: 'microsoft-mark',
    });
  });

  it('passes a mark that the outline text holds, in any place and letter case', () => {
    for (const outline of [
      pageOutline({ headings: [{ level: 1, text: 'Sign in to your MICROSOFT account' }] }),
      pageOutline({ domain: 'login.microsoftonline.com' }),
    ]) {
      expect(checkAnswer('summary', { ...SUMMARY, wants }, outline)).toEqual({ ok: true, answer: { ...SUMMARY, wants } });
    }
  });
});
