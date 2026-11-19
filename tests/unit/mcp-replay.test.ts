// Checks the setup for replaying the recorded sessions through MCP (design.md "Recorded "stuck"
// sessions"): the browser MCP server in .kiro/settings/mcp.json, which must hold no keys or
// tokens, and the local server for the fixture pages, which the replays use instead of the
// network. Criterion: 16.9.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from '../support/fixture-server.ts';

describe('the browser MCP server in .kiro/settings/mcp.json', () => {
  it('runs a pinned Playwright MCP release with npx, connected to the dev browser, with no keys or tokens', () => {
    const path = fileURLToPath(new URL('../../.kiro/settings/mcp.json', import.meta.url));
    // The whole file is matched, so a new env, headers, or URL entry, where a secret could go, fails.
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      mcpServers: {
        playwright: {
          command: 'npx',
          args: ['-y', expect.stringMatching(/^@playwright\/mcp@\d+\.\d+\.\d+$/), '--cdp-endpoint=http://127.0.0.1:9222'],
          disabled: false,
          autoApprove: [],
        },
      },
    });
  });
});

describe('the fixture server', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer();
  });
  afterAll(async () => {
    await server.close();
  });

  it('serves a fixture page from 127.0.0.1', async () => {
    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    const response = await fetch(`${server.origin}/cookie-login.html`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(await response.text()).toContain('id="sign-in-form"');
  });

  it("answers a form sent to a page with that page again, with ?sent=1, as the site's server would", async () => {
    const response = await fetch(`${server.origin}/cookie-login.html`, {
      method: 'POST',
      body: new URLSearchParams({ email: '1111' }),
      redirect: 'manual',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/cookie-login.html?sent=1');
  });

  it('serves nothing outside tests/fixtures/', async () => {
    for (const path of ['/..%2Fsessions%2Fcookie-login.json', '/..%2F..%2Fpackage.json', '/missing.html', '/']) {
      expect((await fetch(`${server.origin}${path}`)).status, path).toBe(404);
    }
  });
});
