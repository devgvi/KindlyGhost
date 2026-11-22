// A small in-memory stand-in for the chrome APIs that tests need: storage, runtime messaging,
// runtime.onInstalled and onStartup, the toolbar button, commands, script injection, and the tabs and windows that tests open. It supports
// promise-style calls only, the one style the code uses. Install a fresh one per test with
// installChromeFake().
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
  /** Fired by a test that plays a browser start. */
  readonly onStartup = new FakeEvent<[]>();
  readonly onMessage = new FakeEvent<Parameters<MessageListener>>();

  /** The parts of the built manifest that the code reads. */
  getManifest(): chrome.runtime.Manifest {
    return { manifest_version: 3, name: 'Kindly Ghost', version: '0.0.0', content_scripts: [{ matches: ['<all_urls>'], js: ['content.js'] }] };
  }

  getURL(path: string): string {
    return `chrome-extension://${this.id}/${path.replace(/^\//, '')}`;
  }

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

  /** Fired by a test that plays a press of a command's shortcut. */
  readonly onCommand = new FakeEvent<[string, chrome.tabs.Tab | undefined]>();

  async getAll(): Promise<chrome.commands.Command[]> {
    return copy(this.commands) as chrome.commands.Command[];
  }
}

/** chrome.contextMenus. Like Chrome, create() throws for an id that exists, and remove() of a missing id is not an error here. */
export class FakeContextMenus {
  /** The menu items now, by id, as they were created. */
  readonly items = new Map<string, chrome.contextMenus.CreateProperties>();
  /** Every create() call that worked, in order, by id. */
  readonly created: string[] = [];
  /** Fired by a test that plays a click on a menu item. */
  readonly onClicked = new FakeEvent<[chrome.contextMenus.OnClickData, chrome.tabs.Tab | undefined]>();

  create(properties: chrome.contextMenus.CreateProperties, callback?: () => void): void {
    const id = String(properties.id);
    if (this.items.has(id)) throw new Error(`Cannot create item with duplicate id ${id}`);
    this.items.set(id, copy(properties) as chrome.contextMenus.CreateProperties);
    this.created.push(id);
    callback?.();
  }

  remove(id: string, callback?: () => void): void {
    this.items.delete(id);
    callback?.();
  }
}

/** The toolbar button. */
export class FakeAction {
  /** Fired by a test that plays a click on the toolbar button. */
  readonly onClicked = new FakeEvent<[chrome.tabs.Tab]>();
  /** Every popup set with setPopup(), in order, and each openPopup() call as "open". */
  readonly calls: string[] = [];
  /** When true, openPopup() rejects, as Chrome does without a focused window. */
  openFails = false;

  async setPopup({ popup }: { popup: string; tabId?: number }): Promise<void> {
    this.calls.push(`popup:${popup}`);
  }

  async openPopup(): Promise<void> {
    this.calls.push('open');
    if (this.openFails) throw new Error('Could not find an active browser window.');
  }
}

/** Browser windows that a test opens, all of type "normal". */
export class FakeWindows {
  /** The options of every window opened with create(). */
  readonly created: chrome.windows.CreateData[] = [];
  private readonly windows = new Map<number, chrome.windows.Window>();

  async create(data: chrome.windows.CreateData): Promise<chrome.windows.Window> {
    this.created.push(copy(data) as chrome.windows.CreateData);
    return { id: 1000 + this.created.length, state: 'normal', type: 'popup', focused: true, alwaysOnTop: false, incognito: false };
  }

  /** Opens a window with the given state. */
  open(id: number, state: `${chrome.windows.WindowState}` = 'normal'): void {
    this.windows.set(id, { id, state, type: 'normal', focused: false, alwaysOnTop: false, incognito: false });
  }

  setState(id: number, state: `${chrome.windows.WindowState}`): void {
    const entry = this.windows.get(id);
    if (entry === undefined) throw new Error(`No window with id: ${id}.`);
    entry.state = state;
  }

  async get(windowId: number): Promise<chrome.windows.Window> {
    const entry = this.windows.get(windowId);
    if (entry === undefined) throw new Error(`No window with id: ${windowId}.`);
    return copy(entry) as chrome.windows.Window;
  }

  async getAll(): Promise<chrome.windows.Window[]> {
    return [...this.windows.values()].map((entry) => copy(entry) as chrome.windows.Window);
  }
}

export interface TabOptions {
  id: number;
  windowId: number;
  /** Left out for a Page that the extension may not read, such as a chrome:// page. */
  url?: string;
  /** Whether the tab becomes its window's active tab. Defaults to true, as for a new tab. */
  active?: boolean;
}

/** Tabs that a test opens. Each tab has a content script that answers messages, unless it is in `silent`. */
export class FakeTabs {
  readonly onRemoved = new FakeEvent<[number, chrome.tabs.OnRemovedInfo]>();
  readonly onReplaced = new FakeEvent<[number, number]>();
  /** Fired by a test, as Chrome fires it with { status: 'loading' } when a tab starts a navigation that commits. */
  readonly onUpdated = new FakeEvent<[number, chrome.tabs.OnUpdatedInfo, chrome.tabs.Tab]>();
  /** Every message sent with sendMessage(), in order. */
  readonly sent: { tabId: number; message: unknown }[] = [];
  /** Tabs with no content script, so sendMessage() rejects as it does in Chrome. */
  readonly silent = new Set<number>();
  /** The address of every tab that code opened with create(), in order. */
  readonly created: (string | undefined)[] = [];
  private readonly tabs = new Map<number, chrome.tabs.Tab>();

