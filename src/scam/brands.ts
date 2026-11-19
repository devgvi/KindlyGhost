// The Brand_List (design.md "Brand_List"): the brands whose look-alike sites the lookalike-site
// check warns about, tried in this order (8.1). Each `name` is the brand's own spelling, shown in
// the Scam_Warning. Each `names` entry is a lowercase label that the look-alike rules match (18.2),
// and each `domains` entry is a lowercase registrable domain that the brand really uses, with
// every real ending and no subdomains. Real domains never get a warning (8.2).
// Brand_List entries are not Built_In_Text.
//
// Sources for the brand names:
// - Check Point Research, "Inside the Q3 2026 Brand Phishing Report", 2026,
//   https://blog.checkpoint.com/security/inside-the-q3-2026-brand-phishing-report-microsoft-now-accounts-for-one-in-three-brand-impersonation
//   Read in task 18.1: Microsoft (33%), Apple, Google, LinkedIn, Amazon, YouTube (sixth), and
//   Dropbox (eighth). The fetched text gives no names for places 7, 9, and 10, so none are added.
// - Guardio, "Top imitated brands in phishing, Q2 2026", https://guard.io/blog/top-imitated-brands-phishing-q2-2026
//   The page did not load in task 18.1. Steam, Netflix, and WhatsApp come from the task list, and
//   the page should be checked against them when it loads.
// - Brands that target older adults, from the task 18.1 list: USPS, UPS, FedEx, DHL, Royal Mail,
//   IRS, HMRC, Medicare, Social Security, PayPal, Chase, Bank of America, Wells Fargo, Barclays,
//   HSBC, Lloyds, and Facebook.
//
// Name rules (18.2):
// - A name is a brand's distinctive label. Everyday words are never names, so "live", "outlook",
//   "office", "chase", and "steam" are not names. Their domains stay in `domains`.
// - A name of three letters or fewer (such as "ups", "dhl", "irs", "ssa", and "msn") matches only
//   as a whole label or hyphen part, with no typos. See LOOKALIKE_NO_TYPO_LABEL.
//
// Domain notes:
// - Each domain is listed only if it belongs to the brand. Country sites are listed where the
//   brand runs one. Amazon, Apple, and Google have their own country domains. Microsoft, Netflix,
//   PayPal, and the other brands here use one domain with country paths, so they have no list.
// - Google's country domains came from the reviewed false-alarm list of task 17.5, where each
//   one was a real site with Google's name. They were not re-checked one by one on google.com.
// - Not listed, because the owner or use was not confirmed: amazon.eu, dhl.co.uk, lloydsbank.com,
//   bofa.com, lloyds.com, socialsecurity.gov, and steam.com.
// - Technical addresses (task 18.3). Each one was read from the brand's own documentation, and no
//   candidate host was opened. Confirmed: office365.us, sharepoint.us, bing.net (Microsoft), and
//   dropbox-dns.com (Dropbox). Unconfirmed, so still flagged: netflix.net (a Netflix page redirects
//   to a netflix.net host, but the redirect was not followed), s-microsoft.com (not in Microsoft's
//   endpoint lists), apple-dns.cn (Apple's list has apple-dns.net only), and amazon-dss.com (no
//   Amazon source found). googll.store, oneidrive.org, bing-pe.com, and facebook-hardware.com are
//   not brand domains and stay flagged.
// - Not listed, because a very short label would warn about other sites: fb.com (its label "fb"
//   flags any host with an "fb-" part, such as fb-t-msedge.net, a Microsoft domain), me.com,
//   mac.com, and messenger.com.
// - Sign-in domains such as live.com and office.com are listed as real websites. Their everyday
//   labels are not names, so live.bbc.co.uk, live-chat.org, and office-supplies.com stay quiet.
/** A brand's display name, its look-alike names, and its real registrable domains. */
export interface Brand {
  readonly name: string;
  readonly names: readonly string[];
  readonly domains: readonly string[];
}
export const BRANDS: readonly Brand[] = [
  {
    name: 'Amazon',
    names: ['amazon'],
    domains: [
      'amazon.com', 'amazon.co.uk', 'amazon.ca', 'amazon.com.au', 'amazon.ie', 'amazon.de', 'amazon.fr', 'amazon.es',
      'amazon.it', 'amazon.in', 'amazon.co.jp', 'amazon.com.br', 'amazon.com.mx', 'amazon.nl', 'amazon.pl', 'amazon.se',
      'amazon.sg', 'amazon.ae', 'amazon.sa', 'amazon.com.tr', 'amazon.eg', 'amazon.co.za', 'amazon.dev', 'amazon.jobs',
    ],
  },
  { name: 'PayPal', names: ['paypal'], domains: ['paypal.com', 'paypal.me'] },
  {
    name: 'Apple',
    names: ['apple', 'icloud'],
    domains: ['apple.com', 'apple.com.cn', 'apple.co', 'apple.news', 'icloud.com', 'icloud.com.cn'],
  },
  {
    name: 'Microsoft',
    // "live", "outlook", and "office" are everyday words, so they are not names. "bing" and "msn"
    // are Microsoft's own product names, and "msn" is short, so it matches only as a whole label.
    names: ['microsoft', 'microsoftonline', 'office365', 'hotmail', 'onedrive', 'sharepoint', 'skype', 'xbox', 'msn', 'bing'],
    domains: [
      'microsoft.com', 'microsoftonline.com', 'live.com', 'outlook.com', 'office.com', 'office365.com', 'hotmail.com',
      'msn.com', 'bing.com', 'skype.com', 'xbox.com', 'onedrive.com', 'sharepoint.com',
      // Microsoft 365 U.S. Government GCC High endpoints list outlook.office365.us and *.sharepoint.us,
      // https://learn.microsoft.com/en-us/microsoft-365/enterprise/microsoft-365-u-s-government-gcc-high-endpoints
      'office365.us', 'sharepoint.us',
      // Microsoft 365 worldwide endpoints list c.bing.net and tse1.mm.bing.net,
      // https://learn.microsoft.com/en-us/microsoft-365/enterprise/urls-and-ip-address-ranges
      'bing.net',
    ],
  },
  {
    name: 'Google',
    names: ['google', 'gmail', 'googlemail'],
    domains: [
      'google.com', 'google.co.uk', 'google.ca', 'google.com.au', 'google.ie', 'google.de', 'google.fr', 'google.es',
      'google.it', 'google.co.in', 'google.co.jp', 'google.com.br', 'google.com.mx', 'google.org', 'google.dev',
      'google.com.co', 'gmail.com', 'googlemail.com',
      // Country domains from the task 17.5 false-alarm review.
      'google.ae', 'google.al', 'google.am', 'google.at', 'google.az', 'google.be', 'google.bg', 'google.bi',
      'google.bs', 'google.bw', 'google.by', 'google.ch', 'google.ci', 'google.cl', 'google.cn', 'google.co.bw',
      'google.co.cr', 'google.co.id', 'google.co.il', 'google.co.ke', 'google.co.kr', 'google.co.ls', 'google.co.ma',
      'google.co.mz', 'google.co.nz', 'google.co.th', 'google.co.ug', 'google.co.uz', 'google.co.ve', 'google.co.za',
      'google.co.zm', 'google.co.zw', 'google.com.ar', 'google.com.bd', 'google.com.cy', 'google.com.do',
      'google.com.ec', 'google.com.eg', 'google.com.gh', 'google.com.hk', 'google.com.jm', 'google.com.my',
      'google.com.na', 'google.com.ng', 'google.com.ni', 'google.com.np', 'google.com.pa', 'google.com.pe',
      'google.com.pg', 'google.com.ph', 'google.com.pk', 'google.com.pr', 'google.com.py', 'google.com.sa',
      'google.com.sg', 'google.com.sv', 'google.com.tr', 'google.com.tw', 'google.com.ua', 'google.com.uy',
      'google.com.vn', 'google.cz', 'google.dk', 'google.dz', 'google.ee', 'google.fi', 'google.ge', 'google.gm',
      'google.gr', 'google.gy', 'google.hn', 'google.hr', 'google.hu', 'google.im', 'google.is', 'google.jo',
      'google.kz', 'google.lt', 'google.lv', 'google.mu', 'google.mv', 'google.mw', 'google.nl', 'google.no',
      'google.pl', 'google.pt', 'google.ro', 'google.rs', 'google.ru', 'google.se', 'google.sk', 'google.si',
      'google.sn', 'google.tm', 'google.tt', 'google.us',
    ],
  },
  { name: 'Netflix', names: ['netflix'], domains: ['netflix.com'] },
  // "ups" is short, so it matches only as a whole label or hyphen part.
  { name: 'USPS', names: ['usps'], domains: ['usps.com'] },
  { name: 'UPS', names: ['ups'], domains: ['ups.com'] },
  { name: 'FedEx', names: ['fedex'], domains: ['fedex.com'] },
  { name: 'Royal Mail', names: ['royalmail'], domains: ['royalmail.com'] },
  { name: 'HMRC', names: ['hmrc'], domains: ['hmrc.gov.uk'] },
  // "chase" is an everyday word, so its names are longer labels: "chasebank" and "chaseonline".
  { name: 'Chase', names: ['chasebank', 'chaseonline'], domains: ['chase.com', 'chase.co.uk'] },
  { name: 'Bank of America', names: ['bankofamerica'], domains: ['bankofamerica.com'] },
  { name: 'Wells Fargo', names: ['wellsfargo'], domains: ['wellsfargo.com'] },
  { name: 'Barclays', names: ['barclays'], domains: ['barclays.co.uk', 'barclays.com'] },
  { name: 'Facebook', names: ['facebook'], domains: ['facebook.com'] },
  // Added in task 18.1. "lnkd" is the label of lnkd.in, the LinkedIn short link domain.
  { name: 'LinkedIn', names: ['linkedin', 'lnkd'], domains: ['linkedin.com', 'lnkd.in'] },
  { name: 'YouTube', names: ['youtube'], domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'] },
  {
    name: 'Dropbox',
    names: ['dropbox'],
    domains: [
      'dropbox.com',
      // Dropbox's official domains page lists dropbox-dns.com as a verified Dropbox domain,
      // https://help.dropbox.com/security/official-domains
      'dropbox-dns.com',
    ],
  },
  // "steam" is an everyday word, so only the two Steam domain labels are names.
  { name: 'Steam', names: ['steampowered', 'steamcommunity'], domains: ['steampowered.com', 'steamcommunity.com'] },
  { name: 'WhatsApp', names: ['whatsapp'], domains: ['whatsapp.com', 'whatsapp.net'] },
  // "dhl", "irs", and "ssa" are short, so they match only as a whole label or hyphen part.
  { name: 'DHL', names: ['dhl'], domains: ['dhl.com', 'dhl.de'] },
  { name: 'IRS', names: ['irs'], domains: ['irs.gov'] },
  { name: 'Medicare', names: ['medicare'], domains: ['medicare.gov'] },
  { name: 'Social Security', names: ['ssa', 'socialsecurity'], domains: ['ssa.gov'] },
  { name: 'HSBC', names: ['hsbc'], domains: ['hsbc.com', 'hsbc.co.uk'] },
  // "lloyds" alone is a common surname (Lloyd), so the names are the two Lloyds bank labels.
  { name: 'Lloyds', names: ['lloydsbank', 'lloydsbankinggroup'], domains: ['lloydsbank.co.uk', 'lloydsbankinggroup.com'] },
];
