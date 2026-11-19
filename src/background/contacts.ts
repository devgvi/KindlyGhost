// The contacts reply (design.md "Messages between contexts", "Ask someone I trust"; 9.2, 9.7).
// TabSettings carry no Caregiver contact details (13.4), so a tab asks for them only when the
// User activates the Ask_Someone_Button.
import type { ContactsReply } from '../shared/messages.ts';
import { readSettings } from '../shared/settings.ts';
import { readLocal } from './storage.ts';

/** The saved Caregiver contact details. A missing or invalid detail comes back empty. */
export async function answerContacts(): Promise<ContactsReply> {
  const { settings } = await readLocal('settings');
  return { ...readSettings(settings).caregiver };
}
