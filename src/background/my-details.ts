// The my-details reply (task 27.6; 5.15, 5.16, 6.1, 13.4). TabSettings carry none of the User's
// own details, so a tab asks for one kind of detail only when a step's Target_Element matches it.
// The worker answers only this extension's own content script, in the top frame of a tab where
// the User is being helped (a Speech_Bubble or Show_Me_Mode is shown), and gives back that one
// detail as a string. It never gives the whole object, and it logs and caches nothing.
import type { MyDetailsMessage, MyDetailsReply } from '../shared/messages.ts';
import { readSettings } from '../shared/settings.ts';
import type { DetailKind } from '../shared/types.ts';
import { inTurn, parseTabRecord } from './governor-host.ts';
import { readLocal, readSession } from './storage.ts';

const KINDS: readonly string[] = ['fullName', 'street', 'city', 'postcode', 'phone', 'email'] satisfies DetailKind[];

/** Whether the sender is this extension's content script in a tab's top frame, and not one of the extension's own pages. */
function fromContentScript(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || sender.tab?.id === undefined || sender.frameId !== 0) return false;
  if (sender.url?.startsWith(chrome.runtime.getURL('')) === true) return false;
  return sender.documentLifecycle === undefined || sender.documentLifecycle === 'active';
}

/** Whether the User is being helped in the tab now: its Speech_Bubble is shown, or Show_Me_Mode runs. */
async function helping(tabId: number): Promise<boolean> {
  // In turn, so the report that opened the bubble is saved before this reads it.
  const { tabs } = await inTurn(() => readSession('tabs'));
  if (typeof tabs !== 'object' || tabs === null || !Object.hasOwn(tabs, String(tabId))) return false;
  const record = parseTabRecord((tabs as Record<string, unknown>)[String(tabId)]);
  return record !== null && (record.bubbleShown || record.guiding);
}

/**
 * The saved detail of one kind, or an empty string when none is saved. Returns undefined, so the
 * message gets no reply, for any other sender, for a tab that is not being helped, and for a kind
 * that is not one of the six.
 */
export function answerMyDetails(message: MyDetailsMessage, sender: chrome.runtime.MessageSender): Promise<MyDetailsReply> | undefined {
  if (!fromContentScript(sender) || typeof message.kind !== 'string' || !KINDS.includes(message.kind)) return undefined;
  const tabId = sender.tab?.id;
  if (tabId === undefined) return undefined;
  return (async () => {
    if (!(await helping(tabId))) return '';
    const { settings } = await readLocal('settings');
    return readSettings(settings).myDetails[message.kind];
  })();
}
