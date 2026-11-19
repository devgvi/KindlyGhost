// Checks the lookalike-site check (src/scam/lookalike.ts) and the Brand_List (src/scam/brands.ts).
// Criteria: 8.1, 8.2, 8.5.
import { describe, expect, it } from 'vitest';
import { BRANDS } from '../../src/scam/brands.ts';
import { CONFUSABLES, lookalikeBrand, registrableLabel, skeleton } from '../../src/scam/lookalike.ts';

const brandOf = (host: string): string | null => lookalikeBrand(host, BRANDS)?.name ?? null;

describe('lookalikeBrand', () => {
  it('flags look-alike characters and extra words', () => {
    expect(brandOf('paypa1.com')).toBe('PayPal');
    expect(brandOf('amaz0n-help.com')).toBe('Amazon');
    expect(brandOf('login.paypalsecure.net')).toBe('PayPal');
    expect(brandOf('arnazon.com')).toBe('Amazon');
  });

  it('flags a Cyrillic letter that arrives as punycode', () => {
    const host = new URL('https://pаypal.com/').hostname; // Cyrillic "а"
    expect(host.startsWith('xn--')).toBe(true);
    expect(brandOf(host)).toBe('PayPal');
  });

  it('flags a close spelling only for long brand labels', () => {
    expect(brandOf('neftlix.com')).toBe('Netflix');
    expect(brandOf('chace.com')).toBeNull();
    expect(brandOf('purchase.com')).toBeNull();
    expect(brandOf('pineapple.com')).toBeNull();
  });

  it('never flags a real brand domain or its subdomains (8.2)', () => {
    expect(brandOf('paypal.com')).toBeNull();
    expect(brandOf('www.amazon.co.uk')).toBeNull();
    expect(brandOf('WWW.HMRC.GOV.UK.')).toBeNull();
    expect(brandOf('cloud.com')).toBeNull();
  });

  it('treats an unlisted ending as one label, so amazon.example is a different ending', () => {
    expect(registrableLabel('amazon.example')).toBe('amazon');
    expect(brandOf('amazon.example')).toBe('Amazon');
  });

  it('skips IP addresses and single-label hosts', () => {
    expect(brandOf('192.168.0.1')).toBeNull();
    expect(brandOf('localhost')).toBeNull();
    expect(brandOf('[::1]')).toBeNull();
  });
});

describe('lookalikeBrand, brand names as subdomains (17.1)', () => {
  it('flags a brand domain before an unrelated registrable domain', () => {
    expect(brandOf('paypal.com.secure-login.net')).toBe('PayPal');
    expect(brandOf('www.paypal.com.account-check.xyz')).toBe('PayPal');
  });
  it('flags a brand label, or its look-alike, used as a whole subdomain', () => {
    expect(brandOf('amazon.account-verify.xyz')).toBe('Amazon');
    expect(brandOf(new URL('https://pаypal.login-help.com/').hostname)).toBe('PayPal'); // Cyrillic "а"
  });
  it('flags brand parts joined with hyphens in a subdomain', () => {
    expect(brandOf('www-paypal-com.example.net')).toBe('PayPal');
    expect(brandOf('paypal-com.example.net')).toBe('PayPal');
  });
  it('stays quiet on real brand subdomains and ordinary subdomains', () => {
    expect(brandOf('www.paypal.com')).toBeNull();
    expect(brandOf('smile.amazon.co.uk')).toBeNull();
    expect(brandOf('mail.example.com')).toBeNull();
    expect(brandOf('shop.myshop.co.uk')).toBeNull();
  });
});
describe('lookalikeBrand, typos by brand length (17.2)', () => {
  it('catches one swap, drop, or doubled letter in a short brand label', () => {
    expect(brandOf('appel.com')).toBe('Apple');
    expect(brandOf('aple.com')).toBe('Apple');
    expect(brandOf('hbsc.com')).toBe('HSBC');
    expect(brandOf('applle.com')).toBe('Apple');
  });
  it('catches a look-alike swap with a digit', () => {
    expect(brandOf('paaypa1.com')).toBe('PayPal');
  });
  it('catches a two-edit typo of a long brand label', () => {
    expect(brandOf('mycrosft.com')).toBe('Microsoft');
  });
  it('stays quiet on near-miss real sites and words', () => {
    for (const host of ['apply.com', 'chaser.com', 'cloud.com', 'paypay.com', 'amazing.com', 'chasm.com']) {
      expect(brandOf(host)).toBeNull();
    }
  });
  it('allows no free substitution or added letter in a short brand label', () => {
    expect(brandOf('apxle.com')).toBeNull();
    expect(brandOf('chaseo.com')).toBeNull();
  });
  it('allows no dropped letter in a brand label of LOOKALIKE_NO_DROP_LABEL letters or fewer', () => {
    expect(brandOf('is.com')).toBeNull();
    expect(brandOf('up.com')).toBeNull();
    expect(brandOf('ir.com')).toBeNull();
    expect(brandOf('irs.net')).toBe('IRS'); // Still flagged on another ending.
  });
});

