// Checks the design's ESLint rules (design.md "Source layout", "Watcher", and "Manifest permissions").
// Criteria: 1.6, 3.11, 6.1, 13.3.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) });

/** Lints code as if it were the file at filePath, and returns the ids of the rules that report it. */
async function reports(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  const fatal = messages.find((message) => message.fatal);
  if (fatal) throw new Error(`The sample does not parse: ${fatal.message}`);
  return messages.map((message) => message.ruleId ?? '');
}

beforeAll(async () => {
  await eslint.calculateConfigForFile('src/governor/decide.ts');
}, 30_000);

describe('src/governor/ imports only src/shared/ (3.11)', () => {
  const rule = 'kindly-ghost/governor-imports';

  it.each([
    "import { prune } from './state.ts';",
    "import type { GovernorState } from '../shared/types.ts';",
    "export { decide } from './decide.ts';",
  ])('allows %s', async (code) => {
    expect(await reports('src/governor/decide.ts', code)).not.toContain(rule);
  });

  it.each([
    "import { watch } from '../watcher/events.ts';",
    "import type { BubbleState } from '../ui/bubble.ts';",
    "export * from '../helper/router.ts';",
    "import fc from 'fast-check';",
    "import { readFile } from 'node:fs/promises';",
    "const host = await import('../background/index.ts');",
  ])('rejects %s', async (code) => {
    expect(await reports('src/governor/decide.ts', code)).toContain(rule);
  });
});

describe('src/governor/ and src/shared/ use neither the DOM nor chrome (3.11)', () => {
  const rule = 'no-restricted-globals';

  it.each([
    ['src/governor/decide.ts', 'export const title = () => document.title;'],
    ['src/governor/state.ts', 'export const width = () => window.innerWidth;'],
    ['src/shared/settings.ts', "export const read = () => chrome.storage.local.get('settings');"],
    ['src/shared/outline.ts', 'export const isField = (node: unknown) => node instanceof HTMLInputElement;'],
  ])('rejects the DOM or chrome in %s', async (file, code) => {
    expect(await reports(file, code)).toContain(rule);
  });

  it.each([
    ['src/shared/page-key.ts', 'export const host = (url: URL) => url.hostname;'],
    ['src/watcher/outline.ts', 'export const title = () => document.title;'],
  ])('allows %s', async (file, code) => {
    expect(await reports(file, code)).not.toContain(rule);
  });
});

describe('the Watcher reads no keys or field values outside isFilled() (1.6, 6.1)', () => {
  const rule = 'no-restricted-properties';

  it.each([
    'export const pressed = (event: KeyboardEvent) => event.key;',
    'export const pressed = ({ code }: KeyboardEvent) => code;',
    'export const typed = (event: InputEvent) => event.data;',
    'export const entered = (field: HTMLInputElement) => field.value;',
    'export const ticked = (box: HTMLInputElement) => box.checked;',
  ])('rejects %s', async (code) => {
    expect(await reports('src/watcher/events.ts', code)).toContain(rule);
  });

  it('allows isFilled() in src/watcher/fields.ts to read field state', async () => {
    const code = "export const isFilled = (field: HTMLInputElement) => field.value !== '';";
    expect(await reports('src/watcher/fields.ts', code)).not.toContain(rule);
  });

  it.each(['src/watcher/repeated-error.ts', 'src/watcher/forms/fields.ts', 'src/watcher/fields-old.ts'])(
    'exempts src/watcher/fields.ts alone, so %s may not read field state',
    async (file) => {
      const code = "export const isFilled = (field: HTMLInputElement) => field.value !== '';";
      expect(await reports(file, code)).toContain(rule);
    },
  );

  it('allows code outside the Watcher to read keys, such as the Ghost_UI checking for Esc', async () => {
    const code = "export const isEsc = (event: KeyboardEvent) => event.key === 'Escape';";
    expect(await reports('src/ui/keys.ts', code)).not.toContain(rule);
  });
});

describe('no code uses chrome.storage.sync (13.3)', () => {
  const rule = 'no-restricted-syntax';

  it.each([
    "chrome.storage.sync.get('settings');",
    "chrome.storage['sync'].set({ quietMode: true });",
    'const { sync } = chrome.storage;',
  ])('rejects %s', async (code) => {
    expect(await reports('src/background/storage.ts', code)).toContain(rule);
  });

  it('allows chrome.storage.local', async () => {
    expect(await reports('src/background/storage.ts', "chrome.storage.local.get('settings');")).not.toContain(rule);
  });
});
