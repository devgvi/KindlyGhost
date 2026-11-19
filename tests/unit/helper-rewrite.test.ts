// Checks what runChain() does with an AI answer that fails only on reading grade (task 22.6): one
// rewrite by the same provider, an answer kept within AI_GRADE_TOLERANCE with a note, and a
// rejection above it or on any other problem. The providers are stand-ins; no model is called.
// Criteria: 4.3, 5.4, 7.14.
import { describe, expect, it, vi } from 'vitest';
import { runChain } from '../../src/helper/chain.ts';
import { buildRewriteRequest } from '../../src/helper/cloud.ts';
import { localFallback } from '../../src/helper/local-fallback.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { AI_GRADE_TOLERANCE, PLAIN_GRADE_MAX } from '../../src/shared/constants.ts';
import { answeredByText } from '../../src/ui/answered-by.ts';
import { ANSWER_NOTE_TEXT, ANSWERED_BY_LABELS } from '../../src/ui/text.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  title: 'Sign in',
  forms: [{ selector: '#login', fields: [outlineField('#email', 'Email', { type: 'email', required: true })], buttons: [] }],
});
const PURPOSE = 'This page lets you sign in.';
const PLAIN = { purpose: PURPOSE, wants: 'It wants your email.' };
/** A short, ordinary summary with one long word: grade 7.6. */
const A_BIT_HARD = { purpose: PURPOSE, wants: 'It wants your email confirmation.' };
/** Grade 12.5, above AI_GRADE_TOLERANCE. */
const TOO_HARD = { purpose: PURPOSE, wants: 'It needs your identification.' };

const later = (): number => Date.now() + 10_000;

function stub(first: unknown, rewritten?: unknown): ModelProvider & { rewrite: ReturnType<typeof vi.fn> } {
  return {
    name: 'cloud',
    run: vi.fn(async () => first),
    rewrite: vi.fn(async () => rewritten),
  };
}

describe('a too-hard AI answer', () => {
  it('uses a rewrite that passes, asked for with the earlier answer and its grade only', async () => {
    const cloud = stub(TOO_HARD, PLAIN);
    expect(await runChain('summary', outline, [cloud, localFallback], later())).toEqual({ answer: PLAIN, provider: 'cloud', note: 'simpler' });
    expect(cloud.rewrite).toHaveBeenCalledOnce();
    expect(cloud.rewrite.mock.calls[0]?.slice(0, 3)).toEqual(['summary', TOO_HARD, expect.closeTo(12.52, 2)]);
    const text = buildRewriteRequest('summary', TOO_HARD, 12.52).contents[0].parts[0].text;
    expect(text).toContain(`<answer>\n${JSON.stringify(TOO_HARD)}\n</answer>`);
    expect(text).toContain('It scored grade 12.5.');
    expect(text).not.toContain('<page>');
    expect(answeredByText('cloud', undefined, 'simpler')).toBe(`${ANSWERED_BY_LABELS.cloud} ${ANSWER_NOTE_TEXT.simpler.cloud}`);
  });

  it('keeps the easier of the two when both are too hard but within AI_GRADE_TOLERANCE, with the note', async () => {
    const cloud = stub(A_BIT_HARD, TOO_HARD);
    expect(await runChain('summary', outline, [cloud, localFallback], later())).toEqual({ answer: A_BIT_HARD, provider: 'cloud', note: 'kept' });
    expect(answeredByText('cloud', undefined, 'kept')).toBe(`${ANSWERED_BY_LABELS.cloud} ${ANSWER_NOTE_TEXT.kept.cloud}`);
    expect(answeredByText('on-device', undefined, 'kept')).toBe(`${ANSWERED_BY_LABELS['on-device']}. ${ANSWER_NOTE_TEXT.kept['on-device']}`);
  });

  it('is rejected above AI_GRADE_TOLERANCE, and the next provider answers', async () => {
    const cloud = stub(TOO_HARD, TOO_HARD);
    const onError = vi.fn();
    const result = await runChain('summary', outline, [cloud, localFallback], later(), onError);
    expect(result?.provider).toBe('local-fallback');
    expect(result?.note).toBeUndefined();
    expect(onError).toHaveBeenCalledWith('cloud', expect.objectContaining({ problem: { kind: 'rejected', check: 'reading-grade' } }));
  });

  it('skips the rewrite when less than REWRITE_MIN_MS of the provider time is left', async () => {
    const cloud = stub(A_BIT_HARD, PLAIN);
    expect(await runChain('summary', outline, [cloud], Date.now() + 2_000)).toEqual({ answer: A_BIT_HARD, provider: 'cloud', note: 'kept' });
    expect(cloud.rewrite).not.toHaveBeenCalled();
  });
});

describe('answers the rewrite does not help', () => {
  it('asks for no rewrite after a schema failure', async () => {
    const cloud = stub({ purpose: PURPOSE }, PLAIN);
    expect((await runChain('summary', outline, [cloud, localFallback], later()))?.provider).toBe('local-fallback');
    expect(cloud.rewrite).not.toHaveBeenCalled();
  });

  it('passes a short ordinary summary with one long word from a provider with no rewrite', async () => {
    const onDevice: ModelProvider = { name: 'on-device', run: async () => A_BIT_HARD };
    expect(await runChain('summary', outline, [onDevice, localFallback], later())).toEqual({ answer: A_BIT_HARD, provider: 'on-device', note: 'kept' });
  });

  it('holds the Local_Fallback to PLAIN_GRADE_MAX', async () => {
    expect(PLAIN_GRADE_MAX).toBeLessThan(AI_GRADE_TOLERANCE);
    const rules = { ...stub(A_BIT_HARD, PLAIN), name: 'local-fallback' as const };
    expect(await runChain('summary', outline, [rules], later())).toBeNull();
    expect(rules.rewrite).not.toHaveBeenCalled();
  });
});
