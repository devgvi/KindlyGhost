// @vitest-environment jsdom
// Checks the Scam_Warning cards (src/ui/warning-card.ts): shown at once without moving focus,
// announced in the role="alert" region, and closed by the dismiss button or Esc.
// Criteria: 8.1, 8.9, 8.10, 8.13, 8.14.
import { describe, expect, it } from 'vitest';
import { buildOverlay } from '../../src/ui/overlay.ts';
import { BUTTON_LABELS } from '../../src/ui/text.ts';
import { startWarningCards } from '../../src/ui/warning-card.ts';

function setup() {
  const { regions } = buildOverlay(100);
  const shown: boolean[] = [];
  const cards = startWarningCards({ regions, summonShortcut: () => 'Alt+Shift+H', onBubbleShown: (open) => shown.push(open) });
  return { regions, cards, shown };
}

describe('startWarningCards', () => {
  it('shows the filled warning without moving focus, and announces it with the shortcut', () => {
    const page = document.body.appendChild(document.createElement('input'));
    page.focus();
    const { regions, cards, shown } = setup();
    const card = cards.show({ type: 'lookalike-site', brand: 'PayPal' });
    expect(card.text).toBe('This site might not be the real PayPal. Close it and type the address yourself.');
    expect(regions.bubble.hidden).toBe(false);
    expect(regions.warnings.firstElementChild).toBe(card.element);
    expect(card.actions.querySelector('button')?.textContent).toBe(BUTTON_LABELS.closeWarning);
    expect(regions.alert.textContent).toBe(`${card.text} Press Alt+Shift+H to reach it.`);
    expect(document.activeElement).toBe(page);
    expect(shown).toEqual([true]);
    cards.stop();
    page.remove();
  });

  it('closes a card with its button, and all cards with Esc', () => {
    const { regions, cards, shown } = setup();
    cards.show({ type: 'lookalike-site', brand: 'Amazon' }).actions.querySelector('button')?.click();
    expect(cards.cards).toEqual([]);
    expect(regions.bubble.hidden).toBe(true);
    cards.show({ type: 'lookalike-site', brand: 'Amazon' });
    cards.show({ type: 'tech-support' });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(regions.warnings.childElementCount).toBe(0);
    expect(shown).toEqual([true, false, true, false]);
    cards.stop();
  });
});
