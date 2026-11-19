// The page explanation and Show_Me_Mode (design.md "Ghost_UI", Steps, Spotlight, and Placement
// bullets; 4.6, 4.8, 5.1 to 5.3, 5.6 to 5.10, 5.12, 5.13, 5.17, 5.18, 6.6). It shows each
// Page_Summary result, asks for the Guidance_Steps at the Next_Step_Button, and walks them one
// at a time with the Spotlight. The Ghost only points and explains: it scrolls the Target_Element
// into view and listens for the User's own change, focusout, and click, and never acts on the Page.
// It also points at the element that answers a typed question (task 23.1), in the same way.
import { onlyMatch } from '../helper/grounding.ts';
import type { AnswerNote, CloudProblem } from '../shared/messages.ts';
import type { GuidanceStep, HelperName, QuestionTarget } from '../shared/types.ts';
import { isFilled, type FieldElement } from '../watcher/fields.ts';
import type { HelpOutcome, HelpRequester } from '../watcher/help-request.ts';
import type { BubbleState, SpeechBubble } from './bubble.ts';
import type { GhostState } from './ghost-sprite.ts';
import type { Overlay } from './overlay.ts';
import { stepCursor, type StepCursor } from './step-cursor.ts';
import { COULD_NOT_READ_MESSAGE, NO_MORE_STEPS_MESSAGE, NO_STEP_MESSAGE } from './text.ts';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Placement {
  left: number;
  top: number;
  /** Where the Ghost points, toward the Target_Element. */
  point: Extract<GhostState, 'point-left' | 'point-right' | 'point-up' | 'point-down'>;
}

/** The space in px between the Target_Element and the Ghost with its bubble. */
const GAP = 12;

/** The space in px around the Target_Element inside the Spotlight. */
const SPOTLIGHT_PAD = 4;

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, Math.max(low, high)));
}

/**
 * Where the Ghost and its bubble go, as one box of `size`: right of, left of, below, or above
 * the Target_Element, then the viewport corners, taking the first that fits in the viewport and
 * covers no part of the Target_Element (2.8, 5.2). With none, the bottom-right corner.
 */
export function placeGroup(target: Box, size: { width: number; height: number }, viewport: { width: number; height: number }): Placement {
  const { width, height } = size;
  const maxLeft = viewport.width - width - GAP;
  const maxTop = viewport.height - height - GAP;
  const nearTop = clamp(target.top, GAP, maxTop);
  const nearLeft = clamp(target.left, GAP, maxLeft);
  // Beside the Target_Element, the Ghost points back at it. In a corner, it points the way that
  // the middle of the Target_Element is furthest from the middle of its box.
  const corner = (left: number, top: number): Placement => {
    const dx = target.left + target.width / 2 - (left + width / 2);
    const dy = target.top + target.height / 2 - (top + height / 2);
    const point = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'point-left' : 'point-right') : dy < 0 ? 'point-up' : 'point-down';
    return { left, top, point };
  };
  const candidates: Placement[] = [
    { left: target.left + target.width + GAP, top: nearTop, point: 'point-left' },
    { left: target.left - GAP - width, top: nearTop, point: 'point-right' },
    { left: nearLeft, top: target.top + target.height + GAP, point: 'point-up' },
    { left: nearLeft, top: target.top - GAP - height, point: 'point-down' },
    corner(maxLeft, maxTop),
    corner(GAP, maxTop),
    corner(maxLeft, GAP),
    corner(GAP, GAP),
  ];
  const fits = ({ left, top }: Placement): boolean =>
    left >= 0 && top >= 0 && left + width <= viewport.width && top + height <= viewport.height && !overlaps({ left, top, width, height }, target);
  return candidates.find(fits) ?? (candidates[4] as Placement);
}

export interface ShowMeOptions {
  overlay: Pick<Overlay, 'regions' | 'setGhost' | 'reducedMotion'>;
  bubble: SpeechBubble;
  help: HelpRequester;
  doc?: Document;
}

export interface ShowMe {
  /** For the bubble's onHelpOutcome: shows the Page_Summary, or the could-not-read notice with try-again (4.6, 4.8). */
  showSummary(outcome: HelpOutcome): void;
  /** For the bubble's onNextStep: starts Show_Me_Mode, or moves on to the next step (5.1, 5.7). */
  next(): void;
  /** For the bubble's onShow: ends Show_Me_Mode when the bubble no longer shows its step (5.9, 5.18). */
  bubbleChanged(state: BubbleState | null): void;
  /** Whether Show_Me_Mode is active. */
  readonly active: boolean;
  /**
   * For the bubble's onAnswerTarget (task 23.1): scrolls the element that answers a question
   * into view and draws the Spotlight on it, with the Ghost beside it, while the bubble shows
   * that answer. It never clicks, focuses, or changes the element.
   */
  pointAt(target: QuestionTarget, state: BubbleState): void;
}

function isField(element: Element): element is FieldElement {
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;
}

