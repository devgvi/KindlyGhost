// The captions of the demo video (task 26.2), in the order they show (task 41.1: the story first). tools/record-demo.ts shows
// each one at the bottom of its scene. The narration (tools/demo-narration.ts, task 26.3) has
// a line for each scene. Each caption is one plain sentence at grade 7 or lower.
export interface Caption {
  /** What the scene's step calls it, as record-demo.ts says it. */
  readonly id: string;
  /** The name of the scene, as in record-demo.ts. */
  readonly scene: string;
  readonly caption: string;
}

export const CAPTIONS: readonly Caption[] = [
  // Task 41.1: the story. The slides have no caption bar, because their own words are on screen. Each scene on a page shows
  // what the person does first, then a fact about how the Ghost works at the key moment.
  { id: 'gov-ask', scene: 'Real website: gov.uk', caption: 'The little Ghost waits in the corner of every page.' },
  { id: 'gov-answer', scene: 'Real website: gov.uk', caption: 'Gemini online writes these answers. It stays off until someone turns it on.' },
  { id: 'gov-example', scene: 'Real website: gov.uk', caption: 'Recorded example answer. The Ghost lights up "Start now".' },
  { id: 'passport-copy', scene: 'The passport form', caption: 'Our own copy of the form. No real details are sent.' },
  { id: 'passport-wait', scene: 'The passport form', caption: 'She types nothing for 15 seconds.' },
  { id: 'passport-offer', scene: 'The passport form', caption: 'A long pause or three quick clicks bring the Ghost.' },
  { id: 'summary', scene: 'The passport form', caption: 'It says what the page wants, then points to each box.' },
  { id: 'shop-ask', scene: 'Real website: amazon.co.uk', caption: 'She asks for what she wants, not for a part of the page.' },
  { id: 'shop-answer', scene: 'Real website: amazon.co.uk', caption: 'With "Read my words out loud" on, the Ghost speaks its answer.' },
  { id: 'shop-example', scene: 'Real website: amazon.co.uk', caption: 'Recorded example answer. The Ghost lights up the search box.' },
  { id: 'parcel-email', scene: 'A fake PayPal', caption: 'People over 60 in the United States lost $7.7 billion to online crime in 2025.' },
  { id: 'fake', scene: 'A fake PayPal', caption: 'The address is paypa1.com, with a number 1.' },
  { id: 'ask-someone', scene: 'A fake PayPal', caption: 'Her text has no password or card number.' },
  { id: 'sms-open', scene: 'A fake PayPal', caption: 'Her text app opens with the message. The number is blurred.' },
  { id: 'sms-sent', scene: 'A fake PayPal', caption: 'Margaret presses Send in her own text app.' },
  // Task 43.1: original local pages for the no-brand public submission video.
  { id: 'submission-passport-ask', scene: 'Government passport service', caption: 'The little Ghost waits in the corner of every page.' },
  { id: 'submission-passport-answer', scene: 'Government passport service', caption: 'Online answer. The Ghost lights up "Start application".' },
  { id: 'submission-gift-ask', scene: 'Gift shop', caption: 'She asks for what she wants, not for a part of the page.' },
  { id: 'submission-gift-answer', scene: 'Gift shop', caption: 'Online answer. The Ghost lights up the search box.' },
  { id: 'submission-message', scene: 'A suspicious message', caption: 'Margaret asks, "Is this safe?" The Ghost checks the email.' },
  { id: 'submission-message-safe', scene: 'A suspicious message', caption: 'It asks for gift cards and gives a 24-hour deadline.' },
  { id: 'submission-text-preview', scene: 'A suspicious message', caption: 'Margaret presses "Ask someone I trust." The Ghost prepares this text to Anna.' },
  { id: 'submission-sms-open', scene: 'A suspicious message', caption: 'Margaret checks the short text before she sends it.' },
  { id: 'submission-sms-sent', scene: 'A suspicious message', caption: 'Margaret decides to press Send herself.' },
  // The full tour only (--full).
  { id: 'form-copy', scene: 'Stuck on a form', caption: 'Our own copy of a form. No real details are sent.' },
  { id: 'offer', scene: 'Stuck on a form', caption: 'The same error twice, so the Ghost offers help once.' },
  { id: 'form-summary', scene: 'Stuck on a form', caption: 'It says what the page wants, then points to each box.' },
  { id: 'corner', scene: 'Always there', caption: 'The Ghost waits in the corner of the page.' },
  { id: 'hello', scene: 'Always there', caption: 'Click it, and the Ghost says hello.' },
  { id: 'error', scene: 'A page error', caption: 'When the page says no, the Ghost says why.' },
  { id: 'ask', scene: 'Ask the Ghost', caption: 'Ask a question, and the Ghost points to the answer.' },
  { id: 'details', scene: 'My details', caption: 'Save your postcode once. The Ghost shows it on the right step.' },
  { id: 'copy', scene: 'My details', caption: 'Press "Copy your postcode", then paste it yourself.' },
  { id: 'selection', scene: 'Ask the Ghost about this', caption: 'Select words that are hard to read, then ask the Ghost.' },
  { id: 'explain', scene: 'Ask the Ghost about this', caption: 'It explains them in plain words.' },
  { id: 'cookies', scene: 'Careful with passwords and cards', caption: 'The Ghost helps with cookies and warns you about passwords.' },
  { id: 'card', scene: 'Careful with passwords and cards', caption: 'Before you type a card number, check the address bar.' },
  { id: 'nagging', scene: 'No nagging', caption: 'Say no once, and the Ghost stays quiet.' },
  { id: 'quiet', scene: 'No nagging', caption: 'Quiet mode turns offers off.' },
  { id: 'tech-support', scene: 'Warnings', caption: 'Real companies do not lock your screen and ask you to call.' },
  { id: 'real', scene: 'Warnings', caption: 'A real address. No warning.' },
  { id: 'safe', scene: 'Is this safe?', caption: 'Not sure about a message? Press "Is this safe?"' },
  { id: 'safe-signs', scene: 'Is this safe?', caption: 'The Ghost shows the signs, with words from the message.' },
  { id: 'safe-trust', scene: 'Is this safe?', caption: 'Then it helps you ask someone you trust.' },
  { id: 'settings', scene: 'Settings', caption: 'Someone you trust can set up the Ghost for you.' },
  { id: 'nhs-ask', scene: 'Real website: nhs.uk', caption: 'She asks about what she wants to do.' },
  { id: 'nhs-answer', scene: 'Real website: nhs.uk', caption: 'The Ghost can only point at something that is on the page.' },
  { id: 'real-news', scene: 'Real website: bbc.co.uk', caption: 'A real news website. We ask where to sign in.' },
  { id: 'real-age', scene: 'Real website: ageuk.org.uk', caption: 'A real charity website. We ask where to search.' },
  { id: 'real-bank', scene: 'Real website: nationwide.co.uk', caption: 'A real bank website. We ask where to log in.' },
];
