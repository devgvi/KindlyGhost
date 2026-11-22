// The captions of the demo video (task 26.2), in the order they show. tools/record-demo.ts shows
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
  { id: 'corner', scene: 'Always there', caption: 'The Ghost waits in the corner of the page.' },
  { id: 'hello', scene: 'Always there', caption: 'Click it, and the Ghost says hello.' },
  { id: 'offer', scene: 'Stuck on a form', caption: 'When you get stuck, the Ghost offers to help.' },
  { id: 'summary', scene: 'Stuck on a form', caption: 'It says what the page wants, then points to each box.' },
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
  { id: 'fake', scene: 'A fake PayPal', caption: 'A fake address. The Ghost warns you.' },
  { id: 'ask-someone', scene: 'A fake PayPal', caption: 'It helps you ask someone you trust.' },
  { id: 'tech-support', scene: 'A fake tech-support alert', caption: 'Real companies do not lock your screen and ask you to call.' },
  { id: 'real', scene: 'The real PayPal', caption: 'A real address. No warning.' },
  { id: 'safe', scene: 'Is this safe?', caption: 'Not sure about a message? Press "Is this safe?"' },
  { id: 'safe-signs', scene: 'Is this safe?', caption: 'The Ghost shows the signs, with words from the message.' },
  { id: 'safe-trust', scene: 'Is this safe?', caption: 'Then it helps you ask someone you trust.' },
  { id: 'settings', scene: 'Settings', caption: 'Someone you trust can set up the Ghost for you.' },
];
