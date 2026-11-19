// @vitest-environment jsdom
// Checks the brand-login Scam_Warning check (src/scam/brand-login.ts): a sign-in page that uses a
// brand's name on another address is caught, and the false alarms from tasks.md 17.3 stay quiet.
// The check runs again on DOM changes, at most once per SCAM_RECHECK_MS, and shows one card.
// Criteria: 8.1, 8.9, 8.10, 8.11.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { brandLoginBrand, startBrandLoginCheck } from '../../src/scam/brand-login.ts';
import { BRANDS } from '../../src/scam/brands.ts';
import { SCAM_RECHECK_MS } from '../../src/shared/constants.ts';
import { isTrustedHost } from '../../src/shared/settings.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import { warningText } from '../../src/ui/warning-card.ts';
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
  document.title = '';
  vi.useRealTimers();
});

const LOGIN_FORM = '<form><label>Email<input type="email"></label><label>Password<input type="password"></label><button>Log in to PayPal</button></form>';

/** Puts a page in the document and returns the brand that the check finds for the host, or null. */
function brandFor(title: string, html: string, hostname: string): string | null {
  document.title = title;
  document.body.innerHTML = html;
  return brandLoginBrand(document, hostname)?.name ?? null;
}

describe('brandLoginBrand', () => {
  it('catches a sign-in page that names PayPal on another address', () => {
    expect(brandFor('PayPal: Log in', `<h1>PayPal</h1>${LOGIN_FORM}`, 'secure-account-check.com')).toBe('PayPal');
  });

  it('stays quiet on a checkout with a "Pay with PayPal" button and no password field', () => {
    expect(brandFor('Checkout', '<h1>Your basket</h1><form><button>Pay with PayPal</button></form>', 'shop.example.com')).toBeNull();
  });

  it('stays quiet on a news article titled "Amazon results" with the site\'s own sign-in', () => {
    const article = '<h1>Amazon results</h1><p>Shares rose after the latest figures.</p>';
    const siteLogin = '<form><input type="password"><button>Sign in to Example News</button></form>';
    expect(brandFor('Amazon results', `${article}${siteLogin}`, 'news.example.com')).toBeNull();
  });

  it("stays quiet on the brand's own site", () => {
    expect(brandFor('PayPal: Log in', `<h1>PayPal</h1>${LOGIN_FORM}`, 'www.paypal.com')).toBeNull();
  });

  it('stays quiet on a page with no password field', () => {
    const form = '<form><label>Email<input type="email"></label><button>Send a link</button></form>';
    expect(brandFor('PayPal help', `<h1>PayPal help</h1>${form}`, 'help.example.com')).toBeNull();
  });

  it('leaves a host that the lookalike check already flags to that warning', () => {
    expect(brandFor('PayPal: Log in', `<h1>PayPal</h1>${LOGIN_FORM}`, 'paypa1.com')).toBeNull();
  });
});

describe('brandLoginBrand with trusted websites (17.4)', () => {
  const trusted = (host: string): boolean => isTrustedHost(host, ['secure-account-check.com']);

  it('stays quiet on a trusted website and on its subdomains', () => {
    document.title = 'PayPal: Log in';
    document.body.innerHTML = `<h1>PayPal</h1>${LOGIN_FORM}`;
    expect(brandLoginBrand(document, 'secure-account-check.com', BRANDS, trusted)).toBeNull();
    expect(brandLoginBrand(document, 'login.secure-account-check.com', BRANDS, trusted)).toBeNull();
  });

  it('still warns on a host that is not trusted, even one whose name ends like a trusted one', () => {
    document.title = 'PayPal: Log in';
    document.body.innerHTML = `<h1>PayPal</h1>${LOGIN_FORM}`;
    expect(brandLoginBrand(document, 'other-account-check.com', BRANDS, trusted)?.name).toBe('PayPal');
    expect(brandLoginBrand(document, 'notsecure-account-check.com', BRANDS, trusted)?.name).toBe('PayPal');
  });
});

describe('brand-login wording', () => {
  it('fits 3 sentences and 25 words, and is Plain_Language, with the longest brand name', () => {
    const longest = BRANDS.reduce((a, b) => (b.name.length > a.name.length ? b : a)).name;
    const text = warningText({ type: 'brand-login', brand: longest });
    const result = checkPlainLanguage(text);
    expect(text).not.toContain('<brand>');
    expect(result.sentences.length).toBeLessThanOrEqual(3);
    expect(result.wordCount).toBeLessThanOrEqual(25);
    expect(result.ok).toBe(true);
  });
});

describe('startBrandLoginCheck', () => {
  it('finds a login form added later once, at most once per SCAM_RECHECK_MS', async () => {
    const onMatch = vi.fn();
    document.title = 'PayPal: Log in';
    document.body.innerHTML = '<h1>PayPal</h1>';
    const check = startBrandLoginCheck(document, 'secure-account-check.com', onMatch);
    expect(onMatch).not.toHaveBeenCalled();

    document.body.insertAdjacentHTML('beforeend', LOGIN_FORM);
    await Promise.resolve();
    vi.advanceTimersByTime(SCAM_RECHECK_MS);
    expect(onMatch).toHaveBeenCalledTimes(1);
    expect(onMatch.mock.calls[0]?.[0]).toMatchObject({ name: 'PayPal' });

    document.body.insertAdjacentHTML('beforeend', LOGIN_FORM);
    await Promise.resolve();
    vi.advanceTimersByTime(SCAM_RECHECK_MS * 2);
    expect(onMatch).toHaveBeenCalledTimes(1);
    check.stop();
  });
});
