// A local web server for the fixture pages in tests/fixtures/, so the end-to-end tests and the
// dev browser (tools/dev-browser.ts) never load a Page from the network. It listens on
// 127.0.0.1 only. GET and HEAD serve a file from tests/fixtures/. A POST to a fixture page
// stands in for the site's server: it reads the form's body to the end, keeps none of it, and
// sends the browser back to the page with ?sent=1, so the page can show what the site says
// after a try, such as a sign-in error after a reload (Requirement 1 criterion 3).
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, isAbsolute, join, relative } from 'node:path';

// From import.meta.dirname, because Vite rewrites new URL(path, import.meta.url) in jsdom tests.
export const FIXTURES_DIR = join(import.meta.dirname, '..', 'fixtures');

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export interface FixtureServer {
  /** The server's origin, such as http://127.0.0.1:4310. */
  readonly origin: string;
  /** Stops the server and closes its open connections. */
  close(): Promise<void>;
}

/** The fixture pages, by file name, in tests/fixtures/. */
export async function fixturePages(): Promise<string[]> {
  return (await readdir(FIXTURES_DIR)).filter((name) => name.endsWith('.html')).sort();
}

/** The file in tests/fixtures/ that a request path names, or null when it names none. */
async function fixtureFile(dir: string, pathname: string): Promise<string | null> {
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = join(dir, path);
  const inside = relative(dir, file);
  if (path.includes('\0') || inside === '' || inside.startsWith('..') || isAbsolute(inside)) return null;
  try {
    return (await stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

function reply(response: ServerResponse, status: number, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  response.end();
}

async function handle(dir: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
  const file = await fixtureFile(dir, pathname);
  if (file === null) {
    request.resume();
    reply(response, 404);
    return;
  }
  switch (request.method) {
    case 'GET':
    case 'HEAD':
      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      if (request.method === 'HEAD') response.end();
      else createReadStream(file).on('error', () => response.destroy()).pipe(response);
      return;
    case 'POST':
      // The body holds what the replay typed.
      request.resume();
      request.once('end', () => reply(response, 303, { Location: `${pathname}?sent=1` }));
      return;
    default:
      request.resume();
      reply(response, 405, { Allow: 'GET, HEAD, POST' });
  }
}

/**
 * Starts serving tests/fixtures/, or another folder such as tests/scam-pages/, on 127.0.0.1.
 * Port 0, the default, takes any free port, so test workers that run at the same time never clash.
 */
export async function startFixtureServer(port = 0, dir = FIXTURES_DIR): Promise<FixtureServer> {
  const server = createServer((request, response) => {
    handle(dir, request, response).catch(() => {
      if (!response.headersSent) reply(response, 500);
      else response.destroy();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port: actualPort } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