describe('lookalikeBrand, country endings and top-site false alarms (17.5)', () => {
  it('stays quiet on the reviewed country sites of a brand, from LOOKALIKE_ALLOW', () => {
    for (const host of ['google.de', 'google.com.br', 'amazon.co.jp', 'amazon.com.mx', 'icloud.com.cn']) {
      expect(brandOf(host)).toBeNull();
    }
  });
  it('still flags a brand label on another ending that is not allowed, and a look-alike or generic ending', () => {
    expect(brandOf('barclays.de')).toBe('Barclays');
    expect(brandOf('paypa1.de')).toBe('PayPal');
    expect(brandOf('paypal.co')).toBe('PayPal');
    expect(brandOf('amazon.example')).toBe('Amazon');
  });
  it('reads the second level of a country ending as part of the ending', () => {
    expect(registrableLabel('amazon.co.jp')).toBe('amazon');
    expect(registrableLabel('shop.amazon.com.br')).toBe('amazon');
  });
  it('stays quiet on real sites whose names are near a brand label', () => {
    for (const host of ['mail.ru', 'case.edu', 'us.com', 'ficbook.net', 'hicloud.com', 'apple.news', 'google.com.co']) {
      expect(brandOf(host)).toBeNull();
    }
  });
});

describe('lookalikeBrand, brand names only (18.2)', () => {
  it('stays quiet on real sites whose labels are everyday words of a brand', () => {
    for (const host of ['live.bbc.co.uk', 'live-chat.org', 'office-supplies.com', 'live.com', 'outlook.com']) {
      expect(brandOf(host)).toBeNull();
    }
  });
  it('still warns on brand names, as a label, a hyphen part, or a look-alike', () => {
    expect(brandOf('microsoft-login.com')).toBe('Microsoft');
    expect(brandOf('rnicrosoft.com')).toBe('Microsoft');
    expect(brandOf('paypal.com.secure-login.net')).toBe('PayPal');
  });
  it('matches a very short name only as a whole label or hyphen part', () => {
    expect(brandOf('ups-tracking.com')).toBe('UPS');
    expect(brandOf('irs-refund.net')).toBe('IRS');
    expect(brandOf('irz.com')).toBeNull();
    expect(brandOf('dhll.com')).toBeNull();
  });
  it('lists only lowercase label names, and no everyday word as a name', () => {
    for (const brand of BRANDS) {
      for (const name of brand.names) expect(name).toMatch(/^[a-z0-9]+$/);
    }
    const names = BRANDS.flatMap((brand) => brand.names);
    for (const word of ['live', 'office', 'outlook', 'chase', 'steam', 'lloyds']) expect(names).not.toContain(word);
  });
});
describe('skeleton', () => {
  it('collapses the look-alike groups', () => {
    expect(['paypa1', 'paypai', 'pаypal'].map(skeleton)).toEqual(Array(3).fill(skeleton('paypal')));
    expect(skeleton('vvellsfargo')).toBe(skeleton('wellsfargo'));
  });
});

