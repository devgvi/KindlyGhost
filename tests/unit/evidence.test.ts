// @vitest-environment jsdom
// Checks the made-up-answer guards (task 23.7): evidence for every claim, the target taken from a
// quoted label, no rewrite of a purpose answer within the tolerance, a rewrite that keeps the key
// nouns, and the BBC-like search icon. The providers are stand-ins; no model is called.
// Criteria: 4.3, 5.11, 6.2.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkAnswer } from '../../src/helper/answers.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { keepsMeaning, runChain } from '../../src/helper/run-chain.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

const outline = pageOutline({
  title: 'Passport service',
  text: ['Renew or replace your adult passport.'],
  forms: [{ selector: '#f', fields: [outlineField('#q', 'Search', { search: true })], buttons: [] }],
  buttons: [{ selector: '#start', label: 'Start now' }],
  links: [
    { selector: '#in', label: 'Sign in', host: 'example.org', header: true },
    { selector: '#give', label: 'Donate', host: 'example.org' },
  ],
});

const ask = (): HelpRequestMessage =>
  ({ type: 'help-request', requestId: 'q1', pageKey: 'k', outline, task: 'question', question: 'Where do I sign in?', history: [] });
const answering = (answer: unknown): ModelProvider => ({ name: 'cloud', run: async () => answer });

describe('evidence', () => {
  it('rejects an answer that makes a claim with no evidence', () => {
    expect(checkAnswer('question', { answer: 'You can pay by card online.', evidence: '' }, outline)).toEqual({ ok: false, problem: 'evidence' });
  });

  it('rejects evidence that the outline does not hold, and accepts it in any case, spacing, or punctuation', () => {
    expect(checkAnswer('question', { answer: 'You can pay by card online.', evidence: 'Pay by debit card' }, outline)).toEqual({ ok: false, problem: 'evidence' });
    const found = checkAnswer('question', { answer: 'Press "Start now".', target: '#start', evidence: '  RENEW  or replace, your adult passport ' }, outline);
    expect(found.ok).toBe(true);
  });

  it("lets \"I can't find that on this page.\" through with empty evidence", () => {
    expect(checkAnswer('question', { answer: "I can't find that on this page.", evidence: '' }, outline).ok).toBe(true);
  });

  it('answers "I can\'t find that on this page." when the evidence is still missing after the retry (task 23.8)', async () => {
    const next = { name: 'local-fallback' as const, run: async () => ({ answer: 'From the fallback.', evidence: '' }) };
    const result = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'You can pay by card.', target: '#start', evidence: 'Pay by card' }), next] });
    expect(result).toEqual({ type: 'help-result', requestId: 'q1', ok: true, task: 'question', answer: "I can't find that on this page.", answeredBy: 'cloud' });
  });
});

describe('the target from a quoted label', () => {
  it('uses the one control that the quoted label names, even with no target', async () => {
    const result = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'Press "Sign in" at the top.', evidence: 'Sign in' })] });
    expect(result).toMatchObject({ ok: true, target: { selector: '#in', label: 'Sign in' } });
  });

  it("lets the quoted label win over a target that doesn't match it", async () => {
    const result = await answerHelp(ask(), { status: 'ready', chain: [answering({ answer: 'Press "Sign in" at the top.', target: '#give', evidence: 'Sign in' })] });
    expect(result).toMatchObject({ ok: true, target: { selector: '#in', label: 'Sign in' } });
  });
});

describe('rewrites', () => {
  /** A purpose answer above PLAIN_GRADE_MAX but within AI_GRADE_TOLERANCE. */
  const PURPOSE = { answer: 'This page is for passport renewal information.', evidence: 'Renew or replace your adult passport' };
  const stub = (first: unknown, rewritten: unknown): ModelProvider & { rewrite: ReturnType<typeof vi.fn> } => ({
    name: 'cloud',
    run: vi.fn(async () => first),
    rewrite: vi.fn(async () => rewritten),
  });

  it('keeps a purpose answer within the tolerance and asks for no rewrite', async () => {
    expect(checkAnswer('question', PURPOSE, outline)).toMatchObject({ ok: false, problem: 'reading-grade' });
    const cloud = stub(PURPOSE, { answer: 'This page is for buying cheap things.', evidence: 'Renew or replace your adult passport' });
    expect(await runChain('question', outline, [cloud], Date.now() + 10_000)).toMatchObject({ answer: PURPOSE, note: 'kept' });
    expect(cloud.rewrite).not.toHaveBeenCalled();
  });

  it('rejects a rewrite that drops a key noun from the original', () => {
    const first = { answer: 'Find your passport forms using the "Search" box.', target: '#q', evidence: 'Search passport forms' };
    expect(keepsMeaning(first, { ...first, answer: 'Type in the "Search" box.' })).toBe(false);
    expect(keepsMeaning(first, { ...first, answer: 'Look for passport forms in the "Search" box.' })).toBe(true);
  });
});

describe('a search icon with no label, as on the BBC', () => {
  it('gets the label "Search" from the icon name on its svg', () => {
    document.body.innerHTML = `
      <header>
        <button type="button" data-testid="search-input-search-button"><span><svg viewBox="0 0 32 32" icon="search" aria-hidden="true"><path d="m0 0h1"></path></svg></span></button>
      </header>`;
    expect(buildOutline(document).buttons).toEqual([{ selector: ':root > body > header > button', label: 'Search', header: true }]);
  });
});
