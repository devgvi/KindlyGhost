// npm run sprites (design.md "Kiro hooks", Requirement 15 criterion 1, 16.7): generates every
// Ghost animation state from tools/sprites/ghost-source.svg into src/ui/sprites/, with the
// states in tools/sprites/states.ts. It rewrites only the files whose text changes, and removes
// the generated files of states that no longer exist. Files in src/ui/sprites/ that it did not
// write are left alone.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERATED_MARK, renderSprites, SPRITE_OUTPUT, SPRITE_SOURCE } from './render.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUTPUT = join(ROOT, SPRITE_OUTPUT);

async function readText(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null);
}

try {
  const files = renderSprites(await readFile(join(ROOT, SPRITE_SOURCE), 'utf8'));
  await mkdir(OUTPUT, { recursive: true });
  let written = 0;
  for (const [name, text] of files) {
    const path = join(OUTPUT, name);
    if ((await readText(path)) === text) continue;
    await writeFile(path, text);
    written++;
  }
  let removed = 0;
  for (const name of await readdir(OUTPUT)) {
    if (files.has(name) || !(await readText(join(OUTPUT, name)))?.startsWith(GENERATED_MARK)) continue;
    await rm(join(OUTPUT, name));
    removed++;
  }
  const states = [...files.keys()].filter((name) => name !== 'index.ts').map((name) => name.replace(/\.ts$/, ''));
  console.log(`sprites: ${states.length} Ghost animation states in ${SPRITE_OUTPUT}/: ${states.join(', ')}.`);
  console.log(`sprites: ${written} files written, ${removed} removed.`);
} catch (error) {
  console.error(`sprites: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
