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
  { id: 'offer', scene: 'Stuck on a form', caption: 'When you get stuck, the Ghost offers to help.' },
  { id: 'summary', scene: 'Stuck on a form', caption: 'It says what the page wants, then points to each box.' },
  { id: 'error', scene: 'A page error', caption: 'When the page says no, the Ghost says why.' },
  { id: 'ask', scene: 'Ask the Ghost', caption: 'Ask a question, and the Ghost points to the answer.' },
  { id: 'cookies', scene: 'Careful with passwords and cards', caption: 'The Ghost helps with cookies and warns you about passwords.' },
  { id: 'card', scene: 'Careful with passwords and cards', caption: 'Before you type a card number, check the address bar.' },
  { id: 'nagging', scene: 'No nagging', caption: 'Say no once, and the Ghost stays quiet.' },
  { id: 'quiet', scene: 'No nagging', caption: 'Quiet mode turns offers off.' },
  { id: 'fake', scene: 'A fake PayPal', caption: 'A fake address. The Ghost warns you.' },
  { id: 'ask-someone', scene: 'A fake PayPal', caption: 'It helps you ask someone you trust.' },
  { id: 'tech-support', scene: 'A fake tech-support alert', caption: 'Real companies do not lock your screen and ask you to call.' },
  { id: 'real', scene: 'The real PayPal', caption: 'A real address. No warning.' },
  { id: 'settings', scene: 'Settings', caption: 'Someone you trust can set up the Ghost for you.' },
];
