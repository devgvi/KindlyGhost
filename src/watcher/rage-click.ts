// Rage_Click detection (design.md "Watcher", Requirement 1 criterion 2). A Rage_Click is
// RAGE_CLICKS or more presses by the User on the same element within RAGE_WINDOW_MS. A press
// is a trusted pointerdown with the main mouse button: Chrome fires pointerdown but no click
// on a disabled control, the kind that people press again and again (spikes/dom/FINDINGS.md).
// Keyboard presses fire a click with no pointerdown, so they do not count. Pressing plain text
// two or three times is also how people select a word or a paragraph, so a chain on plain text
// that leaves a selection is not a Rage_Click. This file only finds Rage_Clicks; the caller
// turns each one into a Struggle_Signal (task 4.6).
import { RAGE_CLICKS, RAGE_WINDOW_MS } from '../shared/constants.ts';
import { nearestControl, type WatchedEvent } from './events.ts';

/** The `button` of a press with the main mouse button, which a touch or pen contact also has. */
const MAIN_BUTTON = 0;

/** The presses on one element that form a chain. */
interface Chain {
  /** The times of the chain's latest presses, oldest first, at most RAGE_CLICKS of them. */
  times: number[];
  /** Whether the chain has made its Rage_Click. */
  recorded: boolean;
  /** Whether a check for a text selection is waiting for the next animation frame. */
  checking: boolean;
}

/**
 * Whether the document has a selection that is not collapsed. This reads only whether a
 * selection exists, never its text (Requirement 1 criterion 6).
 */
function hasSelection(): boolean {
  const selection = window.getSelection();
  return selection !== null && selection.rangeCount > 0 && !selection.isCollapsed;
}

/**
 * Whether a press at this time carries the chain on, by coming at most RAGE_WINDOW_MS after
 * the chain's last press. A press that seems to come before that press, which happens only
 * when the clock is set back, starts a new chain, so a clock change cannot make a Rage_Click.
 */
function carriesOn(chain: Chain, time: number): boolean {
  const last = chain.times.at(-1);
  return last !== undefined && time >= last && time - last <= RAGE_WINDOW_MS;
}

/**
 * Makes an onEvent handler for watchEvents() that calls onRageClick with the time of each
 * Rage_Click.
 *
 * Presses on the same element form a chain while each comes at most RAGE_WINDOW_MS after the
 * one before it. The element is the target's nearest control, such as the button around a
 * pressed icon, or the target itself when it is not part of a control. Presses on other
 * elements neither join nor end the chain. A chain makes one Rage_Click, at the first press
 * after which its last RAGE_CLICKS presses span at most RAGE_WINDOW_MS, and later presses in
 * the chain make none.
 */
export function detectRageClicks(onRageClick: (time: number) => void): (event: WatchedEvent) => void {
  // Holds only chains that the latest press could carry on, so it never grows past the
  // elements pressed in the last RAGE_WINDOW_MS.
  const chains = new Map<Element, Chain>();

  return ({ type, target, time, button }) => {
    if (type !== 'pointerdown' || button !== MAIN_BUTTON) return;
    for (const [element, chain] of chains) {
      if (!carriesOn(chain, time)) chains.delete(element);
    }
    const element = nearestControl(target) ?? target;
    const chain = chains.get(element) ?? { times: [], recorded: false, checking: false };
    chains.set(element, chain);
    chain.times.push(time);
    if (chain.times.length > RAGE_CLICKS) chain.times.shift();
    const first = chain.times.at(-RAGE_CLICKS);   // the first of the last RAGE_CLICKS presses, if there are that many
    if (chain.recorded || chain.checking || first === undefined || time - first > RAGE_WINDOW_MS) return;
    if (nearestControl(target) !== null) {
      chain.recorded = true;
      onRageClick(time);
    } else if (!hasSelection()) {
      chain.checking = true;
      requestAnimationFrame(() => {
        chain.checking = false;
        if (chain.recorded || hasSelection()) return;
        chain.recorded = true;
        onRageClick(time);
      });
    }
  };
}
