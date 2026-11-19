// Checks that only the axe test build opens the Ghost_UI's shadow root, and that the release
// build stays closed (design.md "Accessibility checks", Test build).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OPEN_SHADOW_BUILD_MODE, shadowRootModeFor } from '../../src/ui/build-mode.ts';
import { SHADOW_ROOT_MODE } from '../../src/ui/overlay.ts';

describe('shadowRootModeFor', () => {
  it('opens the shadow root only in the axe test build', () => {
    expect(shadowRootModeFor(OPEN_SHADOW_BUILD_MODE)).toBe('open');
    for (const mode of ['production', 'development', 'test', 'AXE', '', undefined]) {
      expect(shadowRootModeFor(mode), String(mode)).toBe('closed');
    }
  });

  it('keeps the release build closed: npm run build uses the default production mode', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(scripts.build).not.toMatch(/--mode|-m\b/);
    expect(readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')).not.toMatch(/\bmode\s*:\s*['"]/);
    expect(SHADOW_ROOT_MODE).toBe('closed');
  });
});
