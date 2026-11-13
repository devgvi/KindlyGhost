// Checks the built manifest against design.md "Manifest permissions".
// Criteria: 4.2, 12.8, 13.8, 15.3.
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Microsoft_Mark (requirements.md glossary): "Microsoft", "Office Assistant", the names of
 * the Office Assistant characters, and the paperclip emoji, in any letter case and also
 * inside a longer word. Character names: https://en.wikipedia.org/wiki/Office_Assistant
 */
const MICROSOFT_MARKS = [
  'Microsoft',
  'Office Assistant',
  'Clippit',
  'Clippy',
  'The Dot',
  'The Genius',
  'Hoverbot',
  'Kairu',
  'Office Logo',
  'Mother Nature',
  'Power Pup',
  'Scribble',
  'Will',
  'F1',
  'Links',
  'Rocky',
  'Merlin',
  'Bosgrove',
  'Earl',
  'Max',
  'Saeko Sensei',
  'The Monkey King',
  'Manma-chan',
  '📎',
];

function microsoftMarksIn(text: string): string[] {
  const lower = text.toLowerCase();
  return MICROSOFT_MARKS.filter((mark) => lower.includes(mark.toLowerCase()));
}

function cspDirectives(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const directive of policy.split(';')) {
    const [name, ...values] = directive.trim().split(/\s+/);
    if (name) directives.set(name, values);
  }
  return directives;
}

const configFile = fileURLToPath(new URL('../../vite.config.ts', import.meta.url));
let outDir = '';
let manifest: chrome.runtime.ManifestV3;

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'kindly-ghost-build-'));
  await build({ configFile, logLevel: 'silent', build: { outDir } });
  manifest = JSON.parse(await readFile(join(outDir, 'manifest.json'), 'utf8'));
}, 60_000);

afterAll(async () => {
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

describe('built manifest', () => {
  it('is a Manifest V3 extension named Kindly Ghost, with the same toolbar title (15.3)', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('Kindly Ghost');
    expect(manifest.action?.default_title).toBe('Kindly Ghost');
  });

  it('keeps every Microsoft_Mark out of the text that Chrome shows (15.3)', () => {
    const shown = [
      manifest.name,
      manifest.short_name,
      manifest.description,
      manifest.action?.default_title,
      ...Object.values(manifest.commands ?? {}).map((command) => command.description),
    ].filter((text) => text !== undefined);
    expect(shown.length).toBeGreaterThan(0);
    for (const text of shown) expect(microsoftMarksIn(text), text).toEqual([]);
  });

  it('Summons the Ghost from the toolbar button, which has no popup (4.2)', () => {
    expect(manifest.action).not.toHaveProperty('default_popup');
  });

  it('declares the summon-ghost shortcut as Alt+Shift+H (4.2)', () => {
    expect(manifest.commands?.['summon-ghost']?.suggested_key).toEqual({ default: 'Alt+Shift+H' });
  });

  it('opens the Caregiver_Panel in its own tab (13.8)', () => {
    expect(manifest.options_ui).toEqual({ page: 'panel/index.html', open_in_tab: true });
  });

  it('requests only storage and scripting, with host access to every URL', () => {
    expect([...(manifest.permissions ?? [])].sort()).toEqual(['scripting', 'storage']);
    expect(manifest.host_permissions).toEqual(['<all_urls>']);
    expect(manifest).not.toHaveProperty('optional_permissions');
  });

  it('asks for no microphone access (12.8)', () => {
    expect(JSON.stringify(manifest)).not.toMatch(/microphone|audioCapture/i);
  });

  it('injects one content script at document_start in the top frame of every Page', () => {
    expect(manifest.content_scripts).toEqual([
      { matches: ['<all_urls>'], js: ['content.js'], run_at: 'document_start', all_frames: false },
    ]);
  });

  it('runs the service worker as an ES module', () => {
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
  });

  it('lets extension pages connect only to the extension and the Gemini API', () => {
    const directives = cspDirectives(manifest.content_security_policy?.extension_pages ?? '');
    expect(directives.get('connect-src')).toEqual([
      "'self'",
      'https://generativelanguage.googleapis.com',
    ]);
  });

  it('lists no web_accessible_resources', () => {
    expect(manifest).not.toHaveProperty('web_accessible_resources');
  });

  it('names only files that the build wrote', async () => {
    const files = [
      manifest.background?.service_worker,
      manifest.options_ui?.page,
      ...(manifest.content_scripts ?? []).flatMap((script) => script.js ?? []),
    ].filter((file) => file !== undefined);
    expect(files).toHaveLength(3);
    for (const file of files) await expect(access(join(outDir, file))).resolves.toBeUndefined();
  });

  it('builds each content script as a classic script, because Chrome cannot load it as a module', async () => {
    for (const file of (manifest.content_scripts ?? []).flatMap((script) => script.js ?? [])) {
      const code = await readFile(join(outDir, file), 'utf8');
      expect(() => new Script(code, { filename: file })).not.toThrow();
    }
  });
});
