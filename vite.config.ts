import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import { manifest } from './manifest.config.ts';
import { CLOUD_STUB_BUILD_MODE, CLOUD_STUB_ORIGIN } from './src/helper/cloud-endpoint.ts';

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * The content scripts that the manifest names, by output file. Chrome runs manifest
 * content scripts as classic scripts, not modules, so each one is bundled on its own
 * as an IIFE with no shared chunks.
 */
const CONTENT_SCRIPTS: Record<string, string> = {
  'content.js': fromRoot('src/content.ts'),
};

/**
 * The manifest for a Vite mode. The cloud-stub test build may also connect to the local stub
 * server; every other build, the release build included, uses manifest.config.ts as it is.
 */
function manifestFor(mode: string): chrome.runtime.ManifestV3 {
  if (mode !== CLOUD_STUB_BUILD_MODE) return manifest;
  const policy = manifest.content_security_policy.extension_pages.replace(
    'connect-src',
    `connect-src ${CLOUD_STUB_ORIGIN}`,
  );
  return { ...manifest, content_security_policy: { extension_pages: policy } };
}

/** Writes the manifest from manifest.config.ts into the build output. */
function emitManifest(): Plugin {
  let mode = '';
  return {
    name: 'kindly-ghost:manifest',
    configResolved(config) {
      mode = config.mode;
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.json',
        source: `${JSON.stringify(manifestFor(mode), null, 2)}\n`,
      });
    },
  };
}

/** After the main build, bundles each content script into the same output folder. */
function buildContentScripts(): Plugin {
  let main: ResolvedConfig;
  return {
    name: 'kindly-ghost:content-scripts',
    apply: 'build',
    configResolved(config) {
      main = config;
    },
    async closeBundle() {
      for (const [fileName, entry] of Object.entries(CONTENT_SCRIPTS)) {
        await build({
          configFile: false,
          root: main.root,
          mode: main.mode,
          logLevel: main.logLevel,
          publicDir: false,
          build: {
            outDir: main.build.outDir,
            emptyOutDir: false,
            lib: { entry, formats: ['iife'], name: 'kindlyGhost', fileName: () => fileName },
          },
        });
      }
    },
  };
}

// Builds the extension pages and the service worker as ES modules, then the content scripts.
export default defineConfig({
  root: fromRoot('src'),
  publicDir: false,
  plugins: [emitManifest(), buildContentScripts()],
  build: {
    outDir: fromRoot('dist'),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: {
        background: fromRoot('src/background/index.ts'),
        panel: fromRoot('src/panel/index.html'),
        restricted: fromRoot('src/popup/restricted.html'),
        offscreen: fromRoot('src/offscreen/index.html'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
