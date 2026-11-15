// Checks the stored Governor_State updates and the record parser (design.md "Interruption_Governor").
// Criteria: 1.10, 2.6, 3.1, 3.7, 3.13.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decide } from '../../src/governor/decide.ts';
import {
  emptyRecord,
  parseGovernorRecord,
  pruneRecord,
  recordDismissal,
  recordOffer,
  recordSummon,
} from '../../src/governor/state.ts';
import { DISMISS_COOLDOWN_MS, ROLLING_HOUR_MS, SIGNAL_LIFETIME_MS, SIGNAL_WEIGHTS } from '../../src/shared/constants.ts';
import type { GovernorRecord, SignalType, StruggleSignal } from '../../src/shared/types.ts';

const NOW = Date.UTC(2026, 10, 13, 12, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PAGE = 'https://example.com/apply';
const OTHER_PAGE = 'https://example.com/help';
const SIGNAL_TYPES: SignalType[] = ['hesitation', 'rage-click', 'repeated-error', 'abandoned-form'];

function signal(type: SignalType, time: number, pageKey = PAGE): StruggleSignal {
  return { type, pageKey, time, weight: SIGNAL_WEIGHTS[type] };
}

/** decide() on a Visible_Page with no Speech_Bubble, no typing, and Quiet_Mode off. */
function decideWith(record: GovernorRecord, signals: StruggleSignal[], now: number, offerBudget = 3, pageKey = PAGE) {
  return decide({
    pageKey,
    signals,
    state: { ...record, activeTyping: false },
    settings: { offerBudget, quietMode: false },
    visible: true,
    speechBubbleShown: false,
    now,
  });
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe('parseGovernorRecord (3.13)', () => {
  const valid = { offerTimes: [NOW - MINUTE], dismissedAt: { [PAGE]: NOW - 2 * MINUTE }, resetAt: { [OTHER_PAGE]: NOW } };

  it('reads a missing record as an empty one, as before the first offer', () => {
    expect(parseGovernorRecord(undefined)).toEqual(emptyRecord());
  });

  it('reads a valid record as a copy without unknown keys', () => {
    const parsed = parseGovernorRecord({ ...valid, futureKey: 'kept by a newer version' });
    expect(parsed).toEqual(valid);
    parsed?.offerTimes.push(NOW);
    expect(valid.offerTimes).toEqual([NOW - MINUTE]);
  });

  it('keeps times later than now, which decide() still counts', () => {
    const future = { offerTimes: [NOW + HOUR], dismissedAt: { [PAGE]: NOW + HOUR }, resetAt: {} };
    expect(parseGovernorRecord(future)).toEqual(future);
  });

  const withGap: number[] = [];
  withGap[2] = NOW;

  it.each([
    ['null', null],
    ['a string', 'governor'],
    ['a number', 42],
    ['a list', []],
    ['an empty object', {}],
    ['a record without offerTimes', { dismissedAt: {}, resetAt: {} }],
    ['a record without dismissedAt', { offerTimes: [], resetAt: {} }],
    ['a record without resetAt', { offerTimes: [], dismissedAt: {} }],
    ['offerTimes that is not a list', { ...valid, offerTimes: { 0: NOW } }],
    ['an offer time that is a string', { ...valid, offerTimes: [String(NOW)] }],
    ['an offer time that is null, as JSON stores NaN', { ...valid, offerTimes: [null] }],
    ['an offer time that is NaN', { ...valid, offerTimes: [Number.NaN] }],
    ['an offer time that is Infinity', { ...valid, offerTimes: [Number.POSITIVE_INFINITY] }],
    ['a list of offer times with a gap', { ...valid, offerTimes: withGap }],
    ['dismissedAt that is a list', { ...valid, dismissedAt: [NOW] }],
    ['dismissedAt that is null', { ...valid, dismissedAt: null }],
    ['a Dismissal time that is a string', { ...valid, dismissedAt: { [PAGE]: 'soon' } }],
    ['a reset time that is NaN', { ...valid, resetAt: { [PAGE]: Number.NaN } }],
  ])('reads %s as null', (_, raw) => {
    expect(parseGovernorRecord(raw)).toBeNull();
  });

  it('reads fields that come from a prototype as missing', () => {
    expect(parseGovernorRecord(Object.create(valid) as unknown)).toBeNull();
  });
});

describe('recordOffer, recordSummon, and recordDismissal', () => {
  it('recordOffer adds the offer time and resets the Page (1.10, 3.1)', () => {
    expect(recordOffer(emptyRecord(), PAGE, NOW)).toEqual({ offerTimes: [NOW], dismissedAt: {}, resetAt: { [PAGE]: NOW } });
  });

  it('recordOffer keeps the offers made on other Pages, which count against the same budget', () => {
    const record = recordOffer(recordOffer(emptyRecord(), OTHER_PAGE, NOW - MINUTE), PAGE, NOW);
    expect(record).toEqual({ offerTimes: [NOW - MINUTE, NOW], dismissedAt: {}, resetAt: { [OTHER_PAGE]: NOW - MINUTE, [PAGE]: NOW } });
  });

  it('recordSummon resets the Page and adds nothing to the offer times (3.7)', () => {
    const record = recordSummon({ offerTimes: [NOW - MINUTE], dismissedAt: {}, resetAt: {} }, PAGE, NOW);
    expect(record).toEqual({ offerTimes: [NOW - MINUTE], dismissedAt: {}, resetAt: { [PAGE]: NOW } });
  });

  it('recordDismissal sets the Dismissal time for the Page only (2.6)', () => {
    expect(recordDismissal(emptyRecord(), PAGE, NOW)).toEqual({ offerTimes: [], dismissedAt: { [PAGE]: NOW }, resetAt: {} });
  });

  it('keeps the later stored time after the clock is set back, so no limit ends early', () => {
    const later = NOW + 30 * MINUTE;
    const record: GovernorRecord = { offerTimes: [later], dismissedAt: { [PAGE]: later }, resetAt: { [PAGE]: later } };
    expect(recordDismissal(record, PAGE, NOW).dismissedAt).toEqual({ [PAGE]: later });
    expect(recordSummon(record, PAGE, NOW).resetAt).toEqual({ [PAGE]: later });
    expect(recordOffer(record, PAGE, NOW)).toEqual({ offerTimes: [later, NOW], dismissedAt: { [PAGE]: later }, resetAt: { [PAGE]: later } });
  });

  it('prunes old times with each update', () => {
    const old: GovernorRecord = {
      offerTimes: [NOW - 2 * HOUR],
      dismissedAt: { [OTHER_PAGE]: NOW - HOUR },
      resetAt: { [OTHER_PAGE]: NOW - HOUR },
    };
    expect(recordSummon(old, PAGE, NOW)).toEqual({ offerTimes: [], dismissedAt: {}, resetAt: { [PAGE]: NOW } });
  });

  it('changes nothing in the record it is given', () => {
    const record = deepFreeze<GovernorRecord>({ offerTimes: [NOW - MINUTE], dismissedAt: { [PAGE]: NOW - MINUTE }, resetAt: {} });
    const copy = structuredClone(record);
    recordOffer(record, PAGE, NOW);
    recordSummon(record, PAGE, NOW);
    recordDismissal(record, PAGE, NOW);
    expect(record).toEqual(copy);
  });
});

describe('pruneRecord', () => {
  it('drops an offer exactly an hour old, and keeps one 1 ms younger and one later than now', () => {
    const record: GovernorRecord = { offerTimes: [NOW - ROLLING_HOUR_MS, NOW - ROLLING_HOUR_MS + 1, NOW + MINUTE], dismissedAt: {}, resetAt: {} };
    expect(pruneRecord(record, NOW).offerTimes).toEqual([NOW - ROLLING_HOUR_MS + 1, NOW + MINUTE]);
  });

  it.each([
    ['dismissedAt', DISMISS_COOLDOWN_MS],
    ['resetAt', SIGNAL_LIFETIME_MS],
  ] as const)('drops a %s time at its limit, and keeps one 1 ms younger and one later than now', (field, limit) => {
    const times = { a: NOW - limit, b: NOW - limit + 1, c: NOW + MINUTE };
    const record: GovernorRecord = { ...emptyRecord(), [field]: times };
    expect(pruneRecord(record, NOW)[field]).toEqual({ b: NOW - limit + 1, c: NOW + MINUTE });
  });

  it('never changes a decision, at the time of pruning or later', () => {
    const time = fc.integer({ min: NOW - 3 * HOUR, max: NOW + 3 * HOUR });
    const pageKey = fc.constantFrom(PAGE, OTHER_PAGE);
    const timesByPage = fc.dictionary(pageKey, time);
    const record = fc.record({ offerTimes: fc.array(time, { maxLength: 12 }), dismissedAt: timesByPage, resetAt: timesByPage });
    const signals = fc.array(
      fc.record({ type: fc.constantFrom(...SIGNAL_TYPES), pageKey, time }).map((s) => signal(s.type, s.time, s.pageKey)),
      { maxLength: 8 },
    );
    fc.assert(
      fc.property(record, signals, pageKey, fc.integer({ min: 0, max: 10 }), time, fc.nat(2 * HOUR), (stored, sigs, page, budget, now, wait) => {
        const pruned = pruneRecord(stored, now);
        for (const when of [now, now + wait]) {
          expect(decideWith(pruned, sigs, when, budget, page)).toEqual(decideWith(stored, sigs, when, budget, page));
        }
      }),
    );
  });
});

describe('with decide()', () => {
  it('counts an offer on another Page against the Offer_Budget (3.1)', () => {
    const record = recordOffer(emptyRecord(), OTHER_PAGE, NOW - MINUTE);
    expect(decideWith(record, [signal('rage-click', NOW - 1)], NOW, 1)).toMatchObject({ allow: false, reason: 'budget' });
  });

  it("makes the Page's earlier signals stop counting after an offer or a Summon (1.10)", () => {
    for (const update of [recordOffer, recordSummon]) {
      const record = update(emptyRecord(), PAGE, NOW - MINUTE);
      expect(decideWith(record, [signal('rage-click', NOW - 2 * MINUTE)], NOW)).toMatchObject({ reason: 'confidence' });
      expect(decideWith(record, [signal('rage-click', NOW - 1)], NOW)).not.toHaveProperty('reason', 'confidence');
    }
  });

  it('holds back offers on a dismissed Page for 10 minutes, also after the record is stored and read again (2.6)', () => {
    const stored: unknown = JSON.parse(JSON.stringify(recordDismissal(emptyRecord(), PAGE, NOW)));
    const record = parseGovernorRecord(stored);
    if (!record) throw new Error('The stored record should be readable');
    const at = (now: number) => decideWith(record, [signal('rage-click', now - 1)], now);
    expect(at(NOW + DISMISS_COOLDOWN_MS - 1)).toMatchObject({ allow: false, reason: 'cooldown' });
    expect(at(NOW + DISMISS_COOLDOWN_MS)).toEqual({ allow: true });
  });
});
