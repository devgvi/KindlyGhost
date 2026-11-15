// Checks the host harness and the generators in tests/property/support/governor.ts, which the
// Interruption_Governor property tests rely on.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decide } from '../../src/governor/decide.ts';
import { DISMISS_COOLDOWN_MS, ROLLING_HOUR_MS } from '../../src/shared/constants.ts';
import {
  HOUR,
  MINUTE,
  SECOND,
  T0,
  allowableDecideInput,
  isDecision,
  runHost,
  type DecisionEntry,
  type EventEntry,
  type HostEvent,
  type LogEntry,
  type Scenario,
} from '../property/support/governor.ts';

const allowedTimes = (log: LogEntry[]): number[] =>
  log.filter(isDecision).filter((entry) => entry.decision.allow).map((entry) => entry.input.now);

function scenario(events: HostEvent[], offerBudget = 2): Scenario {
  return { tabs: [{ window: 0, page: 0 }], settings: { offerBudget, quietMode: false }, events };
}

describe('allowableDecideInput', () => {
  it('only gives inputs that decide() allows', () => {
    fc.assert(
      fc.property(allowableDecideInput, (input) => {
        expect(decide(input)).toEqual({ allow: true });
      }),
    );
  });
});

describe('runHost', () => {
  it('plays offers, answers, the Offer_Budget, and a retry at retryAt', () => {
    const log = runHost(
      scenario([
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
        { after: SECOND, kind: 'respond', response: 'accept' },
        { after: SECOND, kind: 'close-bubble', tab: 0 },
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
        { after: SECOND, kind: 'respond', response: 'dismiss' },
        { after: SECOND, kind: 'navigate', tab: 0, page: 1 },
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
        { after: HOUR, kind: 'tick' },
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
      ]),
    );
    expect(allowedTimes(log)).toEqual([T0 + SECOND, T0 + 4 * SECOND, T0 + 8 * SECOND + HOUR]);
    const decisions = log.filter(isDecision);
    // With two offers in the hour, the third Page waits for the first offer to leave it.
    const budget = decisions.find((entry) => !entry.decision.allow && entry.decision.reason === 'budget');
    expect(budget?.decision).toEqual({ allow: false, reason: 'budget', retryAt: T0 + SECOND + ROLLING_HOUR_MS });
    // The harness asks again at retryAt. By then the Rage_Click has expired.
    const retry = decisions.find((entry) => entry.input.now === T0 + SECOND + ROLLING_HOUR_MS);
    expect(retry?.decision).toEqual({ allow: false, reason: 'confidence' });
    // The Dismissal is recorded for the Page where it happened.
    expect(log.find((entry) => entry.type === 'event' && entry.recorded === 'dismissal')).toMatchObject({
      pageKey: 'https://www.gov.example/apply',
      now: T0 + 5 * SECOND,
    });
  });

  it('keeps the offer count across a restart, and loses the signals and the open offer', () => {
    const log = runHost(
      scenario([
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
        { after: SECOND, kind: 'restart' },
        { after: SECOND, kind: 'tick' },
        { after: SECOND, kind: 'signal', tab: 0, type: 'repeated-error', count: 1 },
        { after: SECOND, kind: 'respond', response: 'dismiss' },
      ]),
    );
    const decisions = log.filter(isDecision);
    expect(allowedTimes(log)).toEqual([T0 + SECOND, T0 + 4 * SECOND]);
    // After the restart, no Speech_Bubble is shown and no signal is left.
    expect(decisions.find((entry) => entry.input.now === T0 + 3 * SECOND)?.decision).toEqual({ allow: false, reason: 'confidence' });
    // The offer made before the restart still counts against the Offer_Budget of 2.
    expect(decisions.at(-1)?.decision).toEqual({ allow: false, reason: 'budget', retryAt: T0 + SECOND + ROLLING_HOUR_MS });
  });

  it('sets the clock back past a running cooldown, but never into one that has ended', () => {
    const offerThenDismiss: HostEvent[] = [
      { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 },
      { after: SECOND, kind: 'respond', response: 'dismiss' },
    ];
    const dismissedAt = T0 + 2 * SECOND;
    const clockAfterJump = (events: HostEvent[]): number | undefined =>
      runHost(scenario([...offerThenDismiss, ...events])).find(
        (entry): entry is EventEntry => entry.type === 'event' && entry.event.kind === 'clock-jump',
      )?.now;

    // One minute into the cooldown, the clock can go back a full hour.
    expect(clockAfterJump([{ after: MINUTE, kind: 'clock-jump', by: -HOUR }])).toBe(dismissedAt + MINUTE - HOUR);
    // Once the cooldown has ended, the clock stops at its end.
    expect(
      clockAfterJump([
        { after: 11 * MINUTE, kind: 'tick' },
        { after: SECOND, kind: 'clock-jump', by: -HOUR },
      ]),
    ).toBe(dismissedAt + DISMISS_COOLDOWN_MS);
  });

  it('denies every tab while one tab shows a Speech_Bubble, and allows only a Visible_Page', () => {
    const log = runHost({
      tabs: [
        { window: 0, page: 0 },
        { window: 0, page: 2 },
        { window: 1, page: 3 },
      ],
      settings: { offerBudget: 3, quietMode: false },
      events: [
        { after: SECOND, kind: 'scam-warning', tab: 2 },                         // on tab 3
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 }, // tabs 2 and 3 are visible: on tab 2
        { after: SECOND, kind: 'close-bubble', tab: 0 },                         // the warning on tab 3
        { after: SECOND, kind: 'respond', response: 'dismiss' },                 // the offer on tab 2
        { after: SECOND, kind: 'focus', tab: 0 },                                // tab 1 comes to the front of window 0
        { after: SECOND, kind: 'signal', tab: 0, type: 'rage-click', count: 1 }, // tabs 1 and 3 are visible: on tab 1
      ],
    });
    const decisionsAt = (now: number): unknown[] =>
      log.filter(isDecision).filter((entry) => entry.input.now === now).map((entry: DecisionEntry) => entry.decision);
    // Tab 1 is behind tab 2 in window 0, and the warning on tab 3 holds back every tab.
    expect(decisionsAt(T0 + 2 * SECOND)).toEqual([
      { allow: false, reason: 'hidden' },
      { allow: false, reason: 'bubble' },
      { allow: false, reason: 'bubble' },
    ]);
    // Once the warning is closed, tab 2 gets the offer, which then holds back tab 3.
    expect(decisionsAt(T0 + 3 * SECOND)).toEqual([
      { allow: false, reason: 'hidden' },
      { allow: true },
      { allow: false, reason: 'bubble' },
    ]);
    // After the Dismissal, tab 2's Page is in its cooldown.
    expect(decisionsAt(T0 + 4 * SECOND)).toEqual([
      { allow: false, reason: 'hidden' },
      { allow: false, reason: 'cooldown', retryAt: T0 + 4 * SECOND + 10 * 60 * SECOND },
      { allow: false, reason: 'confidence' },
    ]);
    // When the User switches to tab 1, it becomes a Visible_Page, and its own signal gives it an offer.
    expect(allowedTimes(log)).toEqual([T0 + 3 * SECOND, T0 + 6 * SECOND]);
  });
});
