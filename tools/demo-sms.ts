// The local text-message app shown after "Ask someone I trust" in the demo video (task 42.3).
// The extension itself opens an sms: link. The recorder never sends a real text: it shows this local,
// clearly labelled stand-in of the phone's own text app, using the same recipient and message from the link.
// Nothing here runs at import, so unit tests can load it.

/** The recipient and message that an sms: link holds. */
export interface SmsLink {
  readonly phone: string;
  readonly body: string;
}

/** Reads the phone and the body of an sms: link, or null when it is not a usable sms: link. */
export function parseSmsLink(href: string): SmsLink | null {
  try {
    const url = new URL(href);
    if (url.protocol !== 'sms:') return null;
    const phone = url.pathname.replace(/[^+\d]/g, '');
    const body = url.searchParams.get('body') ?? '';
    return phone === '' || body.trim() === '' ? null : { phone, body };
  } catch {
    return null;
  }
}

/** A local demo text-app address, carrying the same safe fake phone and message as the sms: link. */
export function smsDemoUrl(appUrl: string, href: string): string | null {
  const sms = parseSmsLink(href);
  if (sms === null) return null;
  const app = new URL(appUrl);
  app.searchParams.set('to', sms.phone);
  app.searchParams.set('body', sms.body);
  return app.href;
}