  /** Opens a tab with the address, as chrome.tabs.create() does, in window 1. */
  async create(properties: { url?: string }): Promise<chrome.tabs.Tab> {
    this.created.push(properties.url);
    const id = 1_000 + this.created.length;
    this.open({ id, windowId: 1, url: properties.url });
    return this.peek(id);
  }

  open({ id, windowId, url, active = true }: TabOptions): void {
    const index = [...this.tabs.values()].filter((tab) => tab.windowId === windowId).length;
    this.tabs.set(id, {
      id,
      windowId,
      url,
      index,
      active: false,
      highlighted: false,
      selected: false,
      pinned: false,
      incognito: false,
      discarded: false,
      autoDiscardable: true,
      frozen: false,
      groupId: -1,
      lastAccessed: 0,
      status: 'complete',
    });
    if (active) this.activate(id);
  }

  /** Makes the tab its window's active tab. */
  activate(tabId: number): void {
    const target = this.find(tabId);
    for (const tab of this.tabs.values()) {
      if (tab.windowId !== target.windowId) continue;
      tab.active = tab.highlighted = tab.selected = tab === target;
    }
  }

  /** Moves the tab to another URL, or to a Page that the extension may not read. */
  navigate(tabId: number, url: string | undefined): void {
    this.find(tabId).url = url;
  }

  /** Closes the tab, makes the last other tab in its window active, and fires onRemoved. */
  close(tabId: number): void {
    const tab = this.find(tabId);
    this.tabs.delete(tabId);
    const others = [...this.tabs.values()].filter((other) => other.windowId === tab.windowId);
    const next = others.at(-1);
    if (tab.active && next?.id !== undefined) this.activate(next.id);
    this.onRemoved.dispatch(tabId, { windowId: tab.windowId, isWindowClosing: others.length === 0 });
  }

  /** A copy of the tab as it is now, such as for a MessageSender. */
  peek(tabId: number): chrome.tabs.Tab {
    return copy(this.find(tabId)) as chrome.tabs.Tab;
  }

  async get(tabId: number): Promise<chrome.tabs.Tab> {
    return this.peek(tabId);
  }

  /** Supports the `active` and `windowId` filters. */
  async query(info: Pick<chrome.tabs.QueryInfo, 'active' | 'windowId'>): Promise<chrome.tabs.Tab[]> {
    return [...this.tabs.values()]
      .filter((tab) => (info.active === undefined || tab.active === info.active) && (info.windowId === undefined || tab.windowId === info.windowId))
      .map((tab) => copy(tab) as chrome.tabs.Tab);
  }

  /** Records the message, and answers as a content script that calls sendResponse() with nothing. */
  async sendMessage(tabId: number, message: unknown): Promise<undefined> {
    this.sent.push({ tabId, message: copy(message) });
    if (!this.tabs.has(tabId) || this.silent.has(tabId)) {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    }
    return undefined;
  }

  private find(tabId: number): chrome.tabs.Tab {
    const tab = this.tabs.get(tabId);
    if (tab === undefined) throw new Error(`No tab with id: ${tabId}.`);
    return tab;
  }
}

/** chrome.scripting. Injection works in any open tab except the ones in `refused`, as Chrome refuses a chrome:// page. */
export class FakeScripting {
  /** The options of every executeScript() call, in order. */
  readonly injected: chrome.scripting.ScriptInjection<unknown[], unknown>[] = [];
  /** Tabs that refuse injection. */
  readonly refused = new Set<number>();
  /** Called after each injection that works, such as to give the tab a listener. */
  onInjected: (tabId: number) => void = () => undefined;

  constructor(private readonly tabs: FakeTabs) {}

  async executeScript(injection: chrome.scripting.ScriptInjection<unknown[], unknown>): Promise<chrome.scripting.InjectionResult[]> {
    this.injected.push(copy(injection) as chrome.scripting.ScriptInjection<unknown[], unknown>);
    const { tabId } = injection.target;
    await this.tabs.get(tabId);
    if (this.refused.has(tabId)) throw new Error('Cannot access contents of the page.');
    this.onInjected(tabId);
    return [{ frameId: 0, documentId: 'document', result: undefined }];
  }
}

export interface ChromeFake {
  storage: { local: FakeStorageArea; session: FakeStorageArea; onChanged: FakeEvent<[Changes, string]> };
  runtime: FakeRuntime;
  action: FakeAction;
  commands: FakeCommands;
  contextMenus: FakeContextMenus;
  tabs: FakeTabs;
  windows: FakeWindows;
  scripting: FakeScripting;
}

/** Puts a fresh fake on globalThis.chrome. Remove it with vi.unstubAllGlobals(). */
export function installChromeFake(): ChromeFake {
  const onChanged = new FakeEvent<[Changes, string]>();
  const tabs = new FakeTabs();
  const fake: ChromeFake = {
    storage: {
      local: new FakeStorageArea((changes) => onChanged.dispatch(changes, 'local')),
      session: new FakeStorageArea((changes) => onChanged.dispatch(changes, 'session')),
      onChanged,
    },
    runtime: new FakeRuntime(),
    action: new FakeAction(),
    commands: new FakeCommands(),
    contextMenus: new FakeContextMenus(),
    tabs,
    windows: new FakeWindows(),
    scripting: new FakeScripting(tabs),
  };
  vi.stubGlobal('chrome', fake);
  return fake;
}
