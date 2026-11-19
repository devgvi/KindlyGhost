// Checks how the Watcher knows the Ghost_UI host (src/shared/ghost-host.ts), in plain Node.
// Criteria: 1.6.
import { afterEach, expect, it } from 'vitest';
import { isGhostHost, setGhostHost } from '../../src/shared/ghost-host.ts';

afterEach(() => {
  setGhostHost(null);
});

it('knows no host before the overlay records one', () => {
  for (const target of [null, undefined, {}]) expect(isGhostHost(target)).toBe(false);
});

it('matches only the recorded host, by identity, until the overlay clears it', () => {
  const host = { localName: 'div' };
  setGhostHost(host);
  expect(isGhostHost(host)).toBe(true);
  expect(isGhostHost({ localName: 'div' })).toBe(false);
  expect(isGhostHost(null)).toBe(false);
  setGhostHost(null);
  expect(isGhostHost(host)).toBe(false);
});
