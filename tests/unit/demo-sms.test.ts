// Checks the local visual stand-in for the phone text app in the demo video (task 42.3). It never opens an sms: app or sends a message.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { smsUrl } from '../../src/ui/caregiver-message.ts';
import { parseSmsLink, smsDemoUrl } from '../../tools/demo-sms.ts';

describe('the demo text message', () => {
  it('keeps the recipient and message from the Ghost\'s sms link in the local phone-app address', () => {
    const href = smsUrl('+44 7700 900 123', "I'm on paypa1.com and it asks for a password. Is it OK to go on?");
    expect(parseSmsLink(href)).toEqual({ phone: '+447700900123', body: "I'm on paypa1.com and it asks for a password. Is it OK to go on?" });
    const app = new URL(smsDemoUrl('http://127.0.0.1:4173/sms-app.html', href) ?? '');
    expect(app.pathname).toBe('/sms-app.html');
    expect(app.searchParams.get('to')).toBe('+447700900123');
    expect(app.searchParams.get('body')).toBe("I'm on paypa1.com and it asks for a password. Is it OK to go on?");
    expect(parseSmsLink('mailto:anna@example.com')).toBeNull();
    expect(smsDemoUrl('http://127.0.0.1/sms-app.html', 'not a link')).toBeNull();
  });

  it('shows a local text app with a blurred fake number and a User Send button', () => {
    const page = readFileSync(new URL('../fixtures/sms-app.html', import.meta.url), 'utf8');
    expect(page).toContain('A demo of your phone\'s text app');
    expect(page).toContain('filter: blur(5px)');
    expect(page).toContain('id="send-sms"');
    expect(page).toContain('Message sent to Anna.');
    expect(page).not.toContain('mailto:');
  });
});
