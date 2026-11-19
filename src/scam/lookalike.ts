// The lookalike-site check (design.md "Scam_Detector", Lookalike_Domain check; 8.1, 8.2, 8.5).
// It reads only the host name and never the network or an AI_Model, so it runs at
// document_start and no model answer can add or remove a lookalike-site Scam_Warning.
//
// This is the small hackathon version: PUBLIC_SUFFIXES, CONFUSABLES, and LOOKALIKE_ALLOW are short
// hand-written lists here, not build-time snapshots. A suffix that is not listed counts as one
// label, as the Public Suffix List's default rule says, so "amazon.example" gives "amazon".
import {
  LOOKALIKE_EXTRA_WORDS,
  LOOKALIKE_LONG_LABEL,
  LOOKALIKE_LONG_MAX_EDITS,
  LOOKALIKE_MAX_EDITS,
  LOOKALIKE_MIN_LABEL,
  LOOKALIKE_NO_DROP_LABEL,
  LOOKALIKE_NO_TYPO_LABEL,
} from '../shared/constants.ts';
import { BRANDS, type Brand } from './brands.ts';

/** A trimmed Public Suffix List: the endings that hold more than one label, and a few common ones. */
export const PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  'com', 'org', 'net', 'edu', 'gov', 'info', 'biz', 'io', 'co', 'me', 'app', 'dev', 'shop', 'online', 'site', 'xyz',
  'uk', 'co.uk', 'org.uk', 'gov.uk', 'ac.uk', 'ltd.uk', 'me.uk',
  'au', 'com.au', 'net.au', 'org.au', 'gov.au',
  'nz', 'co.nz', 'in', 'co.in', 'hk', 'com.hk', 'ca', 'ie', 'de', 'fr', 'es', 'it', 'us',
  // Free hosting, so "paypal-verify.github.io" gives "paypal-verify".
  'github.io', 'pages.dev', 'web.app', 'netlify.app', 'vercel.app',
]);

/**
 * Characters from other scripts that look like a Latin letter. NFKD already folds fullwidth forms.
 *
 * The Cyrillic and Greek groups hold every lowercase letter that Unicode's confusables data maps to
 * one Latin letter or digit: UTS #39 confusables.txt, Unicode 18.0.0, dated 2026-08-06,
 * https://www.unicode.org/Public/security/latest/confusables.txt. Letters that it maps to two
 * letters (such as "rn") stay out, since skeleton() already folds "rn" to m and "vv" to w.
 * Uppercase letters need no entries: Chrome gives hosts in lowercase punycode (the URL standard
 * lowercases them with UTS #46), and skeleton() lowercases before it looks letters up.
 */
export const CONFUSABLES: Readonly<Record<string, string>> = {
  // Cyrillic, from confusables.txt
  'а': 'a', 'б': '6', 'с': 'c', 'ᲃ': 'c', 'ԁ': 'd', 'е': 'e', 'ҽ': 'e', 'һ': 'h', 'і': 'i', 'ꙇ': 'i',
  'ј': 'j', 'ӏ': 'l', 'о': 'o', 'ᲂ': 'o', 'р': 'p', 'ԛ': 'q', 'г': 'r', 'ѕ': 's', 'ѵ': 'v',
  'ѡ': 'w', 'ш': 'w', 'ԝ': 'w', 'х': 'x', 'у': 'y', 'ү': 'y', 'ᲄ': '7',
  // Cyrillic, by hand: confusables.txt maps "м" to "ʍ", but in most fonts it looks like a small "m".
  'м': 'm',
  // Greek, from confusables.txt. NFKD turns "ϱ" into "ρ", and skeleton() maps "ϲ" before NFKD turns it into "ς".
  'α': 'a', 'ϲ': 'c', 'ι': 'i', 'ϳ': 'j', 'ο': 'o', 'σ': 'o', 'ρ': 'p', 'ϸ': 'p', 'ᴦ': 'r',
  'υ': 'u', 'ν': 'v', 'γ': 'y',
  // Greek, by hand: confusables.txt maps these to the Latin letters "ĸ" and "ᴛ".
  'κ': 'k', 'τ': 't',
  // Armenian, by hand
  'ո': 'n',
  // Latin
  'ı': 'i', 'ł': 'l',
};

