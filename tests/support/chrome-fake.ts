// A small in-memory stand-in for the chrome APIs that tests need: storage, runtime messaging,
// runtime.onInstalled, and commands. It supports promise-style calls only, the one style the
// code uses. Install a fresh one per test with installChromeFake().
import { vi } from 'vitest';

type Changes = Record<string, chrome.storage.StorageChange>;
type MessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => unknown;

/** A Chrome event that a test can fire with dispatch(). */
export class FakeEvent<A extends unknown[], R = unknown> {
  private readonly listeners = new Set<(...args: A) => R>();

  addListener(listener: (...args: A) => R): void {
    this.listeners.add(listener);
  }

  removeListener(listener: (...args: A) => R): void {
    this.listeners.delete(listener);
  }

  hasListener(listener: (...args: A) => R): boolean {
    return this.listeners.has(listener);
  }

  hasListeners(): boolean {
    return this.listeners.size > 0;
  }

  /** Calls every listener in the order they were added, and returns what each returned. */
  dispatch(...args: A): R[] {
    return [...this.listeners].map((listener) => listener(...args));
  }
}

/** Copies a value the way Chrome stores it: as JSON, so only plain data survives. */
const copy = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown;

/** An in-memory chrome.storage area that fires onChanged like the real one. */
export class FakeStorageArea {
  readonly onChanged = new FakeEvent<[Changes]>();
  private readonly items = new Map<string, unknown>();

  constructor(private readonly notify: (changes: Changes) => void) {}

  async get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};
    if (keys === null || keys === undefined) {
      for (const [key, value] of this.items) result[key] = copy(value);
      return result;
    }
    const defaults = typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
    const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    for (const name of names) {
      if (this.items.has(name)) result[name] = copy(this.items.get(name));
      else if (Object.hasOwn(defaults, name)) result[name] = defaults[name];
    }
    return result;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    const changes: Changes = {};
    for (const [key, value] of Object.entries(items)) {
      if (value === undefined) continue;
      const newValue = copy(value);
      changes[key] = { oldValue: this.items.get(key), newValue };
      this.items.set(key, newValue);
    }
    this.fire(changes);
  }

  async remove(keys: string | string[]): Promise<void> {
    const changes: Changes = {};
    for (const key of typeof keys === 'string' ? [keys] : keys) {
      if (!this.items.has(key)) continue;
      changes[key] = { oldValue: this.items.get(key) };
      this.items.delete(key);
    }
    this.fire(changes);
  }

  async clear(): Promise<void> {
    await this.remove([...this.items.keys()]);
  }

  private fire(changes: Changes): void {
    if (Object.keys(changes).length === 0) return;
    this.onChanged.dispatch(changes);
    this.notify(changes);
  }
}

export class FakeRuntime {
  readonly id = 'kindly-ghost-test';
  readonly onInstalled = new FakeEvent<[chrome.runtime.InstalledDetails]>();
  readonly onMessage = new FakeEvent<Parameters<MessageListener>>();

  /**
   * Delivers a message to the onMessage listeners, as a content script or extension page
   * would, and resolves with the first response, or with undefined when no listener answers.
   */
  sendMessage(message: unknown, sender: chrome.runtime.MessageSender = { id: this.id }): Promise<unknown> {
    return new Promise((resolve) => {
      let answered = false;
      const sendResponse = (response?: unknown): void => {
        if (answered) return;
        answered = true;
        resolve(response);
      };
      const results = this.onMessage.dispatch(message, sender, sendResponse);
      if (!answered && !results.includes(true)) resolve(undefined);
    });
  }
}

export class FakeCommands {
  /** What chrome.commands.getAll() returns. Tests may change it. */
  commands: chrome.commands.Command[] = [
    { name: 'summon-ghost', shortcut: 'Alt+Shift+H', description: 'Ask Kindly Ghost for help with this page' },
  ];

  async getAll(): Promise<chrome.commands.Command[]> {
    return copy(this.commands) as chrome.commands.Command[];
  }
}

export interface ChromeFake {
  storage: { local: FakeStorageArea; session: FakeStorageArea; onChanged: FakeEvent<[Changes, string]> };
  runtime: FakeRuntime;
  commands: FakeCommands;
}

/** Puts a fresh fake on globalThis.chrome. Remove it with vi.unstubAllGlobals(). */
export function installChromeFake(): ChromeFake {
  const onChanged = new FakeEvent<[Changes, string]>();
  const fake: ChromeFake = {
    storage: {
      local: new FakeStorageArea((changes) => onChanged.dispatch(changes, 'local')),
      session: new FakeStorageArea((changes) => onChanged.dispatch(changes, 'session')),
      onChanged,
    },
    runtime: new FakeRuntime(),
    commands: new FakeCommands(),
  };
  vi.stubGlobal('chrome', fake);
  return fake;
}
