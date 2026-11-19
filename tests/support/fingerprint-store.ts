// An in-memory FingerprintStore (src/watcher/repeated-error.ts) for tests. It plays one tab: the
// fingerprints and the note of a sent form last across the documents that a test loads in it,
// as the tab's TabRecord in the service worker does (task 4.6). It keeps the fingerprints as
// given, not hashed, so tests can check what reaches the store.
import type { FingerprintStore } from '../../src/watcher/repeated-error.ts';

export interface MemoryFingerprintStore extends FingerprintStore {
  /** The fingerprints that the tab has seen, by Page_Key. */
  readonly prints: ReadonlyMap<string, ReadonlySet<string>>;
}

export function createMemoryFingerprintStore(): MemoryFingerprintStore {
  const prints = new Map<string, Set<string>>();
  let submitted = false;
  return {
    prints,
    remember(pageKey, fingerprints) {
      const seen = prints.get(pageKey) ?? new Set<string>();
      prints.set(pageKey, seen);
      let before = 0;
      for (const print of fingerprints) {
        if (seen.has(print)) before += 1;
        else seen.add(print);
      }
      return Promise.resolve(before);
    },
    noteSubmit() {
      submitted = true;
    },
    takeSubmit() {
      const answer = submitted;
      submitted = false;
      return Promise.resolve(answer);
    },
  };
}
