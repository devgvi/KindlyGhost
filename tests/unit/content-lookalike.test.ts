// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://paypa1.com/permits/apply"}
// Checks the content script's lookalike card (startScamWarnings in src/content.ts) on a Page whose
// host is a look-alike of PayPal: an untrusted host gets the card, and a trusted host and its
// subdomains get none (17.4). The Page's trusted websites come from the page-start reply.
// Criteria: 8.1, 8.2, 13.1.
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { GovernorLink } from '../../src/watcher/governor-link.ts';
import type { SpeechBubble } from '../../src/ui/bubble.ts';
import type { Overlay } from '../../src/ui/overlay.ts';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { installChromeFake } from '../support/chrome-fake.ts';

type StartScamWarnings = typeof import('../../src/content.ts').startScamWarnings;
let startScamWarnings: StartScamWarnings;
let stop: (() => void) | undefined;

beforeAll(async () => {
  installChromeFake();
  // The content script starts on import, so the fake Chrome comes first.
  ({ startScamWarnings } = await import('../../src/content.ts'));
});

afterEach(() => {
  stop?.();
  stop = undefined;
});

/** The text of each card that the content script shows for this reply's trusted websites. */
function cardsFor(trustedSites: string[]): string[] {
  const { regions } = buildOverlay(100);
  const reply = { settings: { ...DEFAULT_SETTINGS, trustedSites }, closedWarnings: [] };
  // Only regions is read from the overlay, and the link and bubble are used only when a card shows.
  const link = { setBubbleShown: () => undefined } as unknown as GovernorLink;
  const bubble = {} as unknown as SpeechBubble;
  const cards = startScamWarnings({ regions } as unknown as Overlay, link, reply, () => 'Alt+Shift+H', bubble);
  stop = () => cards.stop();
  return cards.cards.map((card) => card.text);
}

it('shows the lookalike card for PayPal on an untrusted look-alike host (8.1)', () => {
  expect(cardsFor([])).toEqual(['This site might not be the real PayPal. Close it and type the address yourself.']);
});

it('shows no lookalike card on a trusted host (17.4)', () => {
  expect(cardsFor(['paypa1.com'])).toEqual([]);
});