/**
 * Real sites whose names are close to a brand's, such as cloud.com, one edit from icloud. Also
 * brand infrastructure, such as CDN, ad, analytics, and tenant hosts, that people do not visit and
 * that is not on the Brand_List. A brand's own websites belong in BRANDS (brands.ts), not here.
 * Entries came from the Tranco top-sites check (task 17.5).
 */
export const LOOKALIKE_ALLOW: readonly string[] = [
  'cloud.com',
  'amazon-adsystem.com', 'media-amazon.com', 'ssl-images-amazon.com',
  'apple-cloudkit.com', 'apple-dns.net', 'apple-mapkit.com', 'cdn-apple.com', 'icloud-content.com',
  'facebook.net', 'google-analytics.com', 'microsoftonline.us', 'microsoft.us', 'onmicrosoft.com',
  // Microsoft services, named in Microsoft's own help pages (task 18.1): live.net is in the
  // required-URL list for OneDrive and SharePoint, and sharepointonline.com is a Microsoft 365
  // sender address.
  'live.net', 'sharepointonline.com',
  // Not on the Brand_List, because it is not confirmed as an Amazon shopping site.
  'amazon.eu',
];

/**
 * Registrable labels of real sites and words that sit near a brand label (17.2). A host whose
 * registrable label is listed gets no close-spelling match, as with LOOKALIKE_ALLOW. Keep it short
 * and reviewed. The entries from the Tranco top-sites check (task 17.5) are real sites and common
 * words: "mail" for gmail, "case" for chase, and short labels such as "us" for ups.
 */
export const LOOKALIKE_NEAR_MISS: ReadonlySet<string> = new Set([
  'amazing', 'apply', 'chasm', 'chaser', 'cloud', 'paypay',
  // Tranco check, task 17.5
  'case', 'ficbook', 'hicloud', 'mail', 'pcloud', 'ps', 'qcloud', 'ucloud', 'up', 'us', 'usp', 'ussp',
  // Tranco check, task 18.1: real sites that are not brand sites, but whose names are close to a
  // brand label. Box (box.com) is one letter from "xbox". Bling, ind, and lnk are one edit from
  // "bing" or "lnkd". Sas is a swap from "ssa". Medscape and overdrive are two edits from "medicare"
  // and "onedrive". Office is a generic word, and it is also a Microsoft label.
  'bling', 'box', 'ind', 'lnk', 'medscape', 'office', 'overdrive', 'sas',
]);

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Two-letter endings that are country codes, used by the country-ending second-level check in splitHost. */
const COUNTRY_CODE = /^[a-z]{2}$/;
/** Second-level labels that a country ending has under it, such as "com" in "com.br" and "co" in "co.jp". */
const COUNTRY_SECOND_LEVEL: ReadonlySet<string> = new Set(['ac', 'co', 'com', 'edu', 'gov', 'net', 'org']);

/** Decodes the part of a punycode label after "xn--" (RFC 3492). Throws on bad input. */
function decodePunycode(input: string): string {
  const base = 36;
  const tMin = 1;
  const tMax = 26;
  const adapt = (delta: number, points: number, first: boolean): number => {
    let d = first ? Math.floor(delta / 700) : delta >> 1;
    d += Math.floor(d / points);
    let k = 0;
    while (d > ((base - tMin) * tMax) >> 1) {
      d = Math.floor(d / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * d) / (d + 38));
  };
  const end = input.lastIndexOf('-');
  const output = end >= 0 ? [...input.slice(0, end)].map((c) => c.charCodeAt(0)) : [];
  let pos = end >= 0 ? end + 1 : 0;
  let n = 128;
  let i = 0;
  let bias = 72;
  while (pos < input.length) {
    const old = i;
    let w = 1;
    for (let k = base; ; k += base) {
      const c = input.charCodeAt(pos++);
      const digit = c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : c >= 65 && c <= 90 ? c - 65 : base;
      if (digit >= base || Number.isNaN(c)) throw new RangeError('punycode');
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
      if (w > 0x10ffff * base) throw new RangeError('punycode');
    }
    const length = output.length + 1;
    bias = adapt(i - old, length, old === 0);
    n += Math.floor(i / length);
    i %= length;
    if (n > 0x10ffff) throw new RangeError('punycode');
    output.splice(i, 0, n);
    i += 1;
  }
  return String.fromCodePoint(...output);
}

