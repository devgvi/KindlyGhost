// Small facts about Chrome's Prompt API that the settings page, the offscreen document, and the
// service worker share (task 24.3; docs/on-device-ai.md). Nothing here uses a chrome.* API.

/** The first Chrome version where extensions can use the Prompt API (docs/on-device-ai.md). */
export const MIN_CHROME_MAJOR = 138;

/**
 * The options that `availability()` and `create()` both get. Chrome says to pass the same options
 * to each, because the model may not support every language.
 */
export const LANGUAGE_OPTIONS = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
} as const;

/** What `LanguageModel.availability()` can return. */
export type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable';

/** An availability reading, or why there is none: no `LanguageModel` here, or a check that threw. */
export type AvailabilityReading = Availability | 'missing' | 'error';

/** The error name that says this context has no `LanguageModel`, so the caller can try another context. */
export const MODEL_MISSING = 'LanguageModelMissing';

interface AvailabilityApi {
  availability(options?: unknown): Promise<Availability>;
}

const VALUES: readonly string[] = ['available', 'downloadable', 'downloading', 'unavailable'];

/** One `availability()` result. `error` is the name of what it threw, such as NotAllowedError (task 24.5). */
export interface Reading {
  value: AvailabilityReading;
  error?: string;
}

/** The two results: with the English options, and with no options. Chrome may answer them differently (task 24.5). */
export interface Readings {
  withOptions: Reading;
  withoutOptions: Reading;
}

/** Which options go to `create()` and `prompt()`: the English ones, or none. */
export type OptionsChoice = 'english' | 'none';

async function readOne(api: AvailabilityApi | undefined, options?: unknown): Promise<Reading> {
  if (api === undefined) return { value: 'missing' };
  try {
    const value = options === undefined ? await api.availability() : await api.availability(options);
    return { value: VALUES.includes(value) ? value : 'error' };
  } catch (error) {
    // A DOMException has a name even where it is not an Error (jsdom), so read the name itself.
    const name = (error as { name?: unknown } | null)?.name;
    return { value: 'error', error: typeof name === 'string' && name !== '' ? name : 'Error' };
  }
}

/** Asks `LanguageModel.availability()` twice in this context. Each call's failure is caught and named. */
export async function readBoth(scope: object = globalThis): Promise<Readings> {
  const api = (scope as { LanguageModel?: AvailabilityApi }).LanguageModel;
  return { withOptions: await readOne(api, LANGUAGE_OPTIONS), withoutOptions: await readOne(api) };
}

const usable = (value: AvailabilityReading): boolean => value === 'available' || value === 'downloadable' || value === 'downloading';

/**
 * The result to act on, and the options that go with it. Chrome's docs say `unavailable` means
 * the device or the options are not supported, so a result that is not `unavailable` wins.
 * When neither works the English options stay, as Chrome's docs show them.
 */
export function chooseReading(readings: Readings): { availability: AvailabilityReading; options: OptionsChoice } {
  const { withOptions, withoutOptions } = readings;
  if (usable(withOptions.value)) return { availability: withOptions.value, options: 'english' };
  if (usable(withoutOptions.value)) return { availability: withoutOptions.value, options: 'none' };
  const unavailable = withOptions.value === 'unavailable' || withoutOptions.value === 'unavailable';
  return { availability: unavailable ? 'unavailable' : withOptions.value, options: 'english' };
}

/** The options to spread into `create()` and `prompt()`. */
export function optionsFor(choice: OptionsChoice): { expectedInputs?: unknown; expectedOutputs?: unknown } {
  return choice === 'english' ? LANGUAGE_OPTIONS : {};
}

/** The one result that `chooseReading()` picks. A missing API and a failed check are named apart. */
export async function readAvailability(scope: object = globalThis): Promise<AvailabilityReading> {
  return chooseReading(await readBoth(scope)).availability;
}

/** The options that work in this context, or the English ones when neither result works. */
export async function readOptions(scope: object = globalThis): Promise<OptionsChoice> {
  return chooseReading(await readBoth(scope)).options;
}

/** The part of `navigator` that the Chrome version comes from. */
export interface VersionSource {
  userAgent?: string;
  userAgentData?: { brands?: readonly { brand: string; version: string }[] };
}

/** The Chrome major version, from `userAgentData` or else the user agent text. Undefined when neither says. */
export function chromeMajor(source: VersionSource | undefined): number | undefined {
  const brands = source?.userAgentData?.brands ?? [];
  const brand = brands.find((each) => each.brand === 'Google Chrome') ?? brands.find((each) => each.brand === 'Chromium');
  const fromBrand = Number.parseInt(brand?.version ?? '', 10);
  if (Number.isInteger(fromBrand) && fromBrand > 0) return fromBrand;
  const fromAgent = /\bChrome\/(\d+)/.exec(source?.userAgent ?? '');
  return fromAgent === null ? undefined : Number.parseInt(fromAgent[1] ?? '', 10);
}
