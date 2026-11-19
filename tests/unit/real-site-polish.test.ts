// @vitest-environment jsdom
// Checks the polish from the second real-site run (task 23.6): icon-only search controls get the
// label "Search", the "top right" tip only on a page with a header part, the pay and purpose
// rules, a rewrite that changes the target or drops a quoted label is not used, and the
// no-text~ expectation. The providers are stand-ins; no model is called. Criteria: 4.3, 5.11, 6.2.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { helperPrompt } from '../../src/helper/prompt.ts';
import type { ModelProvider } from '../../src/helper/provider.ts';
import { keepsMeaning, runChain } from '../../src/helper/run-chain.ts';
import { HEADER_TIP, REWRITE_INSTRUCTIONS, TASK_INSTRUCTIONS } from '../../src/helper/text.ts';
import { buildOutline } from '../../src/watcher/outline.ts';
import { parseSites, scoreAnswer } from '../../tools/real-sites-score.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';
import { outlineField, pageOutline } from '../support/page-outline.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => {
  removeCheckVisibility();
});

describe('icon-only search controls', () => {
  it('labels a BBC-like magnifier button "Search", marks it header, and leaves other icons alone', () => {
    document.body.innerHTML = `
      <header>
        <button id="search-btn" class="ssrcss-1x2y-SearchButton" aria-controls="search-panel" type="button">
          <svg viewBox="0 0 32 32"><use href="#gel-icon-search"></use></svg>
        </button>
        <a href="/basket" class="search-like"><img src="b.png" alt="Basket"></a>
        <button id="menu" data-icon="burger"><svg><use href="#menu"></use></svg></button>
      </header>`;
    const outline = buildOutline(document);
    expect(outline.buttons).toEqual([
      { selector: '#search-btn', label: 'Search', header: true },
      { selector: '#menu', label: '', header: true },
    ]);
    expect(outline.links[0]).toMatchObject({ label: 'Basket', header: true });
  });
});

describe('the question prompt', () => {
  const search = pageOutline({ forms: [{ selector: '#f', fields: [outlineField('#q', 'Search', { search: true })], buttons: [] }] });

  it('adds the "top right" tip only when the outline has a header part, and has the pay and purpose rules', () => {
    const question = { question: 'Where do I sign in?', history: [] };
    expect(helperPrompt('question', search, question)).not.toContain(HEADER_TIP);
    const withHeader = pageOutline({ links: [{ selector: '#home', label: 'Home', host: 'example.org', header: true }] });
    expect(helperPrompt('question', withHeader, question)).toContain(HEADER_TIP);
    expect(TASK_INSTRUCTIONS.question).toContain('Only say where to look if the page outline shows it.');
    expect(TASK_INSTRUCTIONS.question).toContain('A link to donate or to support the website is not a way to pay.');
    expect(TASK_INSTRUCTIONS.question).toContain('If they ask what the page is for, leave "target" out.');
    expect(REWRITE_INSTRUCTIONS).toContain("Keep the same facts and the same target.\nDon't add new facts.");
  });
});

describe('a rewrite that changes the meaning', () => {
  const outline = pageOutline({
    forms: [{ selector: '#f', fields: [outlineField('#q', 'Search', { search: true })], buttons: [] }],
    links: [{ selector: '#give', label: 'Donate', host: 'example.org' }],
  });
  /** Grade above PLAIN_GRADE_MAX but within AI_GRADE_TOLERANCE. */
  const FIRST = { answer: 'Find information about pages using the "Search" box.', target: '#q', evidence: 'Search' };
  const stub = (rewritten: unknown): ModelProvider & { rewrite: ReturnType<typeof vi.fn> } => ({
    name: 'cloud',
    run: vi.fn(async () => FIRST),
    rewrite: vi.fn(async () => rewritten),
  });

  it('keeps the original when the rewrite moves the target', async () => {
    const cloud = stub({ answer: 'Press "Donate".', target: '#give', evidence: 'Donate' });
    expect(await runChain('question', outline, [cloud], Date.now() + 10_000)).toEqual({ answer: FIRST, provider: 'cloud', note: 'kept' });
    expect(cloud.rewrite).toHaveBeenCalledOnce();
  });

  it('keeps the original when the rewrite drops a quoted label, and uses one that keeps both', async () => {
    const dropped = { answer: 'Type in the box at the top.', target: '#q', evidence: 'Search' };
    expect(keepsMeaning(FIRST, dropped)).toBe(false);
    expect(await runChain('question', outline, [stub(dropped)], Date.now() + 10_000)).toMatchObject({ answer: FIRST, note: 'kept' });
    const same = { answer: 'Type in the "Search" box at the top.', target: '#q', evidence: 'Search' };
    expect(await runChain('question', outline, [stub(same)], Date.now() + 10_000)).toEqual({ answer: same, provider: 'cloud', note: 'simpler' });
  });
});

describe('the no-text~ expectation', () => {
  it('reads no-text~/…/ and is met only by an answer that does not match', () => {
    const { sites, skipped } = parseSites('https://www.gov.uk/apply-renew-passport | Where do I sign in? | no-text~/top right/i');
    expect(skipped).toEqual([]);
    const expectation = sites[0]?.expect.get('Where do I sign in?');
    expect(expectation).toEqual({ noText: /top right/i });
    expect(scoreAnswer('Where do I sign in?', "I can't find that on this page.", null, expectation)).toMatchObject({ met: 1, expected: 1 });
    expect(scoreAnswer('Where do I sign in?', 'Look at the top right of the page.', null, expectation)).toMatchObject({ met: 0, expected: 1 });
  });
});
