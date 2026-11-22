// The page explanation and Show_Me_Mode (design.md "Ghost_UI", Steps, Spotlight, and Placement
// bullets; 4.6, 4.8, 5.1 to 5.3, 5.6 to 5.10, 5.12, 5.13, 5.17, 5.18, 6.6). It shows each
// Page_Summary result, asks for the Guidance_Steps at the Next_Step_Button, and walks them one
// at a time with the Spotlight. The Ghost only points and explains: it scrolls the Target_Element
// into view and listens for the User's own change, focusout, and click, and never acts on the Page.
// It also points at the element that answers a typed question (task 23.1), in the same way.
import { onlyMatch } from '../helper/grounding.ts';
import { ERROR_SETTLE_MS } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem } from '../shared/messages.ts';
import type { DetailKind, GuidanceStep, HelperName, QuestionTarget } from '../shared/types.ts';
import { detailKindOf } from '../watcher/detail-field.ts';
import { isFilled, type FieldElement } from '../watcher/fields.ts';
import type { HelpOutcome, HelpRequester } from '../watcher/help-request.ts';
import type { BubbleState, SpeechBubble } from './bubble.ts';
import type { GhostState } from './ghost-sprite.ts';
import type { Overlay } from './overlay.ts';
import { stepCursor, type StepCursor } from './step-cursor.ts';
import { fieldError, shortError } from './step-error.ts';
import { COULD_NOT_READ_MESSAGE, ERROR_ADVICE, explainErrorQuestion, NO_MORE_STEPS_MESSAGE, NO_STEP_MESSAGE } from './text.ts';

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

/** The space in px between the bubble's lower edge and the Ghost. */
const GHOST_GAP = 4;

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
  /** Whether Gemini or the on-device AI is on, so a page error is explained by asking it (task 24.11). Without it, the fixed hint shows. */
  explainErrors?: () => boolean;
  /**
   * Asks the service worker for one of the User's own details, when a step's box matches its kind (task 27.6).
   * It resolves to the saved detail, or to an empty string for none. Without it, no step shows a detail.
   */
  myDetail?: (kind: DetailKind) => Promise<string>;
}

/** The longest that a step waits for the service worker's reply about a detail. */
const DETAIL_WAIT_MS = 1_000;

/** An AI's explanation of one page error, kept so the same error text is asked about once per step. */
interface Explained {
  answer: string;
  answeredBy: HelperName;
  cloudProblem?: CloudProblem;
  answerNote?: AnswerNote;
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
  /** For the bubble's onPauseSteps: a question was asked during the steps, so Show_Me_Mode waits and keeps its place (task 24.9). */
  pause(): void;
  /** For the bubble's onResumeSteps: shows the same step again, or the next one if the User finished it (task 24.9). */
  resume(): void;
}

function isField(element: Element): element is FieldElement {
  return element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement;
}

