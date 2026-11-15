// Checks that no shared data or message type can carry a form field value.
// Criteria: 6.1 to 6.3.
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';

it.each(['types.ts', 'messages.ts'])('src/shared/%s declares no property for a value', async (file) => {
  const source = await readFile(new URL(`../../src/shared/${file}`, import.meta.url), 'utf8');
  expect(source).not.toMatch(/\b(?:value|values|fieldValue|input)\??\s*:/i);
});
