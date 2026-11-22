// The Scam_Warning cards in the Speech_Bubble's warning region (design.md "Ghost_UI", States,
// Focus, and Esc bullets; 8.1, 8.9 to 8.14). A card shows at once, newest first, above the
// content region, and never takes focus: no focus() call and no autofocus. Its text goes in the
// role="alert" region with the Summon shortcut. Its dismiss button and Esc close it, and focus
// returns to where it was before it entered the card. Cards never pass through decide() and
// never read Quiet_Mode, so they show in Quiet_Mode too (8.16).
//
// Each card has an actions row that holds its dismiss button. The Ask_Someone_Button (task 12.1)
// goes in the same row through the `onShown` option.
import { WARNING_TEXT } from '../shared/constants.ts';
import type { BuiltWarningType } from '../shared/types.ts';
import type { OverlayRegions } from './overlay.ts';
import { BUTTON_LABELS, pressToReach } from './text.ts';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

/**
 * A Scam_Warning to show: its type, the brand's display name for a lookalike-site or brand-login
 * warning, and for a scam-payment warning the way to pay that the page names, such as "gift cards".
 */
export interface WarningRequest {
  readonly type: BuiltWarningType;
  readonly brand?: string;
  readonly method?: string;
}

export interface WarningCard extends WarningRequest {
  /** The filled WARNING_TEXT that the card shows. */
  readonly text: string;
  /** The card element in the warning region. */
  readonly element: HTMLDivElement;
  /** The row of buttons. The dismiss button is first; task 12.1 appends the Ask_Someone_Button. */
  readonly actions: HTMLDivElement;
  /** Closes the card, as its dismiss button does. */
  close(): void;
}

export interface WarningCardsOptions {
  readonly regions: Pick<OverlayRegions, 'bubble' | 'warnings' | 'content' | 'alert'>;
  /** The Summon shortcut now, for the end of the announcement (14.4). Empty when there is none. */
  readonly summonShortcut: () => string;
  /** Called after a card is built and shown, so later tasks can add buttons to `actions`. */
  readonly onShown?: (card: WarningCard) => void;
  /** Called after a card closes, by its button, Esc, or closeAll(). */
  readonly onClosed?: (card: WarningCard) => void;
  /** Called when the Speech_Bubble opens or closes because of a card, for the watch-event (1.11). */
  readonly onBubbleShown?: (shown: boolean) => void;
}

export interface WarningCards {
  /** Shows a card, or returns the shown card of the same type and brand. */
  show(warning: WarningRequest): WarningCard;
  /** The shown cards, newest first. */
  readonly cards: readonly WarningCard[];
  /** Closes every card, as on a new Page (8.18). */
  closeAll(): void;
  /** Closes every card and removes the Esc listener. */
  stop(): void;
}

/** WARNING_TEXT for the type, with <brand> replaced by the brand's display name and <method> by the way to pay. */
export function warningText({ type, brand, method }: WarningRequest): string {
  return WARNING_TEXT[type].replaceAll('<brand>', brand ?? '').replaceAll('<method>', method ?? 'an unusual way');
}

export function startWarningCards({ regions, summonShortcut, onShown, onClosed, onBubbleShown }: WarningCardsOptions): WarningCards {
  const doc = regions.warnings.ownerDocument;
  const listeners = new AbortController();
  let cards: WarningCard[] = [];

  function element<K extends keyof HTMLElementTagNameMap>(name: K, text?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElementNS(HTML_NAMESPACE, name) as HTMLElementTagNameMap[K];
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setBubble(): void {
    const shown = regions.warnings.childElementCount > 0 || regions.content.childElementCount > 0;
    if (regions.bubble.hidden === !shown) return;
    regions.bubble.hidden = !shown;
    onBubbleShown?.(shown);
  }

  function show(warning: WarningRequest): WarningCard {
    const same = cards.find((card) => card.type === warning.type && card.brand === warning.brand);
    if (same !== undefined) return same;
    const text = warningText(warning);
    const node = element('div');
    node.className = 'card';
    const actions = element('div');
    actions.className = 'card-actions';
    const dismiss = element('button', BUTTON_LABELS.closeWarning);
    dismiss.type = 'button';
    actions.append(dismiss);
    node.append(element('p', text), actions);

    // The Page element that had focus before focus entered this card (14.13).
    let returnTo: Element | null = null;
    node.addEventListener('focusin', (event) => {
      const from = event.relatedTarget;
      if (from instanceof Element && !regions.bubble.contains(from)) returnTo = from;
    });

    const card: WarningCard = {
      ...warning,
      text,
      element: node,
      actions,
      close() {
        if (!cards.includes(card)) return;
        const root = node.getRootNode() as ShadowRoot | Document;
        const hadFocus = root.activeElement !== null && node.contains(root.activeElement);
        cards = cards.filter((other) => other !== card);
        node.remove();
        setBubble();
        if (hadFocus && returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
        onClosed?.(card);
      },
    };
    dismiss.addEventListener('click', () => card.close());

    cards = [card, ...cards];
    regions.warnings.prepend(node);
    setBubble();
    // A new node each time, so the same text again is announced again.
    regions.alert.replaceChildren(element('p', [text, pressToReach(summonShortcut())].filter((part) => part).join(' ')));
    onShown?.(card);
    return card;
  }

  function closeAll(): void {
    for (const card of [...cards]) card.close();
  }

  // Esc closes each card. It never calls preventDefault() or stopPropagation() (8.14).
  doc.defaultView?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') closeAll();
    },
    { capture: true, signal: listeners.signal },
  );

  return {
    show,
    get cards() {
      return cards;
    },
    closeAll,
    stop() {
      listeners.abort();
      closeAll();
    },
  };
}
