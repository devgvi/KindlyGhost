// @vitest-environment jsdom
// Checks the recorded "stuck" sessions in tests/sessions/ (design.md "Recorded "stuck"
// sessions"), so a broken file fails here in a moment instead of in the long replays of
// tests/e2e/sessions.spec.ts: each file follows the format, keeps key presses as counts and
// never as text, and names elements that exist on its fixture page. Criteria: 1.6, 16.9.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXTURES_DIR } from '../support/fixture-server.ts';
import { loadSessions, parseSession } from '../support/sessions.ts';

const SESSIONS = loadSessions();

/** A valid session file's JSON, for the checks that change one part of it. */
function validSession(): Record<string, unknown> {
  return {
    title: 'A person gets stuck',
    page: 'shop-checkout.html',
    steps: [
      { do: 'pause', ms: 1000, note: 'Reads the page' },
      { do: 'click', target: '#email' },
      { do: 'keys', target: '#email', count: 3 },
      { do: 'click', target: '#place-order', times: 3, everyMs: 300 },
      { do: 'submit', target: '#email' },
    ],
    signals: { hesitation: 0, 'rage-click': 1, 'repeated-error': 0, 'abandoned-form': 0 },
  };
}

describe('the session files', () => {
  it('cover the three real-world flows, and between them every Struggle_Signal type', () => {
    expect(SESSIONS.map(({ session }) => session.page)).toEqual([
      'cookie-login.html',
      'government-form.html',
      'shop-checkout.html',
    ]);
    for (const type of ['hesitation', 'rage-click', 'repeated-error', 'abandoned-form'] as const) {
      expect(SESSIONS.some(({ session }) => session.signals[type] > 0), type).toBe(true);
    }
  });

  it.each(SESSIONS)('$file names only elements that exist once on its page', ({ session }) => {
    const html = readFileSync(join(FIXTURES_DIR, session.page), 'utf8');
    const page = new DOMParser().parseFromString(html, 'text/html');
    for (const step of session.steps) {
      if (step.do !== 'pause') expect(page.querySelectorAll(step.target), step.target).toHaveLength(1);
    }
  });
});

describe('parseSession()', () => {
  it('reads a valid session, with one press and no gap for a click without times', () => {
    const session = parseSession(validSession(), 'valid.json');
    expect(session.steps[1]).toEqual({ do: 'click', target: '#email', times: 1, everyMs: 0 });
    expect(session.steps[3]).toEqual({ do: 'click', target: '#place-order', times: 3, everyMs: 300 });
  });

  it.each([
    ['a key step that holds the typed text', { do: 'keys', target: '#email', count: 3, text: 'abc' }],
    ['a key step that names the keys', { do: 'keys', target: '#email', count: 3, keys: ['a', 'b', 'c'] }],
    ['a key count that is not a whole number', { do: 'keys', target: '#email', count: 2.5 }],
    ['presses with no time between them', { do: 'click', target: '#email', times: 3 }],
    ['a step with no target', { do: 'submit' }],
    ['a step of an unknown kind', { do: 'type', target: '#email' }],
  ])('rejects %s', (_name, step) => {
    const raw = validSession();
    raw.steps = [step];
    expect(() => parseSession(raw, 'bad.json')).toThrow(/bad\.json step 1/);
  });

  it('rejects a page outside tests/fixtures/ and a missing signal type', () => {
    expect(() => parseSession({ ...validSession(), page: '../e2e/fixtures.ts' }, 'bad.json')).toThrow(/"page"/);
    const signals = { 'rage-click': 1, 'repeated-error': 0, 'abandoned-form': 0 };
    expect(() => parseSession({ ...validSession(), signals }, 'bad.json')).toThrow(/"hesitation"/);
  });
});
