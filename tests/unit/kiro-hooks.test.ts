// Checks the Kiro hooks in .kiro/hooks/ and the npm scripts that they run (design.md "Kiro
// hooks"). tests/unit/sprites.test.ts checks the sprites script. Criteria: 16.5, 16.7.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SPRITE_OUTPUT, SPRITE_SOURCE } from '../../tools/sprites/render.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Reads and parses a JSON file in the repository. */
function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

/** The Interruption_Governor's property test files: properties 1 to 4, plus 10 to 12. */
const GOVERNOR_PROPERTY_FILES = [1, 2, 3, 4, 10, 11, 12].map(
  (n) => `tests/property/property-${String(n).padStart(2, '0')}.test.ts`,
);

describe('npm run test:governor', () => {
  it('runs vitest on the seven Governor property files and no others', () => {
    const { scripts } = readJson('package.json') as { scripts: Record<string, string | undefined> };
    const [command, mode, ...files] = (scripts['test:governor'] ?? '').trim().split(/\s+/);

    expect([command, mode]).toEqual(['vitest', 'run']);
    expect(files).toEqual(GOVERNOR_PROPERTY_FILES);
    for (const file of files) expect(existsSync(join(ROOT, file)), file).toBe(true);
  });
});

describe('the Governor properties hook (16.5)', () => {
  // The v1 hook format from kiro.dev/docs/hooks. Kiro IDE 1.x no longer runs .kiro.hook files.
  const HOOK_FILE = '.kiro/hooks/governor-properties.json';

  it('runs npm run test:governor as a shell command when a matching file is saved', () => {
    expect(readJson(HOOK_FILE)).toEqual({
      version: 'v1',
      hooks: [
        {
          name: 'Governor properties',
          description: expect.any(String),
          trigger: 'PostFileSave',
          matcher: expect.any(String),
          action: { type: 'command', command: 'npm run test:governor' },
        },
      ],
    });
  });

  it('matches files under src/governor/, as relative or absolute paths with either separator, and no others', () => {
    const { hooks } = readJson(HOOK_FILE) as { hooks: { matcher?: string }[] };
    const matcher = new RegExp(hooks[0]?.matcher ?? '');

    for (const path of [
      'src/governor/decide.ts',
      'src/governor/rules/budget.ts',
      '/Users/dev/Kindly-Ghost/src/governor/state.ts',
      'C:\\Users\\dev\\Kindly-Ghost\\src\\governor\\decide.ts',
    ]) {
      expect(matcher.test(path), path).toBe(true);
    }
    for (const path of [
      'src/shared/constants.ts',
      'src/background/governor-host.ts',
      'src/governors/decide.ts',
      'tests/property/property-01.test.ts',
      'tests/unit/governor-decide.test.ts',
    ]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });
});

describe('the Sprite regeneration hook (16.7)', () => {
  const HOOK_FILE = '.kiro/hooks/sprite-regeneration.json';

  it('runs npm run sprites as a shell command when a matching file is saved', () => {
    expect(readJson(HOOK_FILE)).toEqual({
      version: 'v1',
      hooks: [
        {
          name: 'Sprite regeneration',
          description: expect.any(String),
          trigger: 'PostFileSave',
          matcher: expect.any(String),
          action: { type: 'command', command: 'npm run sprites' },
        },
      ],
    });
  });

  it('matches only the Ghost_Sprite_Source that npm run sprites reads, as a relative or absolute path with either separator', () => {
    const { hooks } = readJson(HOOK_FILE) as { hooks: { matcher?: string }[] };
    const matcher = new RegExp(hooks[0]?.matcher ?? '');

    for (const path of [
      SPRITE_SOURCE,
      'tools\\sprites\\ghost-source.svg',
      '/Users/dev/Kindly-Ghost/tools/sprites/ghost-source.svg',
      'C:\\Users\\dev\\Kindly-Ghost\\tools\\sprites\\ghost-source.svg',
    ]) {
      expect(matcher.test(path), path).toBe(true);
    }
    for (const path of [
      'tools/sprites/states.ts',
      'tools/sprites/ghost-source.svg.bak',
      'tools/sprites/old-ghost-source.svg',
      'mytools/sprites/ghost-source.svg',
      'ghost-source.svg',
      // The generator's output, so the hook never sets itself off.
      `${SPRITE_OUTPUT}/index.ts`,
    ]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });
});

describe('the Ghost_UI axe scan hook (16.6)', () => {
  const HOOK_FILE = '.kiro/hooks/ghost-ui-axe.json';

  it('runs npm run test:axe when a matching file is saved, created, or deleted', () => {
    const hook = (trigger: string): unknown => ({
      name: expect.any(String),
      description: expect.any(String),
      trigger,
      matcher: expect.any(String),
      action: { type: 'command', command: 'npm run test:axe' },
    });
    expect(readJson(HOOK_FILE)).toEqual({
      version: 'v1',
      hooks: [hook('PostFileSave'), hook('PostFileCreate'), hook('PostFileDelete')],
    });
  });

  it('matches files under src/ui/, as relative or absolute paths with either separator, and no others', () => {
    const { hooks } = readJson(HOOK_FILE) as { hooks: { matcher?: string }[] };
    for (const { matcher } of hooks) {
      const pattern = new RegExp(matcher ?? '');
      for (const path of ['src/ui/bubble.ts', 'src/ui/sprites/idle.ts', '/Users/dev/Kindly-Ghost/src/ui/overlay.ts', 'C:\\dev\\src\\ui\\styles.ts']) {
        expect(pattern.test(path), path).toBe(true);
      }
      for (const path of ['src/panel/panel.ts', 'src/uikit/a.ts', 'tests/e2e/axe.spec.ts', 'mysrc/ui/bubble.ts']) {
        expect(pattern.test(path), path).toBe(false);
      }
    }
  });

  it('has npm run test:axe run the axe scan in Playwright', () => {
    const { scripts } = readJson('package.json') as { scripts: Record<string, string | undefined> };
    expect(scripts['test:axe']).toBe('playwright test tests/e2e/axe.spec.ts');
    expect(existsSync(join(ROOT, 'tests/e2e/axe.spec.ts'))).toBe(true);
  });
});
