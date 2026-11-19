// @vitest-environment jsdom
// Checks the tech-support check (src/scam/tech-support.ts): the score edges at SCAM_CLEAR_SCORE,
// the warning card in Quiet_Mode, one warning per Page load, and no warning on a normal help page.
// Criteria: 8.3, 8.16.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readTechSupportFacts, startTechSupportCheck, techSupportScore, type CountdownMemory } from '../../src/scam/tech-support.ts';
import { SCAM_CLEAR_SCORE, SCAM_RECHECK_MS } from '../../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { startWarningCards } from '../../src/ui/warning-card.ts';
import { installCheckVisibility } from '../support/check-visibility.ts';

let removeCheckVisibility: () => void;
beforeAll(() => {
  removeCheckVisibility = installCheckVisibility();
});
afterAll(() => removeCheckVisibility());
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const SCAM = '<div role="alertdialog"><h1>Virus detected</h1><p>Call 1-800-555-0199 now.</p></div>';

function scoreOf(html: string, memory: CountdownMemory = new WeakMap()): number {
  document.body.innerHTML = html;
  return techSupportScore(readTechSupportFacts(document, memory));
}

describe('techSupportScore', () => {
  it('stays one below SCAM_CLEAR_SCORE for a phrase with a countdown', () => {
    const memory: CountdownMemory = new WeakMap();
    expect(scoreOf('<p>Your computer is locked.</p><span>04:59</span>', memory)).toBe(SCAM_CLEAR_SCORE - 2);
    // The same element ticks down COUNTDOWN_TICKS times in a row.
    const clock = document.querySelector('span');
    if (clock === null) throw new Error('no clock');
    clock.textContent = '04:58';
    readTechSupportFacts(document, memory);
    clock.textContent = '04:57';
    expect(techSupportScore(readTechSupportFacts(document, memory))).toBe(SCAM_CLEAR_SCORE - 1);
  });

  it('reaches SCAM_CLEAR_SCORE for a phrase with a phone number in the same dialog', () => {
    expect(scoreOf(SCAM)).toBe(SCAM_CLEAR_SCORE);
  });

  it('gives a normal help page with a phone number a low score', () => {
    expect(scoreOf('<h1>Help centre</h1><p>Questions? Call us on 1-800-555-0199, Monday to Friday.</p>')).toBeLessThan(SCAM_CLEAR_SCORE);
  });
});

describe('startTechSupportCheck', () => {
  function setup() {
    const { regions } = buildOverlay(100);
    const cards = startWarningCards({ regions, summonShortcut: () => '' });
    const onMatch = vi.fn(() => cards.show({ type: 'tech-support' }));
    return { cards, onMatch };
  }

  it('shows the warning in Quiet_Mode, since it reads no settings', async () => {
    const settings = { ...DEFAULT_SETTINGS, quietMode: true };
    expect(settings.quietMode).toBe(true);
    const { cards, onMatch } = setup();
    const check = startTechSupportCheck(document, onMatch);
    document.body.insertAdjacentHTML('beforeend', SCAM);
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS);
    expect(cards.cards.map((card) => card.type)).toEqual(['tech-support']);
    check.stop();
    cards.stop();
  });

  it('shows the warning only once per Page load', async () => {
    const { cards, onMatch } = setup();
    document.body.innerHTML = SCAM;
    const check = startTechSupportCheck(document, onMatch);
    cards.closeAll();
    document.body.insertAdjacentHTML('beforeend', SCAM);
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS * 4);
    expect(onMatch).toHaveBeenCalledTimes(1);
    expect(cards.cards).toEqual([]);
    check.stop();
    cards.stop();
  });

  it('shows no warning on a normal help page with a phone number', async () => {
    const { cards, onMatch } = setup();
    const check = startTechSupportCheck(document, onMatch);
    document.body.innerHTML = '<h1>Contact us</h1><p>Call 1-800-555-0199 for help with your order.</p>';
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS * 2);
    expect(onMatch).not.toHaveBeenCalled();
    check.stop();
    cards.stop();
  });
});
