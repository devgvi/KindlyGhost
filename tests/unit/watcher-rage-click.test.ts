// @vitest-environment jsdom
// Checks Rage_Click detection (design.md "Watcher"): trusted pointerdown presses with the main
// mouse button on the same control form a chain, and each chain records one signal once
// RAGE_CLICKS presses fall within RAGE_WINDOW_MS (spikes/dom/FINDINGS.md). Criterion: 1.2.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAGE_WINDOW_MS } from '../../src/shared/constants.ts';
import { watchEvents, type EventWatcher } from '../../src/watcher/events.ts';
import { detectRageClicks } from '../../src/watcher/rage-click.ts';
import { dispatchTrusted } from '../support/trusted-events.ts';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 0);

const PAGE = `
  <form>
    <button id="pay" type="submit" disabled><span id="pay-text">Pay now</span></button>
    <button id="back" type="button">Back</button>
  </form>
  <p id="text">Some words</p>`;

function byId(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element;
}

function pointerdown(button: number): PointerEvent {
  return new PointerEvent('pointerdown', { bubbles: true, cancelable: true, composed: true, button });
}

/** The User presses #id `at` ms after T0, with the main mouse button unless `button` says otherwise. */
function press(id: string, at: number, button = 0): void {
  vi.setSystemTime(T0 + at);
  dispatchTrusted(byId(id), pointerdown(button));
}

/** Lets the next animation frame run, when a press on plain text checks for a selection. */
function nextFrame(): void {
  vi.advanceTimersByTime(50);
}

/** Selects all the words in #id, as the browser does after a double or triple click on them. */
function select(id: string): void {
  window.getSelection()?.selectAllChildren(byId(id));
}

let rageClicks: number[];                        // the time of each Rage_Click the detector reports
let watcher: EventWatcher;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  document.body.innerHTML = PAGE;
  rageClicks = [];
  watcher = watchEvents({ onEvent: detectRageClicks((time) => rageClicks.push(time)) });
});

afterEach(() => {
  watcher.stop();
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
});

describe('Rage_Click', () => {
  it('records one signal for a chain of five presses on the same control, at the third press (1.2)', () => {
    // Chrome sends a disabled button a pointerdown but no click, and a press on the text
    // inside a button is a press on the button.
    press('pay', 0);
    press('pay-text', 500);
    press('pay', 1_000);
    press('pay-text', 1_500);
    press('pay', 2_000);
    expect(rageClicks).toEqual([T0 + 1_000]);
  });

  it('records the signal once the last three presses span RAGE_WINDOW_MS, and not when they span 1 ms more', () => {
    press('back', 0);
    press('back', 1_000);
    press('back', RAGE_WINDOW_MS + 1);
    expect(rageClicks).toEqual([]);
    press('back', RAGE_WINDOW_MS + 1_000);
    expect(rageClicks).toEqual([T0 + RAGE_WINDOW_MS + 1_000]);
  });

  it('ends a chain at a press more than RAGE_WINDOW_MS after the one before, so the next chain records its own signal', () => {
    press('back', 0);
    press('back', 100);
    press('back', 200);
    press('back', 200 + RAGE_WINDOW_MS);         // still the same chain, so no new signal
    const next = 201 + 2 * RAGE_WINDOW_MS;       // a new chain starts here
    press('back', next);
    press('back', next + 100);
    press('back', next + 200);
    expect(rageClicks).toEqual([T0 + 200, T0 + next + 200]);
  });

  it('keeps a chain for each element, so presses on other elements neither join nor end it', () => {
    press('pay', 0);
    press('back', 100);
    press('text', 200);
    press('pay', 300);
    press('text', 400);
    press('pay', 500);                           // a Rage_Click on the button
    press('text', 600);                          // a Rage_Click on text that is not part of a control
    nextFrame();                                 // which is reported after the next animation frame
    expect(rageClicks).toEqual([T0 + 500, T0 + 600]);
  });

  it('ignores presses with another mouse button, keyboard presses, and presses that a Page script makes', () => {
    for (const at of [0, 100, 200]) {
      press('back', at, 2);
      // Enter or Space on a button fires a click with no pointerdown.
      dispatchTrusted(byId('back'), new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
      byId('back').dispatchEvent(pointerdown(0));
    }
    expect(rageClicks).toEqual([]);
  });

  it('starts a new chain when the clock is set back between presses', () => {
    press('back', 0);
    press('back', 100);
    press('back', -3_600_000);
    expect(rageClicks).toEqual([]);
  });

  it('records no signal for three presses on plain text that leave a selection, as a triple click does', () => {
    press('text', 0);
    press('text', 100);
    select('text');                              // the browser selects the words as the second press ends
    press('text', 200);
    nextFrame();
    expect(rageClicks).toEqual([]);
  });

  it('records no signal for a double click that selects a word, and none for a selection that comes after the third press', () => {
    press('text', 0);
    select('text');
    press('text', 100);
    nextFrame();
    expect(rageClicks).toEqual([]);
    window.getSelection()?.removeAllRanges();
    press('text', 200);                          // no selection yet when the third press is seen
    select('text');                              // the browser makes it before the next frame
    nextFrame();
    expect(rageClicks).toEqual([]);
  });

  it('records a signal for three presses on a button, even with a selection in the document', () => {
    select('text');
    press('back', 0);
    press('back', 100);
    press('back', 200);
    expect(rageClicks).toEqual([T0 + 200]);
  });

  it('records a signal for three presses on plain text that leave no selection, once the next frame has passed', () => {
    press('text', 0);
    press('text', 100);
    press('text', 200);
    expect(rageClicks).toEqual([]);
    nextFrame();
    expect(rageClicks).toEqual([T0 + 200]);
  });

  it('records one signal for five presses on a disabled button, with a selection in the document', () => {
    select('text');
    for (const at of [0, 100, 200, 300, 400]) press('pay', at);
    nextFrame();
    expect(rageClicks).toEqual([T0 + 200]);
  });
});
