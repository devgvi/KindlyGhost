import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/**
 * The folder that the end-to-end tests load the extension from. It is kept apart from
 * dist/, which a developer may have loaded in Chrome.
 */
export const EXTENSION_DIR = fileURLToPath(new URL('../../dist-test', import.meta.url));

/** Builds the extension once before the end-to-end tests, so they never run a stale build. */
export default async function globalSetup(): Promise<void> {
  await build({
    configFile: fileURLToPath(new URL('../../vite.config.ts', import.meta.url)),
    logLevel: 'warn',
    build: { outDir: EXTENSION_DIR },
  });
}
