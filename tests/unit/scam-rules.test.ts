// @vitest-environment jsdom
// Checks the three rule-based scam warnings of task 27.8: the payment rule, the one-time-code
// rule, and the pressure rule fire on scam wording and stay quiet on a shop, a normal checkout,
// and a bank page where the reader types a code. Also checks the wiring: one card each per Page
// load, at most 2 at once, and the fixed sentences for "Is this safe?".
// Criteria: 11.2, 11.4, 11.5, 11.9, 11.10, 8.16.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { knownSignOf, MAX_RULE_CARDS, readRuleFindings, startRuleWarnings, type RuleFinding } from '../../src/scam/rules.ts';
import { oneTimeCode } from '../../src/scam/stretch/one-time-code.ts';
import { pressureLanguage } from '../../src/scam/stretch/pressure-language.ts';
import { scamPayment } from '../../src/scam/stretch/scam-payment.ts';
import { SCAM_RECHECK_MS } from '../../src/shared/constants.ts';
import { noAiSafety } from '../../src/helper/safety.ts';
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

const GIFT_CARD_SCAM = 'Your account has been suspended. To restore it you must buy $500 in gift cards today and read the codes to our agent.';
const NO_PRESSURE = { credentialField: false, paymentFired: false };

describe('scamPayment', () => {
  it('fires for gift cards with a payment word and a threat, and names the method', () => {
    expect(scamPayment(GIFT_CARD_SCAM)).toEqual({ fired: true, detail: 'gift cards' });
  });

  it('names cryptocurrency and a wire transfer', () => {
    expect(scamPayment('Send Bitcoin within 24 hours or legal action follows.')).toEqual({ fired: true, detail: 'cryptocurrency' });
    expect(scamPayment('Pay by wire transfer immediately.')).toEqual({ fired: true, detail: 'a wire transfer' });
  });

  it('stays quiet for a plain shop that sells gift cards', () => {
    expect(scamPayment('Gift cards. Buy a gift card for a friend. Choose an amount and pay at the checkout.').fired).toBe(false);
  });

  it('stays quiet for a threat with no payment method', () => {
    expect(scamPayment('Your account has been suspended. Pay your bill immediately.').fired).toBe(false);
  });
});

describe('oneTimeCode', () => {
  it.each(['Please read us the code.', 'Tell the agent your PIN.', 'Send us the code we texted you.', 'Read the codes to our agent.'])('fires for "%s"', (text) => {
    expect(oneTimeCode(text).fired).toBe(true);
  });

  it('stays quiet when the reader types the code into the page', () => {
    expect(oneTimeCode('We sent a code to your phone. Enter the code below to sign in.').fired).toBe(false);
  });

  it('stays quiet when the same sentence says never to share it', () => {
    expect(oneTimeCode('Never share this code. Do not give the code to anyone, even our staff.').fired).toBe(false);
    expect(oneTimeCode("Don't share your PIN with the caller.").fired).toBe(false);
  });
});

describe('pressureLanguage', () => {
  it('never fires alone', () => {
    expect(pressureLanguage('Act now! Final notice: claim your prize.', NO_PRESSURE).fired).toBe(false);
  });

  it('fires with a credential field or with the payment rule', () => {
    expect(pressureLanguage('Final notice. Account suspended.', { credentialField: true, paymentFired: false }).fired).toBe(true);
    expect(pressureLanguage("You've won! Act now.", { credentialField: false, paymentFired: true }).fired).toBe(true);
  });
});

describe('readRuleFindings', () => {
  const types = (): string[] => readRuleFindings(document).map((finding) => finding.type);

  it('finds the payment and code warnings on the gift-card scam page', () => {
    document.body.innerHTML = `<main><p>${GIFT_CARD_SCAM}</p></main>`;
    expect(types()).toEqual(['scam-payment', 'one-time-code', 'pressure-language']);
  });

  it('counts pressure words with a visible password field, and not with a hidden one', () => {
    document.body.innerHTML = '<p>Final notice: act now.</p><label>Password <input type="password"></label>';
    expect(types()).toEqual(['pressure-language']);
    document.body.innerHTML = '<p>Final notice: act now.</p><label>Password <input type="password" hidden></label>';
    expect(types()).toEqual([]);
  });

  it('finds nothing on a normal checkout or a bank code-entry page', () => {
    document.body.innerHTML = '<h1>Checkout</h1><p>Pay with card. Gift cards are sold in store.</p><label>Card number <input name="card"></label>';
    expect(types()).toEqual([]);
    document.body.innerHTML = '<p>Enter the code below. Never share this code. Our staff will never ask you for it.</p><input name="code">';
    expect(types()).toEqual([]);
  });

  it('feeds "Is this safe?" a fixed sentence for each rule, which noAiSafety lists', () => {
    document.body.innerHTML = `<p>${GIFT_CARD_SCAM}</p>`;
    const knownSigns = readRuleFindings(document).map(knownSignOf);
    expect(knownSigns).toEqual(['The page asks for payment by gift cards.', 'The page asks you to share a code.', 'The page pushes you to act fast.']);
    const report = noAiSafety({ host: 'example.org', lookalikeBrand: null, techSupportScore: 0, brandLoginMismatch: false, knownSigns });
    expect(report.signs.map((sign) => sign.sign)).toEqual(knownSigns);
  });
});

describe('startRuleWarnings', () => {
  /** The shown findings stand in for open cards, as cards.cards does, until `closeOne()` closes one. */
  function start(): { shown: RuleFinding[]; closeOne: () => void; recheck: () => void; stop: () => void } {
    const shown: RuleFinding[] = [];
    let closed = 0;
    const rules = startRuleWarnings(document, { show: (finding) => shown.push(finding), openCount: () => shown.length - closed });
    return { shown, closeOne: () => void (closed += 1), ...rules };
  }
  const append = (text: string): void => void document.body.append(Object.assign(document.createElement('p'), { textContent: text }));

  it('shows at most MAX_RULE_CARDS at once, in the order payment, code, pressure', () => {
    document.body.innerHTML = `<p>${GIFT_CARD_SCAM}</p>`;
    const { shown, stop } = start();
    expect(shown).toHaveLength(MAX_RULE_CARDS);
    expect(shown.map((finding) => finding.type)).toEqual(['scam-payment', 'one-time-code']);
    stop();
  });

  it('shows the third warning after a card closes, and never shows one twice', async () => {
    document.body.innerHTML = `<p>${GIFT_CARD_SCAM}</p>`;
    const { shown, closeOne, recheck, stop } = start();
    closeOne();
    recheck();
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS * 2);
    expect(shown.map((finding) => finding.type)).toEqual(['scam-payment', 'one-time-code', 'pressure-language']);
    closeOne();
    append('More text.');
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS * 2);
    expect(shown).toHaveLength(3);
    stop();
  });

  it('shows a warning that the Page adds later', async () => {
    document.body.innerHTML = '<p>Welcome.</p>';
    const { shown, stop } = start();
    expect(shown).toEqual([]);
    append('Please read us the code.');
    await vi.advanceTimersByTimeAsync(SCAM_RECHECK_MS * 2);
    expect(shown).toEqual([{ type: 'one-time-code' }]);
    stop();
  });
});
