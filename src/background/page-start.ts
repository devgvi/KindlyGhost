import { SUMMON_COMMAND } from '../shared/constants.ts';
import type { PageStartReply } from '../shared/messages.ts';
import { readSettings, toTabSettings } from '../shared/settings.ts';
import { readLocal } from './storage.ts';

/** Answers a tab's page-start message with its settings, which hold no API key and no contacts (13.4). */
export async function answerPageStart(): Promise<PageStartReply> {
  const [{ settings }, commands] = await Promise.all([readLocal('settings'), chrome.commands.getAll()]);
  const summonShortcut = commands.find((command) => command.name === SUMMON_COMMAND)?.shortcut ?? '';
  // Task 15.3 adds the Scam_Warning types closed for this Page_Key (8.15).
  return { settings: toTabSettings(readSettings(settings), summonShortcut), closedWarnings: [] };
}
