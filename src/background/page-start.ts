import { SUMMON_COMMAND } from '../shared/constants.ts';
import type { PageStartReply } from '../shared/messages.ts';
import { readSettings, toTabSettings } from '../shared/settings.ts';
import { readLocal } from './storage.ts';

/** The Summon shortcut that Chrome has set now, or '' when it has none. */
export async function summonShortcut(): Promise<string> {
  const commands = await chrome.commands.getAll();
  return commands.find((command) => command.name === SUMMON_COMMAND)?.shortcut ?? '';
}

/** Answers a tab's page-start message with its settings, which hold no API key and no contacts (13.4). */
export async function answerPageStart(): Promise<PageStartReply> {
  const [{ settings }, shortcut] = await Promise.all([readLocal('settings'), summonShortcut()]);
  // Task 15.3 adds the Scam_Warning types closed for this Page_Key (8.15).
  return { settings: toTabSettings(readSettings(settings), shortcut), closedWarnings: [] };
}
