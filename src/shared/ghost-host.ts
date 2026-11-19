/**
 * The Ghost_UI host element. The overlay (task 8.3) records it here when it creates it, the
 * Watcher ignores events aimed at it, and the Page_Outline builder skips it (design.md
 * "Watcher"). Events from inside the host's closed shadow root reach Page-level listeners
 * aimed at the host itself, so one check covers the whole Ghost_UI.
 *
 * The host is known by identity, not by a tag name or an attribute, so a Page cannot copy a
 * marker to make the Watcher ignore its own elements or to hide its text from the
 * Page_Outline. The type is `object`, not Element, so src/shared/ still runs in plain Node.
 */
let ghostHost: object | null = null;

/** Records the Ghost_UI host element, or null when the overlay removes it for good. */
export function setGhostHost(host: object | null): void {
  ghostHost = host;
}

/** True when the target is the Ghost_UI host element. */
export function isGhostHost(target: unknown): boolean {
  return ghostHost !== null && target === ghostHost;
}
