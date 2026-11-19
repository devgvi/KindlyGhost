// Checks the git pre-commit hook, its installer, and its .kiro/ check (design.md "Git
// pre-commit hook"). Criteria: 16.2, 16.8, 16.16.
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const KIRO_CHECK = join(ROOT, 'tools', 'check-kiro-not-ignored.sh');
const INSTALLER = join(ROOT, 'tools', 'install-git-hooks.mjs');

let base = '';
let repo = '';
let env: NodeJS.ProcessEnv = {};

/** Runs a command in the test repository. */
function run(command: string, ...args: string[]): SpawnSyncReturns<string> {
  return spawnSync(command, args, { cwd: repo, env, encoding: 'utf8' });
}

/** Runs the hook installer in the test repository, as the npm prepare script does. */
function install(): SpawnSyncReturns<string> {
  return run(process.execPath, INSTALLER);
}

function hookFile(): string {
  return join(repo, '.git', 'hooks', 'pre-commit');
}

function git(...args: string[]): void {
  const result = run('git', ...args);
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
}

/** Writes a file in the test repository, making its folders first. */
function write(path: string, text: string): void {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'kindly-ghost-hook-'));
  repo = join(base, 'repo');
  mkdirSync(repo);
  // Leave out this machine's Git settings and ignore files, and any GIT_DIR or GIT_INDEX_FILE
  // from a hook that runs the tests, so each check sees only the rules that the test writes.
  // With no system config, core.hooksPath is not set, so Git runs .git/hooks/pre-commit itself.
  env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  Object.assign(env, { HOME: base, XDG_CONFIG_HOME: join(base, 'config'), GIT_CONFIG_NOSYSTEM: '1' });
  for (const role of ['AUTHOR', 'COMMITTER']) {
    Object.assign(env, { [`GIT_${role}_NAME`]: 'Test', [`GIT_${role}_EMAIL`]: 'test@example.com' });
  }
  git('init', '--quiet');
  write('.kiro/specs/kindly-ghost/design.md', '# Design\n');
  write('.kiro/steering/plain-language.md', '# Plain language\n');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('the .kiro/ check (16.2)', () => {
  it('lets the commit go on when Git ignores no file under .kiro/', () => {
    write('.gitignore', 'node_modules/\n.DS_Store\n');
    git('add', '.');
    write('.kiro/hooks/governor-properties.kiro.hook', '{}\n');

    const result = run('sh', KIRO_CHECK);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('lets the commit go on when a later rule un-ignores .kiro/', () => {
    write('.gitignore', '*.md\n!.kiro/**\n');

    const result = run('sh', KIRO_CHECK);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('stops the commit when .gitignore ignores .kiro/, even though Git tracks its files', () => {
    git('add', '.kiro');
    write('.gitignore', '.kiro/\n');

    const result = run('sh', KIRO_CHECK);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('.gitignore:1:.kiro/\t.kiro/specs/kindly-ghost/design.md');
    expect(result.stderr).toContain('.gitignore:1:.kiro/\t.kiro/steering/plain-language.md');
  });

  it('stops the commit when another ignore file hides a new file under .kiro/', () => {
    write('.kiro/settings/mcp.json', '{}\n');
    write('.git/info/exclude', '*.json\n');

    const result = run('sh', KIRO_CHECK);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('exclude:1:*.json\t.kiro/settings/mcp.json');
    expect(result.stderr).not.toContain('design.md');
  });
});

describe('the hook installer', () => {
  it('is the prepare script, so each clone gets the hook on npm install', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(pkg.scripts.prepare).toBe('node tools/install-git-hooks.mjs');
  });

  it('writes .git/hooks/pre-commit and changes no Git config when core.hooksPath points elsewhere', () => {
    // Stands in for Code Defender, which sets core.hooksPath in /etc/gitconfig.
    const elsewhere = join(base, 'defender-hooks');
    mkdirSync(elsewhere);
    const globalConfig = `[core]\n\thooksPath = ${elsewhere}\n`;
    writeFileSync(join(base, '.gitconfig'), globalConfig);
    const localConfig = readFileSync(join(repo, '.git', 'config'), 'utf8');

    const result = install();

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(statSync(hookFile()).mode & 0o111).toBe(0o111);
    expect(readFileSync(hookFile(), 'utf8')).toContain('exec sh tools/pre-commit.sh');
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(readFileSync(join(repo, '.git', 'config'), 'utf8')).toBe(localConfig);
    expect(readFileSync(join(base, '.gitconfig'), 'utf8')).toBe(globalConfig);
    expect(result.stdout).toContain(`run the hooks in ${elsewhere}`);
  });

  it('rewrites the hook file that it wrote before', () => {
    install();
    const fresh = readFileSync(hookFile(), 'utf8');
    writeFileSync(hookFile(), `${fresh}exit 1\n`);

    expect(install().status).toBe(0);
    expect(readFileSync(hookFile(), 'utf8')).toBe(fresh);
  });

  it('leaves a pre-commit hook that it did not write unchanged', () => {
    const own = '#!/bin/sh\necho "my own hook"\n';
    write('.git/hooks/pre-commit', own);

    const result = install();

    expect(result.status).toBe(0);
    expect(readFileSync(hookFile(), 'utf8')).toBe(own);
    expect(result.stderr).toContain('sh tools/pre-commit.sh || exit 1');
  });

  it('installs nothing outside a Git repository', () => {
    const folder = join(base, 'not-a-repo');
    mkdirSync(folder);

    const result = spawnSync(process.execPath, [INSTALLER], {
      cwd: folder,
      env: { ...env, GIT_CEILING_DIRECTORIES: base },
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no pre-commit hook was installed');
    expect(readdirSync(folder)).toEqual([]);
  });
});

describe('the pre-commit hook', () => {
  it('runs tools/pre-commit.sh from the repository, and a failure there stops the commit', () => {
    install();
    write('tools/pre-commit.sh', 'echo ran > hook-ran.txt\nexit 1\n');
    write('a.txt', 'a\n');
    git('add', 'a.txt');

    expect(run('git', 'commit', '--quiet', '-m', 'first').status).not.toBe(0);
    expect(existsSync(join(repo, 'hook-ran.txt'))).toBe(true);
    expect(run('git', 'rev-parse', '--verify', '--quiet', 'HEAD').status).not.toBe(0);

    write('tools/pre-commit.sh', 'exit 0\n');
    expect(run('git', 'commit', '--quiet', '-m', 'first').status).toBe(0);
  });

  it('runs the .kiro/ check, then every test file in tests/property/ (16.8, 16.16)', () => {
    const commands = readFileSync(join(ROOT, 'tools', 'pre-commit.sh'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    expect(commands).toEqual([
      'set -e',
      'sh tools/check-kiro-not-ignored.sh',
      'node_modules/.bin/vitest run tests/property',
    ]);
  });
});
