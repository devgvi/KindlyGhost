// Checks the built manifest against design.md "Manifest permissions".
// Criteria: 4.2, 12.8, 13.8, 15.3.
import { access, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';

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
    for (const text of shown) expect(findMicrosoftMarks(text), text).toEqual([]);
  });

  it('Summons the Ghost from the toolbar button, which has no popup (4.2)', () => {
    expect(manifest.action).not.toHaveProperty('default_popup');
  });

  it('declares the summon-ghost shortcut as Alt+Shift+H (4.2)', () => {
    expect(manifest.commands?.['summon-ghost']?.suggested_key).toEqual({ default: 'Alt+Shift+H' });
  });

  it('declares the explain-selection shortcut as Alt+Shift+E, with a modifier key (task 27.5)', () => {
    expect(manifest.commands?.['explain-selection']).toEqual({
      suggested_key: { default: 'Alt+Shift+E' },
      description: 'Ask the Ghost about the selected text',
    });
  });

  it('opens the Caregiver_Panel in its own tab (13.8)', () => {
    expect(manifest.options_ui).toEqual({ page: 'panel/index.html', open_in_tab: true });
  });

  it('requests only storage, scripting, offscreen, and contextMenus, with host access to every URL', () => {
    expect([...(manifest.permissions ?? [])].sort()).toEqual(['contextMenus', 'offscreen', 'scripting', 'storage']);
    expect(manifest.host_permissions).toEqual(['<all_urls>']);
    expect(manifest).not.toHaveProperty('optional_permissions');
  });

  it('asks for no microphone access (12.8)', () => {
    expect(JSON.stringify(manifest)).not.toMatch(/microphone|audioCapture/i);
  });
  it('calls getUserMedia only in the settings page and the offscreen recorder (12.8, task 23.2)', async () => {
    const files = await readdir(outDir, { recursive: true, withFileTypes: true });
    const users: string[] = [];
    for (const file of files.filter((entry) => entry.isFile() && entry.name.endsWith('.js'))) {
      const code = await readFile(join(file.parentPath, file.name), 'utf8');
      if (code.includes('getUserMedia')) users.push(file.name);
    }
    expect(users.sort()).toEqual(['offscreen.js', 'panel.js']);
    const content = await readFile(join(outDir, 'content.js'), 'utf8');
    expect(content).not.toMatch(/getUserMedia|MediaRecorder/);
  });

  it('injects one content script at document_start in the top frame of every Page', () => {
    expect(manifest.content_scripts).toEqual([
      { matches: ['<all_urls>'], js: ['content.js'], run_at: 'document_start', all_frames: false },
    ]);
  });

  it('runs the service worker as an ES module', () => {
    expect(manifest.background).toEqual({ service_worker: 'background.js', type: 'module' });
  });

  it('lets extension pages connect only to the extension and to the Gemini API (7.7)', () => {
    const directives = cspDirectives(manifest.content_security_policy?.extension_pages ?? '');
    expect(directives.get('connect-src')).toEqual(["'self'", 'https://generativelanguage.googleapis.com']);
  });

  it('holds no local stub address in any file of the release build', async () => {
    const files = await readdir(outDir, { recursive: true, withFileTypes: true });
    const texts = files.filter((file) => file.isFile() && /\.(js|json|html)$/.test(file.name));
    expect(texts.length).toBeGreaterThan(0);
    for (const file of texts) {
      const code = await readFile(join(file.parentPath, file.name), 'utf8');
      expect(code, file.name).not.toMatch(/localhost|127\.0\.0\.1/);
    }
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
