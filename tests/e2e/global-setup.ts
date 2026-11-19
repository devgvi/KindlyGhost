import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { OPEN_SHADOW_BUILD_MODE } from '../../src/ui/build-mode.ts';
/**
 * The folder that the end-to-end tests load the extension from. It is kept apart from
 * dist/, which a developer may have loaded in Chrome.
 */
export const EXTENSION_DIR = fileURLToPath(new URL('../../dist-test', import.meta.url));
/**
 * The axe test build, whose Ghost_UI has an open shadow root, so axe-core and Playwright locators
 * can reach inside it (design.md "Accessibility checks"). Only axe.spec.ts and keyboard.spec.ts use it.
 */
export const AXE_EXTENSION_DIR = fileURLToPath(new URL('../../dist-axe', import.meta.url));
/** Builds the extension once before the end-to-end tests, so they never run a stale build. */
export default async function globalSetup(): Promise<void> {
  const configFile = fileURLToPath(new URL('../../vite.config.ts', import.meta.url));
  await build({ configFile, logLevel: 'warn', build: { outDir: EXTENSION_DIR } });
  await build({ configFile, logLevel: 'warn', mode: OPEN_SHADOW_BUILD_MODE, build: { outDir: AXE_EXTENSION_DIR } });
}
