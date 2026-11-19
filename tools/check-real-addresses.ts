// npm run check:addresses (task 17.5, Requirements 8.1, 8.2, 16.11). It downloads the OpenPhish
// community feed and the Tranco top sites, turns each URL into a host name with new URL(), and
// runs lookalikeBrand() from src/scam/lookalike.ts on each host. It never opens, fetches, or
// resolves a host from the feed; the only network calls are the two list downloads.
// Phishing hosts are never printed or saved: the output has counts and Brand_List names only.
// Top-site hosts are printed, since they are real sites. The script uses the built-in rules only,
// not the Caregiver's trusted websites.
import { BRANDS, type Brand } from '../src/scam/brands.ts';
import { lookalikeBrand, skeleton } from '../src/scam/lookalike.ts';

const OPENPHISH_URL = 'https://openphish.com/feed.txt';
const TRANCO_LATEST_URL = 'https://tranco-list.eu/api/lists/date/latest';
const TOP_SITES = 10_000;
const TIMEOUT_MS = 120_000;

/** Downloads text, or throws a message that names the list and the address. */
async function download(url: string, what: string): Promise<string> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    throw new Error(`Could not download ${what} from ${url} (${reason}). Check the connection and run the check again.`, { cause: error });
  }
}

/** The current Tranco list id and its CSV download address, from the Tranco API. */
async function latestTrancoList(): Promise<{ listId: string; downloadUrl: string }> {
  const text = await download(TRANCO_LATEST_URL, 'the Tranco list id');
  let latest: unknown;
  try {
    latest = JSON.parse(text);
  } catch {
    throw new Error(`The Tranco API at ${TRANCO_LATEST_URL} did not return JSON. Run the check again later.`);
  }
  const record = latest as { list_id?: unknown; download?: unknown };
  if (typeof record.list_id !== 'string' || typeof record.download !== 'string') {
    throw new Error(`The Tranco API at ${TRANCO_LATEST_URL} gave no list id or download address.`);
  }
  return { listId: record.list_id, downloadUrl: record.download };
}

/** The host names of the URLs in one line each. Lines that are not URLs are counted and skipped. */
function hostsOf(lines: readonly string[]): { hosts: Set<string>; lines: number; skipped: number } {
  const hosts = new Set<string>();
  let count = 0;
  let skipped = 0;
  for (const line of lines) {
    const text = line.trim();
    if (text === '') continue;
    count += 1;
    try {
      hosts.add(new URL(text).hostname);
    } catch {
      skipped += 1;
    }
  }
  return { hosts, lines: count, skipped };
}

/** Each Brand_List brand with its names folded to skeletons. */
const BRAND_SKELETONS: readonly { brand: Brand; labels: readonly string[] }[] = BRANDS.map((brand) => ({
  brand,
  labels: [...new Set(brand.names)].map(skeleton),
}));

/** The Brand_List brands whose label appears as a substring of the host's skeleton. */
function brandsNamedBy(hostname: string): string[] {
  const hostSkeleton = hostname.split('.').map(skeleton).join('.');
  return BRAND_SKELETONS.filter(({ labels }) => labels.some((label) => hostSkeleton.includes(label))).map(({ brand }) => brand.name);
}

async function main(): Promise<void> {
  const openphish = await download(OPENPHISH_URL, 'the OpenPhish community feed');
  const phishing = hostsOf(openphish.split('\n'));

  const tranco = await latestTrancoList();
  const csv = await download(tranco.downloadUrl, `the Tranco top ${TOP_SITES.toLocaleString('en-US')} list`);
  const rows = csv.split('\n').filter((line) => line.trim() !== '').slice(0, TOP_SITES);
  const topDomains = rows.map((line) => line.split(',')[1]?.trim() ?? '').filter((domain) => domain !== '');
  const top = hostsOf(topDomains.map((domain) => `https://${domain}/`));

  console.log(`Real-address check, ${new Date().toISOString().slice(0, 10)}`);
  console.log(`OpenPhish feed: ${phishing.lines} URLs, ${phishing.hosts.size} unique hosts, ${phishing.skipped} lines skipped (not URLs).`);
  console.log(`Tranco list ${tranco.listId}: top ${rows.length} sites, ${top.hosts.size} unique hosts.`);

  // Phishing hosts: counts only, and the Brand_List brand names that they name.
  let caught = 0;
  let named = 0;
  let namedCaught = 0;
  const perBrand = new Map<string, { named: number; caught: number }>();
  for (const host of phishing.hosts) {
    const isCaught = lookalikeBrand(host, BRANDS) !== null;
    if (isCaught) caught += 1;
    const names = brandsNamedBy(host);
    if (names.length === 0) continue;
    named += 1;
    if (isCaught) namedCaught += 1;
    for (const name of names) {
      const entry = perBrand.get(name) ?? { named: 0, caught: 0 };
      entry.named += 1;
      if (isCaught) entry.caught += 1;
      perBrand.set(name, entry);
    }
  }
  const total = phishing.hosts.size;
  const percent = (part: number, whole: number): string => (whole === 0 ? '0.0' : ((100 * part) / whole).toFixed(1));
  console.log('');
  console.log('Phishing hosts (OpenPhish)');
  console.log(`  Total: ${total}`);
  console.log(`  Caught by lookalikeBrand(): ${caught} (${percent(caught, total)}%)`);
  console.log(`  Name a Brand_List brand anywhere in the host: ${named}, of which caught: ${namedCaught} (${percent(namedCaught, named)}%)`);
  for (const [name, entry] of [...perBrand.entries()].sort((a, b) => b[1].named - a[1].named)) {
    console.log(`    ${name}: ${entry.named} named, ${entry.caught} caught`);
  }

  // Top sites: every host that is flagged is printed, since these are real sites.
  const falsePositives: string[] = [];
  for (const host of top.hosts) {
    const brand = lookalikeBrand(host, BRANDS);
    if (brand !== null) falsePositives.push(`${host} (${brand.name})`);
  }
  console.log('');
  console.log('Top sites (Tranco)');
  console.log(`  Total: ${top.hosts.size}`);
  console.log(`  Falsely flagged: ${falsePositives.length}`);
  for (const line of falsePositives) console.log(`    ${line}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The real-address check failed.');
  process.exitCode = 1;
}
