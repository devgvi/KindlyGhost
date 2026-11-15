import pkg from './package.json' with { type: 'json' };
import { SUMMON_COMMAND, SUMMON_SUGGESTED_KEY } from './src/shared/constants.ts';

/**
 * The extension manifest. vite.config.ts writes it to manifest.json in the build output.
 * design.md "Manifest permissions" gives the reason for each key.
 */
export const manifest = {
  manifest_version: 3,
  name: 'Kindly Ghost',
  version: pkg.version,
  description:
    'Kindly Ghost helps you step by step when a website is hard to use. It also warns you when a page might be a scam.',
  // No default_popup: a click on the toolbar button fires action.onClicked, which Summons the Ghost.
  action: {
    default_title: 'Kindly Ghost',
  },
  background: {
    service_worker: 'background.js',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['content.js'],
      run_at: 'document_start',
      all_frames: false,
    },
  ],
  options_ui: {
    page: 'panel/index.html',
    open_in_tab: true,
  },
  commands: {
    [SUMMON_COMMAND]: {
      suggested_key: { default: SUMMON_SUGGESTED_KEY },
      description: 'Ask Kindly Ghost for help with this page',
    },
  },
  permissions: ['storage', 'scripting'],
  host_permissions: ['<all_urls>'],
  content_security_policy: {
    extension_pages:
      "script-src 'self'; object-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com",
  },
} satisfies chrome.runtime.ManifestV3;
