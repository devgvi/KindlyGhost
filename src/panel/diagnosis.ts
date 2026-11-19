// What the settings page can learn about the AI on this computer, and the one next step for it
// (task 24.3, 24.5; docs/on-device-ai.md). The page is an extension page, which is a document, so
// Chrome lets it call `LanguageModel`. The words are in ./text.ts. The addresses below are not prose.
import { MIN_CHROME_MAJOR, chooseReading, chromeMajor, readBoth, type AvailabilityReading, type OptionsChoice, type Readings, type VersionSource } from '../helper/prompt-api.ts';

/** The two Chrome settings pages that the community instructions name (see docs/on-device-ai.md). Shown as text to copy. */
export const FLAG_ADDRESSES = ['chrome://flags/#optimization-guide-on-device-model', 'chrome://flags/#prompt-api-for-gemini-nano'] as const;

/** The raw names in the "Details" box. They are what a helper searches for, so they are not plain words. */
export const DETAILS_LABELS = {
  chrome: 'Chrome version',
  api: 'LanguageModel',
  withOptions: 'availability() with English options',
  withoutOptions: 'availability() with no options',
  used: 'Options I use',
  browser: 'User agent',
} as const;

export type DiagnosisKind = 'old-chrome' | 'missing' | 'unavailable' | 'downloadable' | 'downloading' | 'available' | 'error';

/** What this page can read, as raw facts. `availability` is the result that was chosen from `readings`. */
export interface Facts {
  chromeMajor: number | undefined;
  userAgent: string;
  hasLanguageModel: boolean;
  availability: AvailabilityReading;
  readings: Readings;
  options: OptionsChoice;
}

/** Reads the facts from this page. `scope` and `source` are replaced in tests. */
export async function readFacts(scope: object = globalThis, source: VersionSource | undefined = globalThis.navigator as VersionSource | undefined): Promise<Facts> {
  const readings = await readBoth(scope);
  const chosen = chooseReading(readings);
  return {
    chromeMajor: chromeMajor(source),
    userAgent: source?.userAgent ?? '',
    hasLanguageModel: (scope as { LanguageModel?: unknown }).LanguageModel !== undefined,
    availability: chosen.availability,
    readings,
    options: chosen.options,
  };
}

/** Which case the facts show. An old Chrome comes first, because it also explains a missing `LanguageModel`. */
export function diagnose(facts: Facts): DiagnosisKind {
  if (facts.chromeMajor !== undefined && facts.chromeMajor < MIN_CHROME_MAJOR) return 'old-chrome';
  if (!facts.hasLanguageModel || facts.availability === 'missing') return 'missing';
  return facts.availability;
}