/** The label in Unicode: an "xn--" label decoded from punycode, or the label unchanged when it can't be. */
function decodeLabel(label: string): string {
  const lower = label.toLowerCase();
  if (!lower.startsWith('xn--')) return lower;
  try {
    return decodePunycode(lower.slice(4)).toLowerCase();
  } catch {
    return lower;
  }
}

/**
 * The label as it looks: decoded from punycode, folded with NFKD and without combining marks,
 * with each CONFUSABLES character mapped to its Latin look-alike, and each look-alike group
 * collapsed: 1, i, and l become l, 0 becomes o, "rn" becomes m, and "vv" becomes w.
 */
export function skeleton(label: string): string {
  const toLatin = (text: string): string => [...text].map((c) => CONFUSABLES[c] ?? c).join('');
  // Map before NFKD too, so a letter that NFKD would change (such as "ϲ") still finds its entry.
  const plain = toLatin(decodeLabel(label)).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const latin = toLatin(plain);
  return latin.replace(/[1i]/g, 'l').replace(/0/g, 'o').replace(/rn/g, 'm').replace(/vv/g, 'w');
}

/** The host lowercased and without a trailing dot, or null for an IP address or a host with one label. */
function hostLabels(hostname: string): string[] | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host.includes(':') || host.startsWith('[') || IPV4.test(host)) return null;
  const labels = host.split('.');
  return labels.length < 2 || labels.includes('') ? null : labels;
}

/**
 * The registrable label, which is the label just before the longest listed public suffix (or
 * before the last label when none is listed), and the labels that come before it.
 */
function splitHost(hostname: string): { subdomains: string[]; label: string } | null {
  const labels = hostLabels(hostname);
  if (labels === null) return null;
  let suffixLength = 1;
  for (let k = labels.length - 1; k > 1; k -= 1) {
    if (PUBLIC_SUFFIXES.has(labels.slice(-k).join('.'))) {
      suffixLength = k;
      break;
    }
  }
  // A country code with a second level, such as "com.br" or "co.jp", is one ending. Without this, "amazon.co.jp" gives "co".
  const tld = labels[labels.length - 1] ?? '';
  const second = labels[labels.length - 2] ?? '';
  if (suffixLength === 1 && labels.length >= 3 && COUNTRY_CODE.test(tld) && COUNTRY_SECOND_LEVEL.has(second)) suffixLength = 2;
  const at = labels.length - suffixLength - 1;
  const label = labels[at];
  return label === undefined ? null : { subdomains: labels.slice(0, at), label };
}



/** The label just before the longest listed public suffix, or before the last label when none is listed. */
export function registrableLabel(hostname: string): string | null {
  return splitHost(hostname)?.label ?? null;
}

function within(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Whether the host is a Brand_List domain or a subdomain of one (8.2). */
export function isRealBrandDomain(hostname: string, brands: readonly Brand[] = BRANDS): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return brands.some((brand) => brand.domains.some((domain) => within(host, domain)));
}

/** The Damerau-Levenshtein distance (optimal string alignment), so two swapped letters are one edit. */
function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  const d = Array.from({ length: x.length + 1 }, (_, i) => Array.from({ length: y.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  const at = (i: number, j: number): number => d[i]?.[j] ?? Infinity;
  for (let i = 1; i <= x.length; i += 1) {
    const row = d[i] ?? [];
    for (let j = 1; j <= y.length; j += 1) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let best = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) best = Math.min(best, at(i - 2, j - 2) + 1);
      row[j] = best;
    }
  }
  return at(x.length, y.length);
}

/**
 * Whether a short brand label (under LOOKALIKE_MIN_LABEL letters) is one allowed typo of the
 * brand: an adjacent swap, one letter dropped (not for LOOKALIKE_NO_DROP_LABEL letters or fewer),
 * or one letter doubled. Any other single edit, such as a free substitution or an added letter
 * that is not a doubled one, does not count (17.2).
 */
