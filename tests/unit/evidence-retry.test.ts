// Checks the fairer evidence check and its retry (task 23.8): the match ignores case,
// punctuation, quote marks, and ellipses, a made-up quote still fails, one retry asks for an
// exact quote, and a second miss becomes "I can't find that on this page." with no error shown.
// The providers are stand-ins; no model is called. Criteria: 4.3, 5.11, 6.2.
import { describe, expect, it, vi } from 'vitest';
import { checkAnswer, closestOutlineText } from '../../src/helper/answers.ts';
import { helperPrompt } from '../../src/helper/prompt.ts';
import type { ModelProvider, QuestionInput } from '../../src/helper/provider.ts';
import { answerHelp } from '../../src/helper/router.ts';
import { runChain } from '../../src/helper/run-chain.ts';
import { CANT_FIND, EVIDENCE_RETRY } from '../../src/helper/text.ts';
import type { HelpRequestMessage } from '../../src/shared/messages.ts';
import { answeredByText } from '../../src/ui/answered-by.ts';
import { parseSites } from '../../tools/real-sites-score.ts';
import { pageOutline } from '../support/page-outline.ts';

const outline = pageOutline({
  domain: 'www.gov.uk',
  title: 'Renew or replace your adult passport - GOV.UK',
  text: ['You don’t need to fill in a form, and it costs £88.50 online.'],
  buttons: [{ selector: '#start', label: 'Start now' }],
});

const passes = (evidence: string): boolean => checkAnswer('question', { answer: 'You can do it online.', evidence }, outline).ok;

/** A provider that gives each answer in turn and notes each question input. */
function answers(...replies: unknown[]): ModelProvider & { inputs: (QuestionInput | undefined)[] } {
  const inputs: (QuestionInput | undefined)[] = [];
  return { name: 'cloud', inputs, run: vi.fn(async (_task, _outline, _signal, _onModel, question?: QuestionInput) => (inputs.push(question), replies[inputs.length - 1])) };
}

const MADE_UP = { answer: 'You can pay by card.', evidence: 'Pay by debit card' };

describe('the fairer evidence match', () => {
  it('ignores case, punctuation, curly quotes, apostrophes, and spaces, and accepts the title and the domain', () => {
    expect(passes('“renew OR replace your adult passport”')).toBe(true);
    expect(passes('Renew or replace your adult passport – GOV.UK')).toBe(true);
    expect(passes("you don't need to fill in a form")).toBe(true);
    expect(passes('www.gov.uk')).toBe(true);
  });

  it('accepts an ellipsis-joined quote only when each part is in the outline', () => {
    expect(passes('You don’t need to fill in a form… costs £88.50 online')).toBe(true);
    expect(passes('Renew or replace ... pay by card')).toBe(false);
  });

  it('still turns down a quote that the outline does not hold, and names the closest outline text', () => {
    expect(passes(MADE_UP.evidence)).toBe(false);
    expect(passes('renew your passport')).toBe(false);
    expect(closestOutlineText('renew or replace a passport', outline)).toEqual({ text: outline.title, words: 3 });
  });
});

describe('the evidence retry', () => {
  it('asks the same provider once more with EVIDENCE_RETRY, and keeps a retry that passes', async () => {
    const cloud = answers(MADE_UP, { answer: 'Press "Start now" to renew.', evidence: 'Start now' });
    const result = await runChain('question', outline, [cloud], Date.now() + 10_000, undefined, { question: 'How do I renew?', history: [] });
    expect(result).toEqual({ answer: { answer: 'Press "Start now" to renew.', evidence: 'Start now' }, provider: 'cloud' });
    expect(cloud.inputs.map((input) => input?.retry)).toEqual([undefined, 'evidence']);
    expect(helperPrompt('question', outline, cloud.inputs[1])).toContain(EVIDENCE_RETRY);
    expect(helperPrompt('question', outline, cloud.inputs[0])).not.toContain(EVIDENCE_RETRY);
  });

  it('answers CANT_FIND with no target when the retry misses too, and gives no retry with too little time', async () => {
    const twice = answers(MADE_UP, { ...MADE_UP, target: '#start' });
    expect(await runChain('question', outline, [twice], Date.now() + 10_000)).toEqual({ answer: { answer: CANT_FIND, evidence: '' }, provider: 'cloud', unchecked: true });
    const late = answers(MADE_UP);
    expect(await runChain('question', outline, [late], Date.now() + 1_000)).toMatchObject({ answer: { answer: CANT_FIND }, unchecked: true });
    expect(late.inputs).toHaveLength(1);
  });

  it('lets no error text reach the bubble', async () => {
    const ask: HelpRequestMessage = { type: 'help-request', requestId: 'q', pageKey: 'k', outline, task: 'question', question: 'Where do I pay?', history: [] };
    const onError = vi.fn();
    const result = await answerHelp(ask, { status: 'ready', chain: [answers(MADE_UP, MADE_UP)] });
    expect(result).toEqual({ type: 'help-result', requestId: 'q', ok: true, task: 'question', answer: CANT_FIND, answeredBy: 'cloud' });
    expect(answeredByText('cloud')).not.toMatch(/check|proof|evidence|error/i);
    await runChain('question', outline, [answers(MADE_UP, MADE_UP)], Date.now() + 10_000, onError);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('the sites file', () => {
  it('reads a regex that holds "|", split on " | " or on a tab', () => {
    const { sites, skipped } = parseSites(
      ['https://www.gov.uk/x | Where do I pay? | no-text~/credit|debit|card/i', 'https://www.bbc.co.uk/news\tHow do I search?\tanswers-question\ttarget~/search|menu/i'].join('\n'),
    );
    expect(skipped).toEqual([]);
    expect(sites[0]?.expect.get('Where do I pay?')?.noText).toEqual(/credit|debit|card/i);
    expect(sites[1]?.expect.get('How do I search?')).toEqual({ answersQuestion: true, target: /search|menu/i });
  });
});
