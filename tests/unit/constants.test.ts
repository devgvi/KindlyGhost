// Checks the rules that design.md "Tunable values" sets for the constants' values.
// Criteria: 1.7 to 1.9, 8.3, 8.6, 8.8, 10.5, 13.2.
import { describe, expect, it } from 'vitest';
import {
  ABANDON_MS,
  ABANDON_RANGE_MS,
  AMBIGUOUS_FALLBACK_SCORE,
  CONFIDENCE_THRESHOLD,
  HESITATION_MS,
  HESITATION_RANGE_MS,
  PHONE_PATTERN,
  SCAM_AMBIGUOUS_SCORE,
  SCAM_CLEAR_SCORE,
  SIGNAL_WEIGHTS,
  TECH_SUPPORT_WEIGHTS,
  WARNING_HISTORY_MAX,
} from '../../src/shared/constants.ts';

describe('signal weights', () => {
  it('let one Hesitation, Rage_Click, or Repeated_Error cross the threshold', () => {
    expect(SIGNAL_WEIGHTS.hesitation).toBeGreaterThan(CONFIDENCE_THRESHOLD);
    expect(SIGNAL_WEIGHTS['rage-click']).toBeGreaterThan(CONFIDENCE_THRESHOLD);
    expect(SIGNAL_WEIGHTS['repeated-error']).toBeGreaterThan(CONFIDENCE_THRESHOLD);
  });

  it('keep one Abandoned_Form at the threshold, while two cross it', () => {
    expect(SIGNAL_WEIGHTS['abandoned-form']).toBeLessThanOrEqual(CONFIDENCE_THRESHOLD);
    expect(2 * SIGNAL_WEIGHTS['abandoned-form']).toBeGreaterThan(CONFIDENCE_THRESHOLD);
  });
});

describe('tech-support weights', () => {
  const { techPhrase, phone, fullscreen, countdown, unloadTrap } = TECH_SUPPORT_WEIGHTS;
  const inBand = (score: number): boolean => score >= SCAM_AMBIGUOUS_SCORE && score < SCAM_CLEAR_SCORE;

  it('make a phrase with a phone number a clear match', () => {
    expect(techPhrase + phone).toBeGreaterThanOrEqual(SCAM_CLEAR_SCORE);
  });

  it('put a phrase alone, or a phone number with one other fact, in the Ambiguous_Case band', () => {
    expect(inBand(techPhrase)).toBe(true);
    for (const other of [fullscreen, countdown, unloadTrap]) expect(inBand(phone + other)).toBe(true);
  });

  it('keep every other single fact, and a countdown with a trap, below the band', () => {
    for (const single of [phone, fullscreen, countdown, unloadTrap]) expect(single).toBeLessThan(SCAM_AMBIGUOUS_SCORE);
    expect(countdown + unloadTrap).toBeLessThan(SCAM_AMBIGUOUS_SCORE);
  });

  it('set the no-answer fallback score inside the band', () => {
    expect(inBand(AMBIGUOUS_FALLBACK_SCORE)).toBe(true);
  });
});

describe('PHONE_PATTERN', () => {
  it.each(['1-800-555-0199', '+44 20 7946 0958', '(800) 555-0199', '0800.123.4567'])('matches %s', (phone) => {
    expect(PHONE_PATTERN.exec(`Call ${phone} now`)?.[0]).toBe(phone);
  });

  it.each(['555-0199', '2026-12-04', '4111 1111 1111 1111'])('does not match %s', (text) => {
    expect(PHONE_PATTERN.test(`Call ${text} now`)).toBe(false);
  });
});

it('keeps the Hesitation_Time and Abandon_Time defaults inside their ranges (13.2)', () => {
  expect(HESITATION_MS).toBeGreaterThanOrEqual(HESITATION_RANGE_MS.min);
  expect(HESITATION_MS).toBeLessThanOrEqual(HESITATION_RANGE_MS.max);
  expect(ABANDON_MS).toBeGreaterThanOrEqual(ABANDON_RANGE_MS.min);
  expect(ABANDON_MS).toBeLessThanOrEqual(ABANDON_RANGE_MS.max);
});

it('keeps at least 1,000 Warning_History entries (10.5)', () => {
  expect(WARNING_HISTORY_MAX).toBeGreaterThanOrEqual(1_000);
});