export function startShowMe({ overlay, bubble, help, doc = document }: ShowMeOptions): ShowMe {
  const { regions } = overlay;
  const view = doc.defaultView;
  let cursor: StepCursor<GuidanceStep> | null = null;
  let current: { state: BubbleState; step: GuidanceStep; element: Element } | null = null;
  let listeners: AbortController | null = null;
  let observers: { disconnect(): void }[] = [];
  let frame: number | undefined;
  let answeredBy: HelperName | undefined;        // the helper that gave the Guidance_Steps, for each step's label (21.3)
  let cloudProblem: CloudProblem | undefined;    // why Gemini didn't give them, for the same label (22.3)
  let answerNote: AnswerNote | undefined;        // how a too-hard AI answer was used, for the same label (22.6)
  // The element that answers a question, while the bubble shows that answer (task 23.1).
  let pointed: { state: BubbleState; selector: string; element: Element } | null = null;
  let pointListeners: AbortController | null = null;
  let pointFrame: number | undefined;

  function notice(text: string, tryAgain: boolean): void {
    bubble.show({ kind: 'notice', text, tryAgain });
  }

  function clearPosition(): void {
    for (const node of [regions.bubble, regions.ghost]) {
      for (const name of ['left', 'top', 'right', 'bottom']) node.style.removeProperty(name);
    }
  }

  /** Ends Show_Me_Mode and removes the Spotlight at once (5.18). The bubble sets the Ghost's next state. */
  function end(): void {
    if (cursor === null) return;
    cursor = null;
    current = null;
    listeners?.abort();
    listeners = null;
    for (const observer of observers) observer.disconnect();
    observers = [];
    if (frame !== undefined) view?.cancelAnimationFrame(frame);
    frame = undefined;
    regions.spotlight.hidden = true;
    clearPosition();
  }

  /** Draws the Spotlight on the Target_Element and puts the Ghost and the bubble beside it. */
  function draw(): void {
    if (current === null || view === null) return;
    const { element, step } = current;
    // A Target_Element that left the Page or stopped matching counts as a skip (5.12).
    if (!element.isConnected || onlyMatch(doc, step.selector) !== element) {
      advance();
      return;
    }
    place(element);
  }

  /** Draws the Spotlight on the element and puts the Ghost and the bubble beside it, covering none of it (5.2). */
  function place(element: Element): void {
    if (view === null) return;
    const rect = element.getBoundingClientRect();
    Object.assign(regions.spotlight.style, {
      left: `${rect.left - SPOTLIGHT_PAD}px`,
      top: `${rect.top - SPOTLIGHT_PAD}px`,
      width: `${rect.width + 2 * SPOTLIGHT_PAD}px`,
      height: `${rect.height + 2 * SPOTLIGHT_PAD}px`,
    });
    regions.spotlight.hidden = false;
    const bubbleBox = regions.bubble.getBoundingClientRect();
    const ghostBox = regions.ghost.getBoundingClientRect();
    const size = { width: Math.max(bubbleBox.width, ghostBox.width), height: bubbleBox.height + ghostBox.height };
    const spot = placeGroup(rect, size, { width: view.innerWidth, height: view.innerHeight });
    // The bubble sits on top and the Ghost below it, on the side that faces the Target_Element.
    const ghostLeft = spot.point === 'point-right' ? spot.left + size.width - ghostBox.width : spot.left;
    Object.assign(regions.bubble.style, { left: `${spot.left}px`, top: `${spot.top}px`, right: 'auto', bottom: 'auto' });
    Object.assign(regions.ghost.style, { left: `${ghostLeft}px`, top: `${spot.top + bubbleBox.height}px`, right: 'auto', bottom: 'auto' });
    overlay.setGhost(spot.point);
  }

  /** Removes the Spotlight from the element that answered a question. */
  function stopPointing(): void {
    if (pointed === null) return;
    pointed = null;
    pointListeners?.abort();
    pointListeners = null;
    if (pointFrame !== undefined) view?.cancelAnimationFrame(pointFrame);
    pointFrame = undefined;
    regions.spotlight.hidden = true;
    clearPosition();
  }

  /** Redraws the Spotlight on the pointed element, or removes it once the element left the Page or stopped matching. */
  function drawPointed(): void {
    if (pointed === null) return;
    if (!pointed.element.isConnected || onlyMatch(doc, pointed.selector) !== pointed.element) stopPointing();
    else place(pointed.element);
  }

  function pointAt(target: QuestionTarget, state: BubbleState): void {
    if (cursor !== null || bubble.state !== state || view === null) return;
    const element = onlyMatch(doc, target.selector);
    if (element === null) return;
    stopPointing();
    pointed = { state, selector: target.selector, element };
    pointListeners = new AbortController();
    const redraw = (): void => {
      if (pointFrame !== undefined) return;
      pointFrame = view.requestAnimationFrame(() => {
        pointFrame = undefined;
        drawPointed();
      });
    };
    view.addEventListener('scroll', redraw, { capture: true, passive: true, signal: pointListeners.signal });
    view.addEventListener('resize', redraw, { signal: pointListeners.signal });
    if (!inView(element) && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: overlay.reducedMotion ? 'instant' : 'smooth' });
    }
    drawPointed();
  }

  /** One redraw per animation frame, after scrolling, resizing, or a change to the Page (5.5). */
  function schedule(): void {
    if (frame !== undefined || view === null || cursor === null) return;
    frame = view.requestAnimationFrame(() => {
      frame = undefined;
      draw();
    });
  }

  function inView(element: Element): boolean {
    const rect = element.getBoundingClientRect();
    return rect.top >= 0 && rect.left >= 0 && rect.bottom <= (view?.innerHeight ?? 0) && rect.right <= (view?.innerWidth ?? 0);
  }

  /** Highlights the step's Target_Element, scrolled fully into view first (5.2, 5.3, 5.10). */
  function highlight(step: GuidanceStep, element: Element): void {
    if (!inView(element) && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: overlay.reducedMotion ? 'instant' : 'smooth' });
    }
    // The autofill hint waits while a Scam_Warning card is shown, as the Page may be a scam (19.2).
    const warned = regions.warnings.childElementCount > 0;
    const state: BubbleState = {
      kind: 'step',
      step,
      ...(step.hint === undefined || warned ? {} : { hint: step.hint }),
      ...(answeredBy === undefined ? {} : { answeredBy }),
      ...(cloudProblem === undefined ? {} : { cloudProblem }),
      ...(answerNote === undefined ? {} : { answerNote }),
    };
    current = { state, step, element };
    bubble.show(state);
    draw();
  }

  /** Moves on to the next step that still matches, or ends Show_Me_Mode with the 5.8 message. */
  function advance(): void {
    if (cursor === null) return;
    const found = cursor.next();
    if (found === null) {
      end();
      notice(NO_MORE_STEPS_MESSAGE, false);
      return;
    }
    highlight(found.step, found.element);
  }

  /** Step_Completion: the User's change or focusout on a filled field, or click on a control (5.6). */
  function completes(event: Event): boolean {
    if (current === null || !event.isTrusted) return false;
    const { element } = current;
    const target = event.target;
    if (!(target instanceof Node)) return false;
    if (isField(element)) return event.type !== 'click' && target === element && isFilled(element);
    return event.type === 'click' && element.contains(target);
  }

  function start(steps: GuidanceStep[]): void {
    const walk = stepCursor(steps, doc);
    const first = walk.next();
    if (first === null) {
      // No step matches now: the 5.13 message, and Show_Me_Mode does not start.
      notice(NO_STEP_MESSAGE, false);
      return;
    }
    cursor = walk;
    listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    for (const type of ['change', 'focusout', 'click']) {
      doc.addEventListener(type, (event) => {
        if (completes(event)) advance();
      }, options);
    }
    view?.addEventListener('scroll', schedule, { ...options, passive: true });
    view?.addEventListener('resize', schedule, options);
    const mutations = new MutationObserver(schedule);
    mutations.observe(doc, { childList: true, subtree: true, attributes: true });
    observers.push(mutations);
    if (typeof ResizeObserver === 'function') {
      const sizes = new ResizeObserver(schedule);
      sizes.observe(doc.documentElement);
      observers.push(sizes);
    }
    highlight(first.step, first.element);
  }

  /** Asks for the Guidance_Steps with the waiting message (5.13, 5.19). */
  function requestSteps(): void {
    const waiting: BubbleState = { kind: 'waiting' };
    bubble.show(waiting);
    // The reason is only read for a Page_Summary request.
    help.requestHelp('steps', 'accept').then(
      (outcome) => {
        if (bubble.state !== waiting) return;    // closed, or replaced by something newer
        if (typeof outcome === 'object' && outcome.task === 'steps') {
          answeredBy = outcome.answeredBy;
          cloudProblem = outcome.cloudProblem;
          answerNote = outcome.answerNote;
          start(outcome.steps);
        }
        else notice(NO_STEP_MESSAGE, false);
      },
      () => undefined,
    );
  }

  return {
    showSummary(outcome) {
      if (typeof outcome === 'object' && outcome.task === 'summary') {
        const { text, safetyNote } = outcome.summary;
        bubble.show({
          kind: 'summary',
          text,
          ...(safetyNote ? { safetyNote } : {}),
          ...(outcome.answeredBy === undefined ? {} : { answeredBy: outcome.answeredBy }),
          ...(outcome.cloudProblem === undefined ? {} : { cloudProblem: outcome.cloudProblem }),
          ...(outcome.answerNote === undefined ? {} : { answerNote: outcome.answerNote }),
        });
      } else {
        notice(COULD_NOT_READ_MESSAGE, true);
      }
    },
    next() {
      if (cursor === null) requestSteps();
      else advance();
    },
    bubbleChanged(state) {
      if (cursor !== null && current !== null && state !== current.state) end();
      if (pointed !== null && state !== pointed.state) stopPointing();
    },
    pointAt,
    get active() {
      return cursor !== null;
    },
  };
}
