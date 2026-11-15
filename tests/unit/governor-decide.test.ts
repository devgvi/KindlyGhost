// Checks each Interruption_Governor rule and their order (design.md "Interruption_Governor").
// Criteria: 1.7 to 1.10, 2.6, 3.1, 3.4, 3.5, 3.7 to 3.9, 3.11, 3.13.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decide, struggleConfidence } from '../../src/governor/decide.ts';
import {
  CONFIDENCE_THRESHOLD,
  DISMISS_COOLDOWN_MS,
  ROLLING_HOUR_MS,
  SIGNAL_LIFETIME_MS,
  SIGNAL_WEIGHTS,
} from '../../src/shared/constants.ts';
import type { DecideInput, DenyReason, GovernorState, SignalType, StruggleSignal } from '../../src/shared/types.ts';

const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
const MINUTE = 60_000;
const PAGE = 'https://example.com/apply';
const OTHER_PAGE = 'https://example.com/help';

function signal(type: SignalType, time: number, pageKey = PAGE): StruggleSignal {
  return { type, pageKey, time, weight: SIGNAL_WEIGHTS[type] };
}

/** An input that every rule passes: a Rage_Click a minute ago on a Visible_Page with no history. */
function allowed(overrides: Partial<DecideInput> = {}, state: Partial<GovernorState> = {}): DecideInput {
  return {
    pageKey: PAGE,
    signals: [signal('rage-click', NOW - MINUTE)],
    state: { offerTimes: [], dismissedAt: {}, resetAt: {}, activeTyping: false, ...state },
    settings: { offerBudget: 3, quietMode: false },
    visible: true,
    speechBubbleShown: false,
    now: NOW,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('rule order', () => {
  const ORDER: DenyReason[] = ['unreadable', 'quiet', 'typing', 'hidden', 'bubble', 'budget', 'cooldown', 'confidence'];

  /** An input in which the condition of each named rule holds, and no other. */
  function inputWhere(on: ReadonlySet<DenyReason>): DecideInput {
    return {
      pageKey: PAGE,
      // One Hesitation sits at the threshold, and a second one lifts the Page above it.
      signals: on.has('confidence')
        ? [signal('hesitation', NOW - MINUTE)]
        : [signal('hesitation', NOW - 2 * MINUTE), signal('hesitation', NOW - MINUTE)],
      state: on.has('unreadable')
        ? null
        : {
            offerTimes: on.has('budget') ? [NOW - MINUTE] : [],
            dismissedAt: on.has('cooldown') ? { [PAGE]: NOW - MINUTE } : {},
            resetAt: {},
            activeTyping: on.has('typing'),
          },
      settings: { offerBudget: 1, quietMode: on.has('quiet') },
      visible: !on.has('hidden'),
      speechBubbleShown: on.has('bubble'),
      now: NOW,
    };
  }

  it.each(ORDER)('denies with %s when its rule is the first that matches, even when every later rule matches too', (reason) => {
    const on = new Set(ORDER.slice(ORDER.indexOf(reason)));
    expect(decide(inputWhere(on))).toMatchObject({ allow: false, reason });
  });

  it('allows the offer when no rule matches (1.9)', () => {
    expect(decide(inputWhere(new Set()))).toEqual({ allow: true });
  });
});

describe('unreadable, quiet, typing, hidden, and bubble', () => {
  it.each([
    ['the Governor_State', { state: null }],
    ['the settings', { settings: null }],
  ])('denies with unreadable when %s cannot be read (3.13)', (_, overrides) => {
    expect(decide(allowed(overrides))).toEqual({ allow: false, reason: 'unreadable' });
  });

  it('denies with quiet while Quiet_Mode is on (3.5)', () => {
    expect(decide(allowed({ settings: { offerBudget: 3, quietMode: true } }))).toEqual({ allow: false, reason: 'quiet' });
  });

  it('denies with typing while the User is typing (3.4)', () => {
    expect(decide(allowed({}, { activeTyping: true }))).toEqual({ allow: false, reason: 'typing' });
  });

  it('denies with hidden when the Page is not a Visible_Page (3.8)', () => {
    expect(decide(allowed({ visible: false }))).toEqual({ allow: false, reason: 'hidden' });
  });

  it('denies with bubble while a Speech_Bubble is shown on any Page (3.9)', () => {
    expect(decide(allowed({ speechBubbleShown: true }))).toEqual({ allow: false, reason: 'bubble' });
  });
});

describe('budget (3.1, 3.7)', () => {
  const threeOffers = [NOW - 50 * MINUTE, NOW - 30 * MINUTE, NOW - 10 * MINUTE];

  it('allows while fewer offers than the Offer_Budget were made in the last hour', () => {
    expect(decide(allowed({}, { offerTimes: threeOffers.slice(1) }))).toEqual({ allow: true });
  });

  it('denies when the Offer_Budget is used up, with retryAt when the oldest offer leaves the hour', () => {
    expect(decide(allowed({}, { offerTimes: threeOffers }))).toEqual({
      allow: false,
      reason: 'budget',
      retryAt: NOW - 50 * MINUTE + ROLLING_HOUR_MS,
    });
  });

  it('allows again at retryAt, and not 1 ms before', () => {
    const at = (now: number) =>
      decide(allowed({ now, signals: [signal('rage-click', now - MINUTE)] }, { offerTimes: threeOffers }));
    expect(at(NOW + 10 * MINUTE - 1)).toMatchObject({ allow: false, reason: 'budget' });
    expect(at(NOW + 10 * MINUTE)).toEqual({ allow: true });
  });

  it('counts an offer made 1 ms less than an hour ago, but not one made exactly an hour ago', () => {
    const offerTimes = (oldest: number) => [oldest, NOW - 30 * MINUTE, NOW - 10 * MINUTE];
    expect(decide(allowed({}, { offerTimes: offerTimes(NOW - ROLLING_HOUR_MS + 1) }))).toMatchObject({ reason: 'budget' });
    expect(decide(allowed({}, { offerTimes: offerTimes(NOW - ROLLING_HOUR_MS) }))).toEqual({ allow: true });
  });

  it('waits for enough offers to leave the hour after the Offer_Budget is lowered, in any stored order', () => {
    const fiveOffers = [NOW - 20 * MINUTE, NOW - 50 * MINUTE, NOW - 10 * MINUTE, NOW - 40 * MINUTE, NOW - 30 * MINUTE];
    const decision = decide(allowed({ settings: { offerBudget: 3, quietMode: false } }, { offerTimes: fiveOffers }));
    // After the offers 50, 40, and 30 minutes old leave the hour, two are left, below the budget of 3.
    expect(decision).toEqual({ allow: false, reason: 'budget', retryAt: NOW - 30 * MINUTE + ROLLING_HOUR_MS });
  });

  it('never allows an offer with an Offer_Budget of 0, and gives no retryAt', () => {
    const decision = decide(allowed({ settings: { offerBudget: 0, quietMode: false } }));
    expect(decision).toStrictEqual({ allow: false, reason: 'budget' });
  });

  it('counts offer times later than now after the clock is set back, so no budget is freed', () => {
    const future = [NOW + 2 * 60 * MINUTE, NOW + 2 * 60 * MINUTE + MINUTE, NOW + 2 * 60 * MINUTE + 2 * MINUTE];
    expect(decide(allowed({}, { offerTimes: future }))).toEqual({
      allow: false,
      reason: 'budget',
      retryAt: NOW + 2 * 60 * MINUTE + ROLLING_HOUR_MS,
    });
  });

  it('fails closed when the Offer_Budget is not a number', () => {
    expect(decide(allowed({ settings: { offerBudget: Number.NaN, quietMode: false } }))).toStrictEqual({
      allow: false,
      reason: 'budget',
    });
  });
});

describe('cooldown (2.6)', () => {
  it('denies for 10 minutes after a Dismissal on the Page, with retryAt when the cooldown ends', () => {
    const dismissedAt = NOW - 4 * MINUTE;
    expect(decide(allowed({}, { dismissedAt: { [PAGE]: dismissedAt } }))).toEqual({
      allow: false,
      reason: 'cooldown',
      retryAt: dismissedAt + DISMISS_COOLDOWN_MS,
    });
  });

  it('allows again at retryAt, and not 1 ms before', () => {
    const at = (dismissedAt: number) => decide(allowed({}, { dismissedAt: { [PAGE]: dismissedAt } }));
    expect(at(NOW - DISMISS_COOLDOWN_MS + 1)).toMatchObject({ allow: false, reason: 'cooldown' });
    expect(at(NOW - DISMISS_COOLDOWN_MS)).toEqual({ allow: true });
  });

  it('ignores a Dismissal on another Page', () => {
    expect(decide(allowed({}, { dismissedAt: { [OTHER_PAGE]: NOW - MINUTE } }))).toEqual({ allow: true });
  });

  it('counts a Dismissal later than now after the clock is set back, so the cooldown does not end early', () => {
    const dismissedAt = NOW + 30 * MINUTE;
    expect(decide(allowed({}, { dismissedAt: { [PAGE]: dismissedAt } }))).toEqual({
      allow: false,
      reason: 'cooldown',
      retryAt: dismissedAt + DISMISS_COOLDOWN_MS,
    });
  });
});

describe('confidence (1.7 to 1.10)', () => {
  it('denies while one Hesitation alone sits at the Confidence_Threshold (1.8)', () => {
    expect(SIGNAL_WEIGHTS.hesitation).toBe(CONFIDENCE_THRESHOLD);
    expect(decide(allowed({ signals: [signal('hesitation', NOW - MINUTE)] }))).toEqual({
      allow: false,
      reason: 'confidence',
    });
  });

  it.each([
    ['two Hesitations', [signal('hesitation', NOW - 2 * MINUTE), signal('hesitation', NOW - MINUTE)]],
    ['a Rage_Click', [signal('rage-click', NOW - MINUTE)]],
    ['a Repeated_Error', [signal('repeated-error', NOW - MINUTE)]],
    ['a Hesitation and an Abandoned_Form', [signal('hesitation', NOW - 2 * MINUTE), signal('abandoned-form', NOW - MINUTE)]],
  ])('allows above the threshold, after %s (1.9)', (_, signals) => {
    expect(decide(allowed({ signals }))).toEqual({ allow: true });
  });

  it('leaves out signals recorded up to the latest offer or Summon on the Page (1.10)', () => {
    const signals = [signal('rage-click', NOW - 5 * MINUTE), signal('hesitation', NOW - MINUTE)];
    expect(decide(allowed({ signals }, { resetAt: { [PAGE]: NOW - 5 * MINUTE } }))).toMatchObject({ reason: 'confidence' });
    expect(decide(allowed({ signals }, { resetAt: { [PAGE]: NOW - 5 * MINUTE - 1 } }))).toEqual({ allow: true });
  });

  it('ignores the latest offer or Summon on another Page', () => {
    expect(decide(allowed({}, { resetAt: { [OTHER_PAGE]: NOW } }))).toEqual({ allow: true });
  });

  it('fails closed when a weight is not a number', () => {
    const broken = { ...signal('rage-click', NOW - MINUTE), weight: Number.NaN };
    expect(decide(allowed({ signals: [broken] }))).toEqual({ allow: false, reason: 'confidence' });
  });
});

describe('struggleConfidence (1.7, 1.10)', () => {
  const none = Number.NEGATIVE_INFINITY;

  it("adds up the weights of the Page's signals", () => {
    const signals = [
      signal('rage-click', NOW - 3 * MINUTE),
      signal('repeated-error', NOW - 2 * MINUTE),
      signal('hesitation', NOW - MINUTE),
      signal('abandoned-form', NOW),
    ];
    expect(struggleConfidence(signals, PAGE, none, NOW)).toBe(6);
  });

  it("leaves out other Pages' signals", () => {
    expect(struggleConfidence([signal('rage-click', NOW - MINUTE, OTHER_PAGE)], PAGE, none, NOW)).toBe(0);
  });

  it('leaves out a signal at resetAt, and counts one 1 ms after it', () => {
    const resetAt = NOW - 5 * MINUTE;
    expect(struggleConfidence([signal('rage-click', resetAt)], PAGE, resetAt, NOW)).toBe(0);
    expect(struggleConfidence([signal('rage-click', resetAt + 1)], PAGE, resetAt, NOW)).toBe(2);
  });

  it('leaves out a signal exactly SIGNAL_LIFETIME_MS old, and counts one 1 ms younger', () => {
    expect(struggleConfidence([signal('rage-click', NOW - SIGNAL_LIFETIME_MS)], PAGE, none, NOW)).toBe(0);
    expect(struggleConfidence([signal('rage-click', NOW - SIGNAL_LIFETIME_MS + 1)], PAGE, none, NOW)).toBe(2);
  });

  it('leaves out a signal later than now', () => {
    expect(struggleConfidence([signal('rage-click', NOW + 1)], PAGE, none, NOW)).toBe(0);
  });
});

describe('purity (3.11)', () => {
  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
      for (const child of Object.values(value)) deepFreeze(child);
      Object.freeze(value);
    }
    return value;
  }

  it('reads no clock, changes nothing in its input, and gives the same decision each time', () => {
    const clock = vi.spyOn(Date, 'now');
    const input = deepFreeze(
      allowed({}, { offerTimes: [NOW - 10 * MINUTE, NOW - 50 * MINUTE, NOW - 30 * MINUTE], dismissedAt: { [OTHER_PAGE]: NOW } }),
    );
    const copy = structuredClone(input);
    const first = decide(input);
    expect(decide(input)).toEqual(first);
    expect(decide(copy)).toEqual(first);
    expect(input).toEqual(copy);
    expect(clock).not.toHaveBeenCalled();
  });
});
