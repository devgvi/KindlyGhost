// The brand-login Scam_Warning check (design.md "Scam_Detector"; 8.1, 8.9, 8.10, 8.11 in
// tasks.md 17.3). A sign-in page whose title or main heading names a Brand_List brand, and whose
// sign-in form also names it, on a host that is neither that brand's nor already flagged as a
// lookalike, might be a fake login. It reads only the page's text and its password field, with no
// AI_Model and no network, so it runs in Quiet_Mode too (8.16).
import { SCAM_RECHECK_MS } from '../shared/constants.ts';
import { matchesWordList } from '../shared/words.ts';
import { BRANDS, type Brand } from './brands.ts';
import { lookalikeBrand, isRealBrandDomain } from './lookalike.ts';
import { shown } from './tech-support.ts';

/** The first visible password field, or null. */
function visiblePasswordField(doc: Document): HTMLInputElement | null {
  for (const field of doc.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
    if (shown(field)) return field;
  }
  return null;
}

/** The text of the first visible h1, or an empty string. */
function mainHeading(doc: Document): string {
  for (const heading of doc.querySelectorAll('h1')) {
    if (shown(heading)) return heading.textContent ?? '';
  }
  return '';
}

/**
 * The Brand_List brand that this sign-in page uses on another address, or null. The page's title
 * or main heading must name the brand as a whole word, and so must the form that holds the
 * visible password field. The form check keeps a news article titled "Amazon results" with a
 * site's own sign-in quiet, because that form does not name Amazon. A password field outside any
 * form is never flagged.
 */
export function brandLoginBrand(
  doc: Document,
  hostname: string,
  brands: readonly Brand[] = BRANDS,
  isTrusted: (hostname: string) => boolean = () => false,
): Brand | null {
  const field = visiblePasswordField(doc);
  if (field === null || isTrusted(hostname) || lookalikeBrand(hostname, brands) !== null) return null;
  const form = field.closest('form');
  if (form === null) return null;
  const headings = [doc.title, mainHeading(doc)];
  for (const brand of brands) {
    if (isRealBrandDomain(hostname, [brand])) continue;
    const named = (text: string): boolean => matchesWordList(text, [brand.name, ...brand.names]);
    if (headings.some(named) && named(form.textContent ?? '')) return brand;
  }
  return null;
}

export interface BrandLoginCheck {
  stop(): void;
}

/**
 * Checks now and on each DOM change, at most once per SCAM_RECHECK_MS, and calls onMatch once
 * for the first brand found. It stops after a match, so a Page load shows at most one card.
 */
export function startBrandLoginCheck(
  doc: Document,
  hostname: string,
  onMatch: (brand: Brand) => void,
  isTrusted: (hostname: string) => boolean = () => false,
): BrandLoginCheck {
  const view = doc.defaultView ?? globalThis;
  let lastCheck = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;

  const observer = new MutationObserver(schedule);
  function stop(): void {
    done = true;
    observer.disconnect();
    if (timer !== undefined) view.clearTimeout(timer);
    timer = undefined;
  }
  function check(): void {
    timer = undefined;
    lastCheck = Date.now();
    const brand = brandLoginBrand(doc, hostname, BRANDS, isTrusted);
    if (brand === null) return;
    stop();
    onMatch(brand);
  }
  function schedule(): void {
    if (done || timer !== undefined) return;
    timer = view.setTimeout(check, Math.max(0, lastCheck + SCAM_RECHECK_MS - Date.now()));
  }

  observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
  check();
  return { stop };
}
