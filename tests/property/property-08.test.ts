// Feature: kindly-ghost, Property 8: No false alarm on real brands (design.md "Correctness Properties").
// **Validates: Requirements 8.1, 8.2**
//
// For any Brand_List domain with any subdomain prefix, letter case, and trailing dot,
// lookalikeBrand() returns null. For any host that is neither a Real_Brand_Domain nor in
// LOOKALIKE_ALLOW and is made from a brand's name by one change (look-alike characters, one
// adjacent swap in a long name, an added word, or another ending), it returns a brand. A name of
// LOOKALIKE_NO_TYPO_LABEL letters or fewer gets only the exact label, hyphen-part, and ending
// changes. Unicode hosts go through new URL(), so they arrive in punycode, as location.hostname gives them.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRANDS } from '../../src/scam/brands.ts';
import { LOOKALIKE_ALLOW, isRealBrandDomain, lookalikeBrand } from '../../src/scam/lookalike.ts';
import { LOOKALIKE_EXTRA_WORDS, LOOKALIKE_MIN_LABEL, LOOKALIKE_NO_TYPO_LABEL } from '../../src/shared/constants.ts';
const DOMAINS = BRANDS.flatMap((brand) => brand.domains);
const NAMES = [...new Set(BRANDS.flatMap((brand) => brand.names))];
const TYPO_NAMES = NAMES.filter((name) => name.length > LOOKALIKE_NO_TYPO_LABEL);
const LONG_NAMES = NAMES.filter((name) => name.length >= LOOKALIKE_MIN_LABEL);
const SUFFIXES = ['com', 'net', 'org', 'info', 'shop', 'xyz', 'co.uk', 'com.au', 'de', 'example', 'github.io'];
/** Look-alikes for each letter, from the skeleton's groups and CONFUSABLES (Cyrillic and Greek). */
const SWAPS: Readonly<Record<string, readonly string[]>> = {
  o: ['0', 'о', 'ο'],
  l: ['1', 'i', 'ӏ'],
  i: ['1', 'l', 'і'],
  m: ['rn'],
  w: ['vv'],
  a: ['а', 'α'],
  e: ['е'],
  p: ['р', 'ρ'],
  c: ['с'],
  y: ['у'],
  x: ['х'],
  s: ['ѕ'],
  d: ['ԁ'],
  h: ['һ'],
};
const subdomainLabel = fc.stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,8}[a-z0-9])?$/);
const prefix = fc.array(subdomainLabel, { maxLength: 3 }).map((labels) => labels.map((label) => `${label}.`).join(''));
/** The host as location.hostname gives it: lowercase ASCII, with Unicode labels in punycode. */
function hostOf(name: string): string {
  return new URL(`https://${name}/`).hostname;
}
function isAllowed(host: string): boolean {
  return LOOKALIKE_ALLOW.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
describe('Property 8: No false alarm on real brands', () => {
  it('never flags a Brand_List domain, with any subdomain, letter case, or trailing dot', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...DOMAINS),
        prefix,
        fc.array(fc.boolean(), { minLength: 80, maxLength: 80 }),
        fc.boolean(),
        (domain, sub, upper, dot) => {
          const host = [...`${sub}${domain}`].map((c, i) => (upper[i % upper.length] === true ? c.toUpperCase() : c)).join('');
          expect(lookalikeBrand(dot ? `${host}.` : host, BRANDS)).toBeNull();
        },
      ),
    );
  });
  // Each change below is applied to a brand name, never to the label of a real domain.
  const swapped = fc
    .record({ name: fc.constantFrom(...TYPO_NAMES), picks: fc.array(fc.nat({ max: 3 }), { minLength: 20, maxLength: 20 }) })
    .map(({ name, picks }) => {
      const chars = [...name];
      const out = chars.map((c, i) => {
        const options = SWAPS[c];
        const pick = picks[i] ?? 0;
        return options !== undefined && pick > 0 ? (options[(pick - 1) % options.length] ?? c) : c;
      });
      if (out.join('') === name) {
        const at = chars.findIndex((c) => SWAPS[c] !== undefined);
        out[at] = SWAPS[chars[at] ?? '']?.[0] ?? '';
      }
      return out.join('');
    });
  const transposed = fc
    .record({ name: fc.constantFrom(...LONG_NAMES), at: fc.nat() })
    .map(({ name, at }) => {
      const spots = [...name].flatMap((c, i) => (i + 1 < name.length && c !== name[i + 1] ? [i] : []));
      const i = spots[at % spots.length] ?? 0;
      return name.slice(0, i) + (name[i + 1] ?? '') + (name[i] ?? '') + name.slice(i + 2);
    });
  const hyphenWord = fc
    .tuple(fc.constantFrom(...NAMES), fc.stringMatching(/^[a-z0-9]{1,8}$/))
    .map(([name, word]) => `${name}-${word}`);
  const joinedWord = fc
    .tuple(fc.constantFrom(...TYPO_NAMES), fc.constantFrom(...LOOKALIKE_EXTRA_WORDS), fc.boolean())
    .map(([name, word, before]) => (before ? word + name : name + word));
  const changed = fc.oneof(swapped, transposed, hyphenWord, joinedWord, fc.constantFrom(...NAMES));
  it('flags every host made from a brand name by one change, on any ending', () => {
    fc.assert(
      fc.property(changed, fc.constantFrom(...SUFFIXES), prefix, (name, suffix, sub) => {
        const host = hostOf(`${sub}${name}.${suffix}`);
        fc.pre(!isRealBrandDomain(host, BRANDS) && !isAllowed(host));
        expect(lookalikeBrand(host, BRANDS)).not.toBeNull();
      }),
    );
  });
});
