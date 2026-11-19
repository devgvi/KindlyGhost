// Checks the Helper router's Safety_Notes and grounding (design.md "Helper"; task 7.5).
// Criteria: 5.11, 6.5, 6.6, 6.10.
import { expect, it } from 'vitest';
import { localFallback } from '../../src/helper/local-fallback.ts';
import { answerHelp, summaryFor } from '../../src/helper/router.ts';
import { SAFETY_NOTES } from '../../src/shared/constants.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  title: 'Pay',
  forms: [
    {
      selector: '#pay',
      fields: [
        outlineField('#name', 'Name', { required: true }),
        outlineField('#card', 'Card number', { required: true, kind: 'payment' }),
        outlineField('#pin', 'PIN', { required: true, type: 'password', kind: 'sensitive' }),
      ],
      buttons: [{ selector: '#go', label: 'Pay now', submit: true }],
    },
  ],
});
const steps: HelpRequestMessage = { type: 'help-request', requestId: 'r1', pageKey: 'k', outline, task: 'steps' };

it('adds the Safety_Note for the first Sensitive_Field or Payment_Field in page order, and none without one (6.5)', () => {
  const answer = { purpose: 'This page is for paying.', wants: 'It wants your card.' };
  expect(summaryFor(answer, outline).safetyNote).toBe(SAFETY_NOTES.payment);
  expect(summaryFor(answer, pageOutline()).safetyNote).toBeUndefined();
});

it('adds a Safety_Note to each step with a fieldKind, taken from the outline, and none to others (6.6)', async () => {
  const result = await answerHelp(steps, { status: 'cannot run', chain: [localFallback] });
  if (!result.ok || result.task !== 'steps') throw new Error('expected steps');
  const notes = Object.fromEntries(result.steps.map((step) => [step.selector, step.safetyNote]));
  expect(notes).toEqual({ '#name': undefined, '#card': SAFETY_NOTES.payment, '#pin': SAFETY_NOTES.sensitive, '#go': undefined });
});

it('moves on to the next provider when no step is in the outline (5.11)', async () => {
  const stray = { name: 'on-device' as const, run: async () => ({ steps: [{ selector: '#nowhere', instruction: 'Press "Go".' }] }) };
  const result = await answerHelp(steps, { status: 'ready', chain: [stray, localFallback] });
  expect(result.ok && result.task === 'steps' && result.steps.length).toBe(4);
});