describe('CONFUSABLES (task 16.2)', () => {
  /** Every look-alike in the map for each Latin letter or digit. */
  const lookalikes = (letter: string): string[] =>
    Object.entries(CONFUSABLES).filter(([, latin]) => latin === letter).map(([char]) => char);

  /** Each label made by swapping one letter for one of its look-alikes, as a punycode host. */
  const swaps = (label: string): string[] =>
    [...label].flatMap((letter, i) =>
      lookalikes(letter).map((char) => new URL(`https://${label.slice(0, i)}${char}${label.slice(i + 1)}.com/`).hostname),
    );

  it.each([
    ['amazon', 'Amazon'],
    ['paypal', 'PayPal'],
  ])('flags %s.com with each letter swapped for each look-alike', (label, brand) => {
    const hosts = swaps(label);
    expect(hosts.length).toBeGreaterThan(label.length);
    for (const host of hosts) {
      expect(host.startsWith('xn--')).toBe(true);
      expect(skeleton(host.slice(0, -'.com'.length))).toBe(skeleton(label));
      expect(brandOf(host)).toBe(brand);
    }
  });

  it('flags amazon.com with a Cyrillic "м", in Unicode and in punycode', () => {
    expect(new URL('https://aмazon.com/').hostname).toBe('xn--aazon-6xe.com');
    expect(skeleton('xn--aazon-6xe')).toBe(skeleton('amazon'));
    expect(brandOf('aмazon.com')).toBe('Amazon');
    expect(brandOf('xn--aazon-6xe.com')).toBe('Amazon');
  });

  it('keeps every real brand domain unflagged', () => {
    for (const domain of BRANDS.flatMap((b) => b.domains)) expect(brandOf(domain)).toBeNull();
  });
});

describe('BRANDS', () => {
  it('lists lowercase registrable domains, each once', () => {
    const domains = BRANDS.flatMap((brand) => brand.domains);
    expect(new Set(domains).size).toBe(domains.length);
    for (const domain of domains) {
      expect(domain).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(registrableLabel(domain)).toBe(domain.split('.')[0]);
    }
  });
});
describe('lookalikeBrand, longer names for Chase, Lloyds, and Steam (18.3)', () => {
  it('warns on look-alike sites that use a longer brand name', () => {
    expect(brandOf('chasebank-secure.com')).toBe('Chase');
    expect(brandOf('chaseonline-login.com')).toBe('Chase');
    expect(brandOf('lloydsbank.help')).toBe('Lloyds');
    expect(brandOf('steamcommunity-gift.com')).toBe('Steam');
  });
  it('stays quiet on real Chase sites and on ordinary words near the Chase, Steam, and Lloyds names', () => {
    for (const host of ['chase.com', 'chase.co.uk', 'chaser.com', 'steamboat.com', 'lloyds-pharmacy.com']) {
      expect(brandOf(host)).toBeNull();
    }
  });
  it('flags a close spelling of a longer name', () => {
    expect(brandOf('chasebnak.com')).toBe('Chase'); // Two adjacent letters swapped in "chasebank".
    expect(brandOf('steamcommunty.com')).toBe('Steam'); // One letter dropped from "steamcommunity".
  });
  it('does not warn on the Lloyds surname alone', () => {
    expect(brandOf('lloyds.help')).toBeNull();
  });
});
describe('lookalikeBrand, confirmed technical addresses (18.3)', () => {
  it('never flags the confirmed Microsoft and Dropbox addresses, or their subdomains', () => {
    for (const host of ['office365.us', 'outlook.office365.us', 'sharepoint.us', 'x.sharepoint.us', 'bing.net', 'c.bing.net', 'dropbox-dns.com']) {
      expect(brandOf(host)).toBeNull();
    }
  });
  it('still flags the unconfirmed candidates and the hosts that are not brand domains', () => {
    const expected: Record<string, string> = {
      'netflix.net': 'Netflix',
      's-microsoft.com': 'Microsoft',
      'apple-dns.cn': 'Apple',
      'amazon-dss.com': 'Amazon',
      'googll.store': 'Google',
      'oneidrive.org': 'Microsoft',
      'bing-pe.com': 'Microsoft',
      'facebook-hardware.com': 'Facebook',
    };
    for (const [host, brand] of Object.entries(expected)) expect(brandOf(host)).toBe(brand);
  });
});