function isShortTypo(shape: string, target: string): boolean {
  const x = [...shape];
  const y = [...target];
  if (x.length === y.length) {
    let i = 0;
    while (i < x.length && x[i] === y[i]) i += 1;
    return i + 1 < x.length && x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2).join('') === y.slice(i + 2).join('');
  }
  if (x.length === y.length - 1) {
    // One brand letter dropped. Not for very short labels, where the result is an everyday word.
    if (y.length <= LOOKALIKE_NO_DROP_LABEL) return false;
    return y.some((_, i) => y.slice(0, i).concat(y.slice(i + 1)).join('') === shape);
  }
  if (x.length === y.length + 1) {
    // One brand letter doubled: removing one letter of the typo gives the brand, and that letter sits next to its copy.
    return x.some((c, i) => (x[i - 1] === c || x[i + 1] === c) && x.slice(0, i).concat(x.slice(i + 1)).join('') === target);
  }
  return false;
}

/** Whether a registrable label looks like one brand name, by the match rules (17.2, 18.2). */
function matches(label: string, name: string): boolean {
  const target = skeleton(name);
  const shape = skeleton(label);
  // 1. The same label on another ending, or with look-alike characters.
  if (shape === target) return true;
  // 2. A whole hyphen-separated part, such as "microsoft" in "microsoft-login".
  const parts = decodeLabel(label).split('-');
  if (parts.length > 1 && parts.some((part) => skeleton(part) === target)) return true;
  // A very short name matches only as a whole label or hyphen part, never as a typo or joined word.
  if (name.length <= LOOKALIKE_NO_TYPO_LABEL) return false;
  // 3. A close spelling. Short names get only the typos in isShortTypo; longer ones get
  //    LOOKALIKE_MAX_EDITS edits, or LOOKALIKE_LONG_MAX_EDITS from LOOKALIKE_LONG_LABEL letters up.
  if (name.length < LOOKALIKE_MIN_LABEL) {
    if (isShortTypo(shape, target)) return true;
  } else {
    const maxEdits = name.length >= LOOKALIKE_LONG_LABEL ? LOOKALIKE_LONG_MAX_EDITS : LOOKALIKE_MAX_EDITS;
    if (editDistance(shape, target) <= maxEdits) return true;
  }
  // 4. A listed word joined on before or after the name.
  return LOOKALIKE_EXTRA_WORDS.some((word) => shape === skeleton(name + word) || shape === skeleton(word + name));
}

/**
 * Whether a subdomain label, before the registrable label, uses a brand name as a whole: the same
 * skeleton, or a hyphen-separated part with that skeleton (17.1). Typo distance is not checked here.
 */
function subdomainMatches(label: string, name: string): boolean {
  const target = skeleton(name);
  if (skeleton(label) === target) return true;
  return decodeLabel(label).split('-').some((part) => skeleton(part) === target);
}

/**
 * The brand that the host looks like but is not, or null. Null for every Real_Brand_Domain, for
 * hosts in LOOKALIKE_ALLOW, for IP addresses, and for single-label hosts. Brands are tried in
 * Brand_List order, and the first match names the brand. A brand label that appears as a whole
 * subdomain (such as "paypal.com.secure-login.net") also counts as a match. Only each brand's
 * names are matched, never the labels of its real websites.
 */
export function lookalikeBrand(hostname: string, brands: readonly Brand[] = BRANDS): Brand | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (isRealBrandDomain(host, brands) || LOOKALIKE_ALLOW.some((allowed) => within(host, allowed))) return null;
  const parts = splitHost(host);
  if (parts === null) return null;
  // A near-miss label skips the registrable-label match; a brand name as a subdomain still counts.
  const nearMiss = LOOKALIKE_NEAR_MISS.has(parts.label);
  for (const brand of brands) {
    for (const name of brand.names) {
      if ((!nearMiss && matches(parts.label, name)) || parts.subdomains.some((sub) => subdomainMatches(sub, name))) return brand;
    }
  }
  return null;
}
