// Installs the git pre-commit hook (design.md "Git pre-commit hook"). The npm prepare script
// runs this file, so each clone gets the hook on npm install.
//
// It writes one file, pre-commit, into the repository's own hooks folder: .git/hooks/, which
// linked worktrees share. It never changes Git config, so core.hooksPath stays as it is. Git
// runs that folder's hooks when core.hooksPath is not set. When core.hooksPath points at Code
// Defender's hooks, Code Defender's pre-commit hook runs .git/hooks/pre-commit too, and stops
// the commit when it fails, so both sets of checks run.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import process from 'node:process';

/** Marks a pre-commit file as one this script wrote, so a later run may replace it. */
const MARKER = '# Kindly Ghost pre-commit hook, written by tools/install-git-hooks.mjs.';

/**
 * The installed hook only calls tools/pre-commit.sh, so the checks can change in the
 * repository without a reinstall. Like Husky, it skips the checks when that file is missing,
 * for example after checking out an older commit.
 */
const HOOK = `#!/bin/sh
${MARKER}
# npm install writes this file from the prepare script. It runs tools/pre-commit.sh from the
# repository, so the checks there can change without writing this file again.
top=$(git rev-parse --show-toplevel) || exit 1
cd "$top" || exit 1
if [ ! -f tools/pre-commit.sh ]; then
  echo 'pre-commit: tools/pre-commit.sh is missing, so the Kindly Ghost checks did not run.' >&2
  exit 0
fi
exec sh tools/pre-commit.sh "$@"
`;

/** Runs a read-only git command and returns its trimmed output, or null when it fails. */
function git(...args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

function say(line) {
  process.stdout.write(`install-git-hooks: ${line}\n`);
}

function warn(line) {
  process.stderr.write(`install-git-hooks: ${line}\n`);
}

function install() {
  // --git-common-dir, not --git-path hooks: the second follows core.hooksPath, which may be
  // Code Defender's folder, and this script must not write there.
  const commonDir = git('rev-parse', '--git-common-dir');
  if (commonDir === null) {
    say('Git is missing or this folder is not in a Git repository, so no pre-commit hook was installed.');
    return;
  }
  const hooksDir = resolve(commonDir, 'hooks');
  const hookFile = join(hooksDir, 'pre-commit');
  const shown = relative(process.cwd(), hookFile);

  if (existsSync(hookFile) && !readFileSync(hookFile, 'utf8').includes(MARKER)) {
    warn(`${shown} already exists and this script did not write it, so it was left unchanged.`);
    warn('To run the Kindly Ghost checks before each commit, add this line to it: sh tools/pre-commit.sh || exit 1');
    return;
  }
  mkdirSync(hooksDir, { recursive: true });
  writeFileSync(hookFile, HOOK);
  chmodSync(hookFile, 0o755);
  say(`installed ${shown}, which runs tools/pre-commit.sh before each commit.`);

  const used = git('rev-parse', '--git-path', 'hooks');
  if (used !== null && resolve(used) !== hooksDir) {
    say(`core.hooksPath tells Git to run the hooks in ${used}, and this script leaves it unchanged.`);
    say(`The checks run only if the pre-commit hook there runs ${shown}, as Code Defender's does.`);
  }
}

install();
