// npm run dev:browser (design.md "Recorded "stuck" sessions"). Builds the dev build into
// dist-dev/, serves the fixture pages in tests/fixtures/ and the scam pages in tests/scam-pages/
// from local servers, and starts
// Playwright's Chromium with the dev build loaded and the DevTools remote-debugging port open.
// The browser MCP server in .kiro/settings/mcp.json connects to that port, so the Kiro agent can
// replay the sessions in tests/sessions/ (see tests/sessions/README.md). Branded Google Chrome no
// longer loads unpacked extensions from the command line, so this uses Playwright's Chromium.
// It runs until you close the browser or press Ctrl+C. Add --headless to run with no window.
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext } from '@playwright/test';
import { build } from 'vite';
import { fixturePages, startFixtureServer, type FixtureServer } from '../tests/support/fixture-server.ts';

/** The DevTools port. The --cdp-endpoint in .kiro/settings/mcp.json names the same one. */
const DEBUG_PORT = 9222;
/** A fixed port, so each fixture page has the same address in every run. */
const FIXTURE_PORT = 4310;
/** The port for the scam pages in tests/scam-pages/, which are never published. */
const SCAM_PORT = 4311;
const SCAM_DIR = fileURLToPath(new URL('../tests/scam-pages', import.meta.url));
/**
 * Hosts that Chromium sends to the local server, so you can try both Scam_Warnings by hand. None
 * is on Chromium's HSTS preload list, so each works over http. The tech-support host ends in
 * .test, a name that can never be a real website (RFC 6761).
 */
const LOOKALIKE_HOSTS = ['paypa1.com', 'www.paypa1.com'] as const;
const TECH_SUPPORT_HOST = 'pc-help-desk.test';
/** The fake webmail host for the "Is this safe?" pages (task 27.4). Also a .test name. */
const WEBMAIL_HOST = 'webmail.test';
const MAPPED_HOSTS = [...LOOKALIKE_HOSTS, TECH_SUPPORT_HOST, WEBMAIL_HOST];
/** Kept apart from dist/, which a developer may have loaded in Chrome, and from dist-test/, which e2e runs rebuild. */
const DEV_DIR = fileURLToPath(new URL('../dist-dev', import.meta.url));

function isPortInUse(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
}

/**
 * Whether the browser that answers on the DevTools port is the one this script started, which
 * runs this dev build. Chromium starts without the port when another program holds it, and the
 * MCP server would then drive that other browser.
 */
async function ownsDebugPort(extensionId: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
    const targets = (await response.json()) as { url?: unknown }[];
    return targets.some(({ url }) => typeof url === 'string' && url.startsWith(`chrome-extension://${extensionId}/`));
  } catch {
    return false;
  }
}

/**
 * Starts the browser with the dev build, and checks that it holds the DevTools port. After a
 * failure it closes the browser and the local servers before it throws.
 */
async function start(servers: readonly FixtureServer[]): Promise<{ context: BrowserContext; extensionId: string }> {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: process.argv.includes('--headless'),
    // The page follows the window, which starts near the 1280 by 720 viewport of the e2e runs.
    viewport: null,
    args: [
      `--disable-extensions-except=${DEV_DIR}`,
      `--load-extension=${DEV_DIR}`,
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--host-resolver-rules=${MAPPED_HOSTS.map((host) => `MAP ${host} 127.0.0.1`).join(', ')}`,
      '--window-size=1280,800',
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).host;
    if (!(await ownsDebugPort(extensionId))) {
      throw new Error(`Port ${DEBUG_PORT} is in use by another program, such as a browser with remote debugging on. Close it and try again.`);
    }
    return { context, extensionId };
  } catch (error) {
    await context.close();
    await Promise.all(servers.map((server) => server.close()));
    throw error;
  }
}

/** Starts a local server on a fixed port, with a plain message when the port is taken. */
function serve(port: number, what: string, dir?: string): Promise<FixtureServer> {
  return startFixtureServer(port, dir).catch((error: unknown) => {
    throw isPortInUse(error) ? new Error(`Port ${port} for the ${what} is in use, maybe by another dev browser. Stop it and try again.`) : error;
  });
}

await build({
  configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
  mode: 'development',
  logLevel: 'warn',
  build: { outDir: DEV_DIR },
});

const server = await serve(FIXTURE_PORT, 'fixture pages');
const scamServer = await serve(SCAM_PORT, 'scam pages', SCAM_DIR).catch(async (error: unknown) => {
  await server.close();
  throw error;
});
const { context, extensionId } = await start([server, scamServer]);

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await context.close().catch(() => undefined);
  await Promise.all([server.close(), scamServer.close()]);
}
context.on('close', () => {
  stop().catch(() => undefined);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stop().catch(() => undefined);
  });
}

console.log(
  [
    'The Kindly Ghost dev browser is running.',
    `  DevTools endpoint for the MCP server: http://127.0.0.1:${DEBUG_PORT}`,
    `  Caregiver_Panel page: chrome-extension://${extensionId}/panel/index.html`,
    '  Fixture pages:',
    ...(await fixturePages()).map((name) => `    ${server.origin}/${name}`),
    '  Scam pages, served from tests/scam-pages/ (try both warnings by hand):',
    ...LOOKALIKE_HOSTS.map((host) => `    http://${host}:${SCAM_PORT}/phishing-login.html`),
    `    http://${TECH_SUPPORT_HOST}:${SCAM_PORT}/tech-support.html`,
    '  Fake webmail pages, to try "Is this safe?" by hand:',
    `    http://${WEBMAIL_HOST}:${SCAM_PORT}/scam-email.html`,
    `    http://${WEBMAIL_HOST}:${SCAM_PORT}/newsletter-email.html`,
    `  Only ${MAPPED_HOSTS.join(', ')} go to the local server.`,
    '  Any other address you type, such as an xn-- address or another lookalike, goes to the real internet.',
    'Close the browser or press Ctrl+C to stop.',
  ].join('\n'),
);