export function startShowMe({ overlay, bubble, help, doc = document, explainErrors, myDetail }: ShowMeOptions): ShowMe {
  const { regions } = overlay;
  const view = doc.defaultView;
  let cursor: StepCursor<GuidanceStep> | null = null;
  // errorText: the page error that the step shows now (task 24.11)
  let current: { state: BubbleState; step: GuidanceStep; element: Element; errorText?: string } | null = null;
  // The wait after the User's change, focusout, or click, before the step completes (task 24.11).
  let settling: { observer: MutationObserver; timer: ReturnType<typeof setTimeout> } | null = null;
  // The AI's explanation of each distinct error text of this step: 'asking', 'none', or the answer.
  const explanations = new Map<string, Explained | 'asking' | 'none'>();
  let listeners: AbortController | null = null;
  let observers: { disconnect(): void }[] = [];
  let frame: number | undefined;
  // Show_Me_Mode waits while a question and its answer show (task 24.9). The cursor keeps its place.
  let paused = false;
  let doneWhilePaused = false;                   // the User finished the step while the answer showed
  let answeredBy: HelperName | undefined;        // the helper that gave the Guidance_Steps, for each step's label (21.3)
  let cloudProblem: CloudProblem | undefined;    // why Gemini didn't give them, for the same label (22.3)
  let answerNote: AnswerNote | undefined;        // how a too-hard AI answer was used, for the same label (22.6)
  // The element that answers a question, while the bubble shows that answer (task 23.1).
  let pointed: { state: BubbleState; selector: string; element: Element } | null = null;
  let pointListeners: AbortController | null = null;
  let pointFrame: number | undefined;
  // The number of the latest step that waits for a detail, so a reply for an older step is dropped (task 27.6).
  let detailRequest = 0;

  function notice(text: string, tryAgain: boolean, done = false): void {
    bubble.show({ kind: 'notice', text, tryAgain, ...(done ? { done: true as const } : {}) });
  }

  function clearPosition(): void {
    for (const node of [regions.bubble, regions.ghost]) {
      for (const name of ['left', 'top', 'right', 'bottom']) node.style.removeProperty(name);
    }
  }

  /** Ends Show_Me_Mode and removes the Spotlight at once (5.18). The bubble sets the Ghost's next state. */
  function end(): void {
    if (cursor === null) return;
    cancelSettle();
    explanations.clear();
    detailRequest++;
    cursor = null;
    current = null;
    paused = false;
    doneWhilePaused = false;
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
    if (current === null || view === null || paused) return;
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
    // The bubble is measured at the left edge, where it has all the width it may take. Measured
    // where it was last put, a bubble that sits near the right edge would be narrower, and its
    // text would wrap to more lines once it moves, so it would grow over the Ghost (task 26.1).
    Object.assign(regions.bubble.style, { left: '0px', top: '0px', right: 'auto', bottom: 'auto' });
    const bubbleBox = regions.bubble.getBoundingClientRect();
    const ghostBox = regions.ghost.getBoundingClientRect();
    const size = { width: Math.max(bubbleBox.width, ghostBox.width), height: bubbleBox.height + ghostBox.height };
    const spot = placeGroup(rect, size, { width: view.innerWidth, height: view.innerHeight });
    // The bubble sits on top and the Ghost below it, on the side that faces the Target_Element.
    const ghostLeft = spot.point === 'point-right' ? spot.left + size.width - ghostBox.width : spot.left;
    Object.assign(regions.bubble.style, { left: `${spot.left}px`, top: `${spot.top}px` });
    // The Ghost goes under the bubble's real lower edge, with a small gap.
    const bubbleBottom = regions.bubble.getBoundingClientRect().bottom;
    Object.assign(regions.ghost.style, { left: `${ghostLeft}px`, top: `${Math.max(bubbleBottom, spot.top + bubbleBox.height) + GHOST_GAP}px`, right: 'auto', bottom: 'auto' });
    // The bubble sets the Ghost from its state and this direction, through the one mapping in moods.ts (task 27.7).
    bubble.point(spot.point);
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
    if ((cursor !== null && !paused) || bubble.state !== state || view === null) return;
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
    if (frame !== undefined || view === null || cursor === null || paused) return;
    frame = view.requestAnimationFrame(() => {
      frame = undefined;
      draw();
    });
  }

  function inView(element: Element): boolean {
    const rect = element.getBoundingClientRect();
    return rect.top >= 0 && rect.left >= 0 && rect.bottom <= (view?.innerHeight ?? 0) && rect.right <= (view?.innerWidth ?? 0);
  }

  /**
   * Highlights the step's Target_Element, scrolled fully into view first (5.2, 5.3, 5.10). With
   * a page error (task 24.11), the step shows again with the quote and the advice, and the AI's
   * explanation labels the answer in place of the helper that gave the steps.
   */
  function highlight(step: GuidanceStep, element: Element, error?: { text: string; advice: string; explained?: Explained }, fixed = false): void {
    if (!inView(element) && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: overlay.reducedMotion ? 'instant' : 'smooth' });
    }
    // The autofill hint waits while a Scam_Warning card is shown, as the Page may be a scam (19.2).
    const warned = regions.warnings.childElementCount > 0;
    const labels = error?.explained ?? { answeredBy, cloudProblem, answerNote };
    const state: Extract<BubbleState, { kind: 'step' }> = {
      kind: 'step',
      step,
      ...(step.hint === undefined || warned || error !== undefined ? {} : { hint: step.hint }),
      ...(error === undefined ? {} : { error: { text: error.text, advice: error.advice } }),
      ...(fixed ? { fixed: true as const } : {}),
      ...(labels.answeredBy === undefined ? {} : { answeredBy: labels.answeredBy }),
      ...(labels.cloudProblem === undefined ? {} : { cloudProblem: labels.cloudProblem }),
      ...(labels.answerNote === undefined ? {} : { answerNote: labels.answerNote }),
    };
    current = { state, step, element, ...(error === undefined ? {} : { errorText: error.text }) };
    const number = ++detailRequest;
    const kind = error === undefined && !warned && myDetail !== undefined ? detailKindOf(element) : null;
    if (kind === null || myDetail === undefined) {
      bubble.show(state);
      draw();
      return;
    }
    // The step waits a moment for the User's own detail, so it is shown, announced, and read once (task 27.6).
    let done = false;
    const shown = (value: string): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (number !== detailRequest || current === null || current.state !== state || paused) return;
      let next: BubbleState = state;
      // The box may have been filled meanwhile. The detail takes the place of the autofill hint.
      if (value !== '' && detailKindOf(element) === kind) {
        next = { kind: 'step', step: state.step, detail: { kind, value } };
        for (const key of ['error', 'fixed', 'answeredBy', 'cloudProblem', 'answerNote'] as const) {
          if (state[key] !== undefined) Object.assign(next, { [key]: state[key] });
        }
        current.state = next;
      }
      bubble.show(next);
      draw();
    };
    const timer = setTimeout(() => shown(''), DETAIL_WAIT_MS);
    myDetail(kind).then(
      (value) => shown(typeof value === 'string' ? value : ''),
      () => shown(''),
    );
  }

  /** A question was asked: the step's Spotlight goes, and the cursor stays where it is (task 24.9). */
  function pause(): void {
    if (cursor === null || current === null || paused) return;
    paused = true;
    doneWhilePaused = settling !== null;         // a wait for the page's error counts as the User finishing the step
    cancelSettle();
    if (frame !== undefined) view?.cancelAnimationFrame(frame);
    frame = undefined;
    regions.spotlight.hidden = true;
    clearPosition();
  }

  /** "Back to: ...": the same step again if it still matches and is not done, and the next one if not. */
  function resume(): void {
    if (cursor === null || !paused) return;
    paused = false;
    stopPointing();
    const done = doneWhilePaused;
    doneWhilePaused = false;
    const again = done ? null : cursor.again();
    if (again === null) advance();
    else highlight(again.step, again.element);
  }

  /** Moves on to the next step that still matches, or ends Show_Me_Mode with the 5.8 message. */
  function advance(fixed = false): void {
    if (cursor === null) return;
    cancelSettle();
    explanations.clear();
    const found = cursor.next();
    if (found === null) {
      end();
      notice(NO_MORE_STEPS_MESSAGE, false, true);
      return;
    }
    highlight(found.step, found.element, undefined, fixed);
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

  function cancelSettle(): void {
    if (settling === null) return;
    clearTimeout(settling.timer);
    settling.observer.disconnect();
    settling = null;
  }

  /** Shows the same step again with the page's error quoted, and the AI's explanation when it has come (task 24.11). */
  function showStepError(step: GuidanceStep, element: Element, text: string): void {
    const known = explanations.get(text);
    const explained = typeof known === 'object' ? known : undefined;
    highlight(step, element, { text, advice: explained?.answer ?? ERROR_ADVICE, ...(explained === undefined ? {} : { explained }) });
  }

  /** Asks the AI what the error means, through the question flow, and shows its answer under the quote. */
  function explain(step: GuidanceStep, text: string): void {
    explanations.set(text, 'asking');
    help.askQuestion(explainErrorQuestion(text), []).then(
      (outcome) => {
        if (explanations.get(text) !== 'asking') return;   // the step moved on or Show_Me_Mode ended
        explanations.set(text, 'none');
        // Only an AI's answer explains the error. The simple rules have none for a question.
        if (typeof outcome !== 'object' || outcome.task !== 'question' || outcome.answer.trim() === '') return;
        if (outcome.answeredBy === undefined || outcome.answeredBy === 'local-fallback') return;
        explanations.set(text, {
          answer: outcome.answer,
          answeredBy: outcome.answeredBy,
          ...(outcome.cloudProblem === undefined ? {} : { cloudProblem: outcome.cloudProblem }),
          ...(outcome.answerNote === undefined ? {} : { answerNote: outcome.answerNote }),
        });
        // Only while the bubble still shows this step with this error.
        if (current !== null && !paused && current.step === step && current.errorText === text && bubble.state === current.state) {
          showStepError(step, current.element, text);
        }
      },
      () => undefined,
    );
  }

  /** The step stays: its box shows a page error, so the step shows again with the quote and one next step. */
  function stay(raw: string): void {
    if (current === null || paused) return;
    const { step, element } = current;
    const text = shortError(raw);
    if (explanations.get(text) === undefined && explainErrors?.() === true && text !== '') explain(step, text);
    showStepError(step, element, text);
  }

  /**
   * Step_Completion waits ERROR_SETTLE_MS after the User's change, focusout, or click, and
   * watches the Page meanwhile, as many pages show an error a moment later. A page error for
   * the Target_Element that is new during the wait, or still there after it, keeps the step.
   * With none, the step completes and Show_Me_Mode moves on (task 24.11).
   */
  function settle(): void {
    if (current === null) return;
    cancelSettle();
    const { element } = current;
    const before = fieldError(doc, element);
    const finish = (found: string | null): void => {
      cancelSettle();
      if (current?.element !== element) return;
      // A step that showed a page error and now has none: the Ghost is glad as the steps move on (task 27.7).
      if (found === null) advance(current?.errorText !== undefined);
      else stay(found);
    };
    const observer = new MutationObserver(() => {
      const found = fieldError(doc, element);
      if (found !== null && found !== before) finish(found);
    });
    observer.observe(doc, { childList: true, subtree: true, characterData: true, attributes: true });
    settling = { observer, timer: setTimeout(() => finish(fieldError(doc, element)), ERROR_SETTLE_MS) };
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
        if (!completes(event)) return;
        // While the answer shows, the step is only marked as done. It is skipped when the User comes back.
        if (paused) doneWhilePaused = true;
        else settle();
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
      if (cursor !== null && current !== null && state !== current.state) {
        // While paused, a question, its waiting message, its answer, and its notices keep the steps (task 24.9).
        const keeps = paused && state !== null && ['waiting', 'answer', 'notice', 'listening', 'heard', 'safety'].includes(state.kind);
        if (!keeps) end();
      }
      if (pointed !== null && state !== pointed.state) stopPointing();
    },
    pointAt,
    pause,
    resume,
    get active() {
      return cursor !== null;
    },
  };
}
