import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import type { Rule } from 'eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import type { Node as EsNode } from 'estree';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const SRC_DIR = fileURLToPath(new URL('./src', import.meta.url));

/**
 * Globals that plain Node lacks: the DOM and other browser-only APIs, plus the extension
 * API. src/governor/ and src/shared/ must not use them, so their tests run in plain Node
 * (design.md "Source layout", Requirement 3 criterion 11).
 */
const NOT_IN_PLAIN_NODE = new Set([
  ...Object.keys(globals.browser).filter((name) => !(name in globals.node) && !(name in globals.builtin)),
  ...Object.keys(globals.webextensions),
  'navigator',
  'localStorage',
  'sessionStorage',
]);

/**
 * Field and key properties that only isFilled() in src/watcher/fields.ts may read, so the
 * Watcher never learns what the User types or enters (Requirement 1 criterion 6, 6.1).
 */
const USER_INPUT_PROPERTIES = [
  'key',
  'code',
  'data',
  'value',
  'valueAsNumber',
  'valueAsDate',
  'checked',
  'selectedIndex',
  'selectedOptions',
  'files',
];

const NO_SYNC = 'Use chrome.storage.local or chrome.storage.session. Settings must not sync (Requirement 13 criterion 3).';

/** Reports imports in src/governor/ that resolve anywhere but src/governor/ or src/shared/. */
const governorImports: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: 'Allow src/governor/ to import only from src/governor/ and src/shared/.' },
    messages: {
      outside: 'src/governor/ may import only from src/shared/ (design.md "Source layout"), not "{{source}}".',
    },
    schema: [],
  },
  create(context) {
    const check = (source: EsNode | null | undefined): void => {
      if (!source) return;
      const specifier = source.type === 'Literal' && typeof source.value === 'string' ? source.value : '';
      const target = specifier.startsWith('.')
        ? relative(SRC_DIR, resolve(dirname(context.filename), specifier))
        : '';
      const folder = target.split(sep)[0];
      if (folder !== 'governor' && folder !== 'shared') {
        context.report({ node: source, messageId: 'outside', data: { source: specifier || '(computed)' } });
      }
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};

export default defineConfig(
  globalIgnores(['dist/', 'dist-test/', 'dist-dev/', 'dist-axe/', 'test-results/', 'playwright-report/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Applies to all code. A later block that sets no-restricted-syntax replaces this list,
    // so add new selectors here instead.
    files: ['**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "MemberExpression[object.property.name='storage'][property.name='sync']", message: NO_SYNC },
        { selector: "MemberExpression[object.property.name='storage'][property.value='sync']", message: NO_SYNC },
        {
          selector: "VariableDeclarator[init.property.name='storage'] > ObjectPattern > Property[key.name='sync']",
          message: NO_SYNC,
        },
      ],
    },
  },
  {
    files: ['src/governor/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[...NOT_IN_PLAIN_NODE].map((name) => ({
          name,
          message: 'src/governor/ and src/shared/ run in plain Node, so they cannot use the DOM or the chrome API.',
        })),
      ],
    },
  },
  {
    files: ['src/governor/**/*.ts'],
    plugins: { 'kindly-ghost': { rules: { 'governor-imports': governorImports } } },
    rules: { 'kindly-ghost/governor-imports': 'error' },
  },
  {
    files: ['src/watcher/**/*.ts'],
    ignores: ['src/watcher/fields.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...USER_INPUT_PROPERTIES.map((property) => ({
          property,
          message: 'The Watcher must not read what the User types or enters. Only isFilled() in src/watcher/fields.ts reads field state.',
        })),
      ],
    },
  },
);
