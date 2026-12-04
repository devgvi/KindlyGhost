// The Speech_Bubble's content region, Unsolicited_Offers, and Summons (design.md "Ghost_UI",
// States, Focus, Screen readers, and Esc bullets, and "Voice_Output"; 1.11, 2.1, 2.3 to 2.5,
// 3.6, 3.10, 4.2, 12.1, 12.4, 12.5, 14.4, 14.8, 14.12, 14.13). The content region shows one
// BubbleState, with all text set by textContent. Every open and close goes to the
// Interruption_Governor host through the SpeechBubbleLink, which sends it in a watch-event.
// Each new text goes into the role="status" region, and is read aloud while Voice_Output is on.
// The Ghost only points and explains: nothing here touches the host Page's own elements, except
// to give focus back to the element that had it before the bubble took it.
import { HEARD_SEND_MS, QUESTION_HISTORY_MAX, QUESTION_MAX_CHARS, SLOW_WAIT_MS } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem, SafetyReason, SummonMessage, SummonReply, VoiceResult } from '../shared/messages.ts';
import { cleanQuestion, cleanSelection } from '../shared/redact.ts';
import type { CaregiverMessage, DetailKind, GuidanceStep, HelperName, QuestionTarget, QuestionTurn, SafetyReport, SafetySign, TabSettings } from '../shared/types.ts';
import type { HelpOutcome, HelpReason, HelpRequester } from '../watcher/help-request.ts';
import type { SpeechBubbleLink } from '../watcher/governor-link.ts';
import type { VoiceRequester } from '../watcher/voice-request.ts';
import { answeredByText } from './answered-by.ts';
import { copyText } from './caregiver-message.ts';
import { moodFor, type PointState } from './moods.ts';
import type { Overlay } from './overlay.ts';
import type { Speaker } from './speaker.ts';
import {
  ASK_LABEL,
  BUTTON_LABELS,
  DETAIL_COPY_FAILED_MESSAGE,
  DETAIL_COPIED_MESSAGE,
  backToLabel,
  copyDetailLabel,
  detailLabel,
  MARKED_ON_PAGE,
  QUESTION_FAILED_MESSAGE,
  EXPLAIN_QUESTION,
  NO_AI_SELECTION_MESSAGE,
  SELECT_FIRST_MESSAGE,
  QUESTION_BUSY_MESSAGE,
  lookForLabel,
  COPIED_MESSAGE,
  COPY_FAILED_MESSAGE,
  OFFER_MESSAGE,
  PRESS_SEND_NOTE,
  SAFETY_CONCERN_SENTENCE,
  SAFETY_VERDICT_LINES,
  SAFETY_WAITING_MESSAGE,
  SLOW_WAIT_MESSAGE,
  WAITING_MESSAGE,
  HEARD_HELD_NOTE,
  HEARD_SEND_NOTE,
  LISTENING_MESSAGE,
  NO_MICROPHONE_MESSAGE,
  NOTHING_HEARD_MESSAGE,
  VOICE_BUSY_MESSAGE,
  VOICE_FAILED_MESSAGE,
  VOICE_OFF_MESSAGE,
  VOICE_WARNING_MESSAGE,
  WRITING_MESSAGE,
  heardMessage,
  missingContactMessage,
  pageSaysMessage,
  pressToReach,
  safetySignLine,
  sendByEmailLabel,
  sendByTextLabel,
} from './text.ts';

export type BubbleState =
  | { kind: 'offer' }
  | { kind: 'waiting' }
  // answeredBy: the helper named in the small label line, which is shown but not read aloud (21.3)
  // cloudProblem: why Gemini didn't answer, said in the same line when another helper answered (22.3)
  // answerNote: how a too-hard AI answer was used, said at the end of the same line (22.6)
  | { kind: 'summary'; text: string; safetyNote?: string; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote }
  // hint: the autofill sentence, left out while a Scam_Warning is shown (19.2)
  // error: the page's own error for the step's box, quoted, with one plain next step or the AI's explanation (task 24.11)
  // fixed: the step that follows a page error that the User fixed, which the Ghost meets with a happy face (task 27.7)
  // detail: one of the User's own saved details that the step's box matches, with a Copy button; it takes the place of the hint, and is never announced or read aloud (task 27.6)
  | { kind: 'step'; step: GuidanceStep; hint?: string; detail?: { kind: DetailKind; value: string }; error?: { text: string; advice: string }; fixed?: true; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote }
  // done: the end of Show_Me_Mode (5.8), which the Ghost meets with a happy face (task 27.7)
  // question: the question that got no answer, kept in the "Ask the Ghost" box so Send asks it again (task 23.9)
  // quiet: a status note about Gemini, such as "busy", which is shown but not read aloud (task 24.1)
  | { kind: 'notice'; text: string; tryAgain: boolean; question?: string; quiet?: boolean; done?: true }
  // An answer to a typed question (task 23.1), with the label sentence for its target and the target's Safety_Note
  | { kind: 'answer'; text: string; safetyNote?: string; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote }
  /** The Message_Preview (9.2): the whole message, Copy, one link per saved contact detail, and the missing ones. */
  | { kind: 'message-preview'; message: string; links?: CaregiverMessage['links']; missing?: CaregiverMessage['missing']; name?: string; note?: string }
  | { kind: 'continue-helping' }
  // A voice question (task 23.2): the microphone records, or (writing) the words are being written down
  | { kind: 'listening'; writing?: boolean }
  // The heard words in the "Ask the Ghost" box. While sending, they go after HEARD_SEND_MS unless the User stops them.
  | { kind: 'heard'; text: string; sending: boolean }
  /**
   * The "Is this safe?" check (task 27.4): the waiting message while there is no report, then the
   * verdict, the summary, and the signs, with the "Answered by" line.
   */
  | { kind: 'safety'; report?: SafetyReport; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote };

/** The settings that the bubble follows, from TabSettings. */
export type BubbleSettings = Pick<TabSettings, 'voiceOutput' | 'summonShortcut'> & Partial<Pick<TabSettings, 'talkToMe' | 'modelLocation'>>;

export interface BubbleOptions {
  /** The overlay. Its closed shadow root tells where focus is inside the Ghost_UI. */
  overlay: Pick<Overlay, 'regions' | 'setGhost'> & Partial<Pick<Overlay, 'root'>>;
  link: SpeechBubbleLink;
  help: HelpRequester;
  /** The Page_Key of the Page now, for the Summon reply. */
  pageKey: () => string;
  /**
   * Gets the outcome of each Page_Summary request that an accept or a Summon starts (task 8.5
   * shows it). It is not called for a request that a close or a newer request replaced.
   */
  onHelpOutcome?: (outcome: HelpOutcome, reason: HelpReason) => void;
  /** Runs when the User activates the Next_Step_Button of a summary or a step (5.1, 5.7). */
  onNextStep?: () => void;
  /** Runs after each show(), with the state now shown, so Show_Me_Mode can end when the bubble leaves its step (5.9, 5.18). */
  onShow?: (state: BubbleState | null) => void;
  /** Reads shown text aloud while Voice_Output is on. Without one, nothing is read. */
  speaker?: Speaker | null;
  /** Voice_Output starts off, and the announcements have no shortcut, until settings come. */
  settings?: BubbleSettings;
  /**
   * Runs when the User activates the Ask_Someone_Button, which every help bubble shows when this is set (9.1, task 24.10).
   * After a risky "Is this safe?" verdict, it gets the concern sentence for the Caregiver_Message (task 27.4).
   */
  onAskSomeone?: (concern?: string) => void;
  /** Shows the "Is this safe?" button in every help group (task 27.4). */
  isThisSafe?: boolean;
  /**
   * Runs after the bubble shows an answer whose target matches one element, with the answer's
   * state, so Show_Me_Mode's Spotlight can point at it (task 23.1).
   */
  onAnswerTarget?: (target: QuestionTarget, state: BubbleState) => void;
  /**
   * Records a voice question through the service worker (task 23.2). The microphone button
   * shows only with one, while "Talk to me" is on, Gemini is chosen, and no Scam_Warning card is shown.
   */
  voice?: VoiceRequester;
  /**
   * Runs when the User asks a question while a step shows, just before the bubble leaves the
   * step, so Show_Me_Mode can pause and keep its place (task 24.9).
   */
  onPauseSteps?: () => void;
  /**
   * Runs when the User presses "Back to: …". Show_Me_Mode shows the same step again.
   * Without it, the button does not show.
   */
  onResumeSteps?: () => void;
}

export interface SpeechBubble {
  /** The BubbleState shown now, or null while the content region is closed. */
  readonly state: BubbleState | null;
  /** Shows a BubbleState in the content region, or closes it with null. Moves no focus into the bubble. */
  show(state: BubbleState | null): void;
  /** The offer handler for SpeechBubbleLink.setOfferHandler(): shows the offer, and returns true. */
  showOffer(): boolean;
  /** Handles a summon message from the service worker, and gives its reply. */
  summon(source: SummonMessage['source']): SummonReply;
  /**
   * Handles "Ask the Ghost about this" (task 27.5): opens the bubble as a Summon does, moves focus
   * into it, and asks "What does this mean?" about the selected words. Words that are empty after
   * cleanSelection() show SELECT_FIRST_MESSAGE. Without an AI, the bubble says that one is needed.
   */
  explain(text: string): SummonReply;
  /**
   * For Show_Me_Mode (task 27.7): the direction that the Ghost points in while the bubble shows a
   * step, or an answer with a target. The mood is set from the bubble's state, so the Ghost is set
   * once for each change. A new BubbleState of another kind clears the direction.
   */
  point(direction: PointState): void;
  /** Follows new settings. Turning Voice_Output off stops reading at once (12.5). */
  updateSettings(settings: BubbleSettings): void;
  /** Closes the bubble and removes its listeners. */
  stop(): void;
  /** The earlier questions and answers kept for the open bubble (task 23.1). Empty once it closes. */
  readonly history: readonly QuestionTurn[];
}

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** The lines of a step's page error: the quote (when the page's message has words), then the advice. */
function errorLines(error: { text: string; advice: string } | undefined): string {
  if (error === undefined) return '';
  return [error.text === '' ? '' : pageSaysMessage(error.text), error.advice].filter((part) => part).join(' ');
}

/**
 * The text that a BubbleState shows, in display order, built from the state and not from the
 * DOM, so button labels are never announced or read aloud (12.1).
 */
export function shownText(state: BubbleState): string {
  const join = (...parts: (string | undefined)[]): string => parts.filter((part) => part).join(' ');
  switch (state.kind) {
    case 'offer':
      return OFFER_MESSAGE;
    case 'waiting':
      return WAITING_MESSAGE;
    case 'summary':
      return join(state.text, state.safetyNote);
    case 'step':
      // The answered-by label is left out, so it is never announced or read aloud (21.3).
      return join(state.step.instruction, state.step.safetyNote, state.hint, errorLines(state.error));
    case 'notice':
      return state.text;
    case 'answer':
      return join(state.text, state.safetyNote);
    case 'message-preview':
      return join(state.message, missingContactMessage(state.missing ?? []));
    case 'continue-helping':
      return '';
    case 'listening':
      return state.writing === true ? WRITING_MESSAGE : LISTENING_MESSAGE;
    case 'heard':
      return join(heardMessage(state.text), state.sending ? HEARD_SEND_NOTE : HEARD_HELD_NOTE);
    case 'safety':
      // The verdict goes first, then the summary. The signs and the "Answered by" line are shown, and not announced.
      return state.report === undefined ? SAFETY_WAITING_MESSAGE : join(SAFETY_VERDICT_LINES[state.report.verdict], state.report.summary);
  }
}

/**
 * The text that the voice reads for a BubbleState (task 24.1): shownText() without the status
 * notes. The "Answered by" line is not in shownText(). The autofill hint of a step and a notice
 * marked quiet (Gemini is busy) and the waiting message are shown and announced in the live region, and not read aloud.
 */
export function spokenText(state: BubbleState): string {
  if (state.kind === 'step') return [state.step.instruction, state.step.safetyNote, errorLines(state.error)].filter((part) => part).join(' ');
  if (state.kind === 'notice' && state.quiet === true) return '';
  // The waiting message is shown and announced, and not read aloud (task 24.6).
  if (state.kind === 'waiting' || (state.kind === 'safety' && state.report === undefined)) return '';
  return shownText(state);
}

/** The notice for a voice question that brought no words (task 23.2). */
export function voiceNotice(result: VoiceResult): string {
  if (result.ok) return NOTHING_HEARD_MESSAGE;
  switch (result.problem) {
    case 'no-permission':
      return NO_MICROPHONE_MESSAGE;
    case 'off':
      return VOICE_OFF_MESSAGE;
    case 'busy':
      return VOICE_BUSY_MESSAGE;
    default:
      return VOICE_FAILED_MESSAGE;
  }
}

/**
 * The text of an answer to a typed question (task 23.1). With a target, it ends by naming the
 * target's label when the answer doesn't, or by saying that it is marked when it has no label.
 */
export function answerText(answer: string, target?: QuestionTarget): string {
  if (target === undefined) return answer;
  if (target.label === '') return `${answer} ${MARKED_ON_PAGE}`;
  return answer.includes(target.label) ? answer : `${answer} ${lookForLabel(target.label)}`;
}

/**
 * The concern sent with an "Is this safe?" Message_Preview. It names the first sign in plain words when there is one, so a
 * trusted person can understand why the User asked, while the message still names only the host and never page text or a value.
 */
export function safetyMessageConcern(report: { readonly verdict: SafetyReport['verdict']; readonly signs: readonly SafetySign[] } | undefined): string | undefined {
  if (report?.verdict !== 'be-careful' && report?.verdict !== 'looks-like-a-scam') return undefined;
  const base = SAFETY_CONCERN_SENTENCE[report.verdict];
  const sign = report.signs[0]?.sign.trim().replace(/[.]$/, '');
  if (sign === undefined || sign === '') return base;
  const short = sign.split(/\s+/).slice(0, 12).join(' ');
  const lower = `${short.charAt(0).toLowerCase()}${short.slice(1)}`;
  return `${base.slice(0, -1)} because ${lower}.`;
}

export function startBubble({ overlay, link, help, pageKey, onHelpOutcome, onNextStep, onShow, speaker = null, settings, onAskSomeone, onAnswerTarget, voice, onPauseSteps, onResumeSteps, isThisSafe = false }: BubbleOptions): SpeechBubble {
  const { regions } = overlay;
  const doc = regions.content.ownerDocument;
  const root = overlay.root ?? (regions.content.getRootNode() as ShadowRoot | Document);
  const listeners = new AbortController();
  const signal = listeners.signal;
  let state: BubbleState | null = null;
  let request = 0;                               // the number of the latest help request, so a replaced one is dropped
  let current: BubbleSettings = settings ?? { voiceOutput: false, summonShortcut: '' };
  let returnTo: Element | null = null;           // the Page element that had focus before the bubble (14.13)
  let slowWait: ReturnType<typeof setTimeout> | undefined;   // the timer for SLOW_WAIT_MESSAGE (22.7)
  let heardSend: ReturnType<typeof setTimeout> | undefined;  // the timer that sends heard words (task 23.2)
  // The last QUESTION_HISTORY_MAX questions and answers. Kept in memory only, and forgotten when the bubble closes.
  let history: QuestionTurn[] = [];
  // Set while the steps wait for a question and its answer: the step that was shown (task 24.9).
  let pausedStep: BubbleState | null = null;
  // The bubble that "Is this safe?" was pressed in, which "Back" shows again (task 27.4).
  let safetyFrom: BubbleState | null = null;
  // Whether the bubble was opened from the corner Ghost, for the reason of the safety request (task 27.4).
  let fromCorner = false;
  // The direction that Show_Me_Mode points in for the state shown, and whether the wait answers a Summon (task 27.7).
  let pointing: PointState | null = null;
  let summoned = false;

  /** Sets the Ghost once for the state, the cards, and the pointing now, through the one mapping in moods.ts. */
  function applyMood(): void {
    overlay.setGhost(moodFor({ state, warned: regions.warnings.childElementCount > 0, point: pointing, summon: summoned }));
  }

  // The content region takes focus only from a shortcut Summon (14.11), never from an offer.
  regions.content.tabIndex = -1;

  function element<K extends keyof HTMLElementTagNameMap>(name: K, text?: string): HTMLElementTagNameMap[K] {
    const node = doc.createElementNS(HTML_NAMESPACE, name) as HTMLElementTagNameMap[K];
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label: string, onClick: () => void): HTMLButtonElement {
    const node = element('button', label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  /**
   * A microphone button (task 27.7): an inline SVG microphone drawn here, in the text's color and
   * hidden from screen readers, then the visible label, which is the accessible name too (2.5.3).
   * Its size, border, and focus outline are in styles.ts.
   */
  function micButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
    const node = button(label, onClick);
    node.className = className;
    const icon = doc.createElementNS(SVG_NAMESPACE, 'svg');
    for (const [name, value] of [['viewBox', '0 0 24 24'], ['aria-hidden', 'true'], ['focusable', 'false'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) {
      icon.setAttribute(name as string, value as string);
    }
    for (const d of ['M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3z', 'M6.5 11a5.5 5.5 0 0 0 11 0', 'M12 16.5V20', 'M9 20h6']) {
      const path = doc.createElementNS(SVG_NAMESPACE, 'path');
      path.setAttribute('d', d);
      icon.append(path);
    }
    node.prepend(icon);
    return node;
  }

  // The stop-speaking button, shown only while reading aloud, also when the bubble holds only
  // warning cards (12.4). It leaves the bubble open and the setting unchanged.
  const stopSpeaking = button(BUTTON_LABELS.stopSpeaking, () => speaker?.stop());
  stopSpeaking.hidden = true;
  regions.bubble.append(stopSpeaking);
  speaker?.onSpeakingChange((speaking) => {
    if (signal.aborted) return;
    const hadFocus = root.activeElement === stopSpeaking;
    stopSpeaking.hidden = !speaking;
    // Focus on the button stays in the bubble when it hides.
    if (hadFocus && !speaking) (regions.content.querySelector('button') ?? regions.content).focus({ preventScroll: true });
  });

  /** The part of the content region that has focus, or null when focus is elsewhere. */
  function focusInContent(): Element | null {
    const active = root.activeElement;
    return active !== null && regions.content.contains(active) ? active : null;
  }

  // When focus enters the overlay from the Page, the element it came from is kept (14.13).
  regions.bubble.addEventListener(
    'focusin',
    (event) => {
      const from = event.relatedTarget;
      if (from instanceof Element && !regions.bubble.contains(from) && from !== regions.bubble) returnTo = from;
    },
    { signal },
  );

  /** Gives focus back to the Page element that had it, if it is still on the Page. */
  function returnFocus(): void {
    const target = returnTo;
    returnTo = null;
    if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
  }

  /**
   * The Message_Preview (9.2 to 9.7, 9.13, 9.15). The send choices are real links, so the
   * User's own click opens the app. After Copy or a send choice, the preview stays open and a
   * note under it says what happened.
   */
  function renderPreview(next: Extract<BubbleState, { kind: 'message-preview' }>): { main: Node[]; lower: Node[] } {
    const result = element('p');
    const tell = (text: string): void => {
      result.textContent = text;
      regions.status.replaceChildren(element('p', text));
    };
    const copy = button(BUTTON_LABELS.copy, () => {
      copyText(next.message, root).then(
        (ok) => tell(ok ? COPIED_MESSAGE : COPY_FAILED_MESSAGE),
        () => tell(COPY_FAILED_MESSAGE),
      );
    });
    const links = (next.links ?? []).map(({ via, href }) => {
      const node = element('a', via === 'email' ? sendByEmailLabel(next.name ?? '') : sendByTextLabel(next.name ?? ''));
      node.href = href;
      node.addEventListener('click', () => tell(PRESS_SEND_NOTE));
      return node;
    });
    const missing = missingContactMessage(next.missing ?? []);
    const note = next.note ? [element('p', next.note)] : [];
    // Copy and the send links share one wrapped row, so the whole preview fits in a small window (task 26.4).
    return { main: [element('p', next.message)], lower: [...actions(copy, ...links), ...note, ...(missing === '' ? [] : [element('p', missing)]), result] };
  }

  /**
   * The help group (tasks 23.1 and 24.10), in this keyboard order: the "Ask the Ghost" box, its
   * Send button, the microphone when allowed, and the Ask_Someone_Button (9.1). Every help
   * bubble shows it. Enter in the box sends too. Keys typed in the box stop at the box, except
   * Esc, so the Page's own key shortcuts don't act on the typing.
   */
  function askBox(prefill = ''): Node[] {
    const box = element('div');
    box.className = 'ask';
    const label = element('label', ASK_LABEL);
    const input = element('input');
    input.id = 'kg-ask';
    label.htmlFor = input.id;
    input.type = 'text';
    input.maxLength = QUESTION_MAX_CHARS;
    input.autocomplete = 'off';
    input.enterKeyHint = 'send';
    input.value = prefill;
    // Changing heard words stops them from going on their own (task 23.2).
    input.addEventListener('input', () => {
      if (state?.kind === 'heard' && state.sending) holdHeard();
    });
    const send = button(BUTTON_LABELS.send, () => sendQuestion(input.value));
    for (const type of ['keydown', 'keyup', 'keypress'] as const) {
      input.addEventListener(type, (event) => {
        if (event.key === 'Escape') return;
        event.stopPropagation();
        if (type === 'keydown' && event.key === 'Enter' && !event.isComposing) sendQuestion(input.value);
      });
    }
    // The box, Send, and the microphone share one row, and the box takes the free width.
    const row = element('div');
    row.className = 'ask-row';
    row.append(input, send);
    if (voiceShown()) {
      row.append(micButton(BUTTON_LABELS.talk, 'talk', startListening));
    }
    box.append(label, row);
    return [box];
  }

  /** The Ask_Someone_Button (9.1), which goes first in the row of buttons under the question box. */
  function askSomeoneButton(concern?: string): Node[] {
    if (!onAskSomeone) return [];
    return [button(BUTTON_LABELS.askSomeone, () => (concern === undefined ? onAskSomeone() : onAskSomeone(concern)))];
  }

  /** The "Is this safe?" button (task 27.4), which comes before the Ask_Someone_Button. */
  function safeButton(): Node[] {
    return isThisSafe ? [button(BUTTON_LABELS.safe, checkSafety)] : [];
  }

  /** The buttons of the help group after the question box: "Is this safe?", then the Ask_Someone_Button. */
  function helpButtons(): Node[] {
    return [...safeButton(), ...askSomeoneButton()];
  }

  /** One wrapped row of buttons. */
  function actions(...nodes: Node[]): Node[] {
    if (nodes.length === 0) return [];
    const row = element('div');
    row.className = 'actions';
    row.append(...nodes);
    return [row];
  }

  /** The lower part of the content region, which scrolls when the bubble is taller than its cap. */
  function lowerPart(): HTMLElement | null {
    return regions.content.querySelector(':scope > .lower');
  }

  /**
   * A main part that scrolls by itself takes part in the Tab order, so a keyboard User can scroll it
   * (WCAG 2.1.1). Chrome does this on its own for a scroller with no control in it. Setting it here makes
   * it the same everywhere, and tells screen-reader checks. It is the first stop, as the text is first.
   */
  function markScrollable(): void {
    const main = regions.content.querySelector<HTMLElement>(':scope > .main');
    if (main === null) return;
    if (main.scrollHeight > main.clientHeight + 1) main.tabIndex = 0;
    else main.removeAttribute('tabindex');
  }

  /** Scrolls a control into view inside the lower part only. The main part never moves. */
  function reveal(target: Element | null): void {
    const lower = lowerPart();
    if (lower === null || target === null || !lower.contains(target)) return;
    const box = target.getBoundingClientRect();
    const view = lower.getBoundingClientRect();
    if (box.top < view.top) lower.scrollTop += box.top - view.top;
    else if (box.bottom > view.bottom) lower.scrollTop += box.bottom - view.bottom;
  }

  /** Gives focus without the browser's own scrolling, then scrolls the lower part so the control shows. */
  function focusKeep(target: HTMLElement): void {
    target.focus({ preventScroll: true });
    reveal(target);
  }

  /** Whether the microphone button may show: "Talk to me" on, Gemini chosen, and no Scam_Warning card (task 23.2). */
  function voiceShown(): boolean {
    return voice !== undefined && current.talkToMe === true && current.modelLocation === 'cloud' && regions.warnings.childElementCount === 0;
  }

  /** Moves focus to a button in the content region when focus was already in the bubble. */
  function focusButton(label: string, hadFocus: boolean): void {
    if (!hadFocus) return;
    const match = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label);
    if (match !== undefined) focusKeep(match);
  }

  /** The User's press of the microphone button: records until the second press, the time limit, or silence. */
  function startListening(): void {
    if (voice === undefined || !voiceShown()) return;
    const hadFocus = focusInContent() !== null;
    pauseSteps();
    speaker?.stop();                             // the Ghost's own voice must not be recorded
    show({ kind: 'listening' });
    focusButton(BUTTON_LABELS.stopListening, hadFocus);
    const number = ++request;
    voice.listen().then(
      (result) => {
        if (number !== request || state?.kind !== 'listening') return;
        const focused = focusInContent() !== null;
        if (result.ok && result.text !== '') {
          show({ kind: 'heard', text: result.text, sending: true });
          focusButton(BUTTON_LABELS.dontSend, focused);
        } else {
          show({ kind: 'notice', text: voiceNotice(result), tryAgain: false });
          const box = regions.content.querySelector('input');
          if (focused && box !== null) focusKeep(box);
        }
      },
      () => undefined,
    );
  }

  /** The second press: the recording stops, and the words are still written down. */
  function stopListening(): void {
    if (state?.kind !== 'listening' || state.writing === true) return;
    const hadFocus = focusInContent() !== null;
    voice?.stop();
    show({ kind: 'listening', writing: true });
    if (hadFocus) regions.content.focus({ preventScroll: true });
  }

  /** Stops heard words from going on their own, and keeps what the User typed in the box. */
  function holdHeard(): void {
    if (state?.kind !== 'heard' || !state.sending) return;
    const typed = regions.content.querySelector('input')?.value ?? state.text;
    show({ kind: 'heard', text: state.text, sending: false });
    const input = regions.content.querySelector('input');
    if (input !== null) {
      input.value = typed;
      focusKeep(input);
    }
  }

  /**
   * The two parts of the content region (task 26.1). The main part holds the text, notes, and
   * labels, and stays in view. The lower part holds the question group and the buttons, and is the
   * only part that scrolls when the whole bubble is taller than its cap.
   */
  function render(next: BubbleState): { main: Node[]; lower: Node[] } {
    const close = (): Node => button(BUTTON_LABELS.close, closeBubble);
    const nextStep = (): Node => button(BUTTON_LABELS.next, () => onNextStep?.());
    // After a question asked during the steps, the way back to the same step (task 24.9).
    // It names the step it returns to, and the full instruction is its accessible description (task 24.10).
    const back = (): Node[] => {
      if (pausedStep?.kind !== 'step' || !onResumeSteps) return [];
      const full = element('span', pausedStep.step.instruction);
      full.id = 'kg-back-description';
      full.hidden = true;
      const node = button(backToLabel(pausedStep.step.instruction), () => backToSteps());
      node.setAttribute('aria-describedby', full.id);
      return [node, full];
    };
    // The line with one of the User's own details and its Copy button (task 27.6). The Ghost only puts the
    // detail on the clipboard when the User presses the button. It never types it into the Page.
    const detailRow = (detail: { kind: DetailKind; value: string } | undefined): Node[] => {
      if (detail === undefined) return [];
      const line = element('p', `${detailLabel(detail.kind)} ${detail.value}`);
      line.className = 'detail';
      const result = element('p');
      const tell = (text: string): void => {
        result.textContent = text;
        regions.status.replaceChildren(element('p', text));
      };
      const copy = button(copyDetailLabel(detail.kind), () => {
        copyText(detail.value, root).then(
          (ok) => tell(ok ? DETAIL_COPIED_MESSAGE : DETAIL_COPY_FAILED_MESSAGE),
          () => tell(DETAIL_COPY_FAILED_MESSAGE),
        );
      });
      return [line, ...actions(copy), result];
    };
    // Each Safety_Note comes directly after its text (6.5, 6.6).
    const note = (text?: string): Node[] => (text ? [element('p', text)] : []);
    // The small, calm line that names the helper, after the answer's text and notes (21.3).
    const answeredBy = (name?: HelperName, problem?: CloudProblem, answerNote?: AnswerNote): Node[] => {
      if (name === undefined) return [];
      const line = element('p', answeredByText(name, problem, answerNote));
      line.className = 'answered-by';
      return [line];
    };
    switch (next.kind) {
      case 'offer':
        return { main: [element('p', OFFER_MESSAGE)], lower: actions(button(BUTTON_LABELS.accept, accept), button(BUTTON_LABELS.dismiss, dismiss)) };
      case 'waiting':
        return { main: [element('p', WAITING_MESSAGE)], lower: [...askBox(), ...actions(...helpButtons(), close())] };
      case 'summary':
        return {
          main: [element('p', next.text), ...note(next.safetyNote), ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote)],
          lower: [...askBox(), ...actions(...helpButtons(), nextStep(), close())],
        };
      case 'answer':
        return {
          main: [element('p', next.text), ...note(next.safetyNote), ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote)],
          lower: [...askBox(), ...actions(...helpButtons(), ...back(), close())],
        };
      case 'step':
        // The help group comes first (task 24.10). The stop button ends Show_Me_Mode by closing the bubble (5.9).
        return {
          main: [
            element('p', next.step.instruction),
            ...note(next.step.safetyNote),
            ...note(next.hint),
            ...detailRow(next.detail),
            ...note(next.error && next.error.text !== '' ? pageSaysMessage(next.error.text) : undefined),
            ...note(next.error?.advice),
            ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote),
          ],
          lower: [...askBox(), ...actions(...helpButtons(), nextStep(), button(BUTTON_LABELS.stop, closeBubble), close())],
        };
      case 'notice':
        return {
          main: [element('p', next.text)],
          lower: [...askBox(next.question), ...actions(...helpButtons(), ...(next.tryAgain ? [button(BUTTON_LABELS.tryAgain, () => startHelp('try-again'))] : []), ...back(), close())],
        };
      case 'message-preview': {
        const preview = renderPreview(next);
        return { main: preview.main, lower: [...preview.lower, ...actions(close())] };
      }
      case 'continue-helping':
        return { main: [], lower: actions(close()) };
      case 'listening':
        return next.writing === true
          ? { main: [element('p', WRITING_MESSAGE)], lower: actions(close()) }
          : { main: [element('p', LISTENING_MESSAGE)], lower: actions(micButton(BUTTON_LABELS.stopListening, 'mic', stopListening), close()) };
      case 'heard':
        return {
          main: [element('p', heardMessage(next.text)), element('p', next.sending ? HEARD_SEND_NOTE : HEARD_HELD_NOTE)],
          lower: [...actions(...(next.sending ? [button(BUTTON_LABELS.dontSend, holdHeard)] : [])), ...askBox(next.text), ...actions(...helpButtons(), close())],
        };
      case 'safety': {
        // The help group again, without a second "Is this safe?", then "Back" to where the User came from (task 27.4).
        const { report } = next;
        const concern = safetyMessageConcern(report);
        const lower = [...askBox(), ...actions(...askSomeoneButton(concern), button(BUTTON_LABELS.back, backFromSafety), close())];
        if (report === undefined) return { main: [element('p', SAFETY_WAITING_MESSAGE)], lower };
        const verdict = element('p', SAFETY_VERDICT_LINES[report.verdict]);
        verdict.className = 'verdict';
        const signs = report.signs.length === 0 ? [] : [element('ul')];
        for (const { sign, quote } of report.signs) signs[0]?.append(element('li', safetySignLine(sign, quote)));
        signs[0]?.classList.add('signs');
        return { main: [verdict, element('p', report.summary), ...signs, ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote)], lower };
      }
    }
  }

  /** The content region's two parts, the main part first. A part with nothing in it is left out. */
  function renderParts(next: BubbleState): Node[] {
    const { main, lower } = render(next);
    const parts: Node[] = [];
    for (const [name, nodes] of [['main', main], ['lower', lower]] as const) {
      if (nodes.length === 0) continue;
      const part = element('div');
      part.className = name;
      part.append(...nodes);
      parts.push(part);
    }
    return parts;
  }

  /** Writes the new text into the role="status" region (14.4, 14.12), and reads it aloud (12.1). */
  function announce(next: BubbleState): void {
    const text = shownText(next);
    if (text === '') return;
    const aloud = spokenText(next);
    const spoken = next.kind === 'offer' ? [text, pressToReach(current.summonShortcut)].filter((part) => part).join(' ') : text;
    // A new node each time, so the same text again is announced again.
    regions.status.replaceChildren(element('p', spoken));
    // New text on a Page that is not shown is not read (12.12). Nothing is read while the microphone records.
    if (next.kind === 'listening') return;
    // Only shown text may go to Gemini's natural voice. The voice reads spokenText(), which leaves
    // out the status notes and the waiting message (task 24.1, 24.6).
    if (aloud === '') {
      speaker?.stop();
      return;
    }
    if (current.voiceOutput && doc.visibilityState !== 'hidden') speaker?.speak(aloud);
  }

  /**
   * After SLOW_WAIT_MS of the same waiting state, adds SLOW_WAIT_MESSAGE under the waiting
   * message, once, and announces it once, with no reading aloud (22.7, task 24.1). The close button and Esc stay as they are.
   */
  function startSlowWait(waiting: BubbleState): void {
    slowWait = setTimeout(() => {
      slowWait = undefined;
      if (state !== waiting || signal.aborted) return;
      regions.content.querySelector('p')?.after(element('p', SLOW_WAIT_MESSAGE));
      regions.status.replaceChildren(element('p', SLOW_WAIT_MESSAGE));
    }, SLOW_WAIT_MS);
  }

  function show(next: BubbleState | null, options: { summon?: boolean } = {}): void {
    clearTimeout(slowWait);
    slowWait = undefined;
    clearTimeout(heardSend);
    heardSend = undefined;
    // A recording stops when the bubble leaves it, and its words go nowhere.
    if (state?.kind === 'listening' && state.writing !== true && next?.kind !== 'listening') voice?.cancel();
    // Focus inside the content region stays on the matching control after a redraw.
    const focused = focusInContent();
    const label = focused instanceof HTMLButtonElement ? focused.textContent : null;
    // A step that follows a step keeps the Ghost's direction until Show_Me_Mode places it again.
    if (!(state?.kind === 'step' && next?.kind === 'step')) pointing = null;
    summoned = options.summon === true;
    state = next;
    // The steps wait only through a question, its answer, and its notices (task 24.9).
    if (next === null || !['waiting', 'answer', 'notice', 'listening', 'heard', 'safety'].includes(next.kind)) pausedStep = null;
    if (next === null) {
      history = [];
      safetyFrom = null;
      fromCorner = false;
      regions.content.replaceChildren();
      regions.bubble.hidden = regions.warnings.childElementCount === 0;
      applyMood();
      speaker?.stop();
      if (focused !== null) returnFocus();
    } else {
      regions.content.replaceChildren(...renderParts(next));
      // New content shows from its top, so no scroll area rests with a half-cut line at its top edge (tasks 26.1, 26.4).
      for (const area of [regions.bubble, ...regions.content.querySelectorAll<HTMLElement>(':scope > .main, :scope > .lower')]) area.scrollTop = 0;
      markScrollable();
      regions.bubble.hidden = false;
      applyMood();
      if (focused !== null) {
        const match = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label);
        focusKeep(match ?? regions.content);
      }
      announce(next);
      if (next.kind === 'waiting' || (next.kind === 'safety' && next.report === undefined)) startSlowWait(next);
      // Heard words go after a short pause, unless the User stops them (task 23.2).
      if (next.kind === 'heard' && next.sending) heardSend = setTimeout(() => sendQuestion(next.text), HEARD_SEND_MS);
    }
    // Every open and close goes in a watch-event (1.11, 3.9). The same state again sends nothing.
    link.setBubbleShown(!regions.bubble.hidden);
    onShow?.(next);
  }

  /** A question asked while a step shows pauses Show_Me_Mode, which keeps its place (task 24.9). */
  function pauseSteps(): void {
    if (state?.kind !== 'step' || onResumeSteps === undefined) return;
    pausedStep = state;
    onPauseSteps?.();
  }

  /** The User's press of "Back to: …": Show_Me_Mode shows the same step, and focus goes to its "Next step" button. */
  function backToSteps(focusLabel: string = BUTTON_LABELS.next): void {
    if (pausedStep === null) return;
    request += 1;                                // a question still on its way is dropped
    help.cancel();
    pausedStep = null;
    onResumeSteps?.();
    // The step may be gone if no step is left, and then the notice keeps focus where it was.
    focusButton(focusLabel, true);
  }

  /**
   * The User's press of "Is this safe?" (task 27.4): shows the waiting message, asks for the check,
   * and shows the verdict. A close, Esc, or a newer request drops a late result, and so does leaving
   * the bubble. Nothing on the Page is touched.
   */
  function checkSafety(): void {
    if (state === null || !['waiting', 'summary', 'step', 'notice', 'answer', 'heard'].includes(state.kind)) return;
    const hadFocus = focusInContent() !== null;
    pauseSteps();
    // Heard words that were about to go stay in the box, and do not go on their own after "Back".
    safetyFrom = state.kind === 'heard' ? { ...state, sending: false } : state;
    show({ kind: 'safety' });
    focusButton(BUTTON_LABELS.back, hadFocus);
    const number = ++request;
    const reason: SafetyReason = fromCorner ? 'corner-ghost' : 'help-bubble';
    help.requestSafety(reason).then(
      (outcome) => {
        // A cancelled request also resolves, to the no-AI result, so it shows only while this bubble is still open.
        if (number !== request || state?.kind !== 'safety' || state.report !== undefined) return;
        const focused = focusInContent() !== null;
        const { verdict, summary, signs, answeredBy, cloudProblem, answerNote } = outcome;
        show({
          kind: 'safety',
          report: { verdict, summary, signs },
          ...(answeredBy === undefined ? {} : { answeredBy }),
          ...(cloudProblem === undefined ? {} : { cloudProblem }),
          ...(answerNote === undefined ? {} : { answerNote }),
        });
        focusButton(BUTTON_LABELS.back, focused);
      },
      () => undefined,
    );
  }

  /** The User's press of "Back" in the safety check: the bubble that the User came from shows again, with focus on "Is this safe?". */
  function backFromSafety(): void {
    if (state?.kind !== 'safety') return;
    const from = safetyFrom;
    if (pausedStep !== null && onResumeSteps) {
      backToSteps(BUTTON_LABELS.safe);
      return;
    }
    request += 1;                                // a check still on its way is dropped
    help.cancel();
    // A summary that was still on its way is asked for again, as there is nothing to show instead.
    if (from === null || from.kind === 'waiting') startHelp('summon');
    else show(from);
    focusButton(BUTTON_LABELS.safe, true);
  }

  /** Shows the waiting message at once, and asks for a Page_Summary (2.5, 4.1, 4.7). */
  function startHelp(reason: HelpReason): void {
    show({ kind: 'waiting' }, { summon: reason === 'summon' });
    const number = ++request;
    help.requestHelp('summary', reason).then(
      (outcome) => {
        if (number === request && state?.kind === 'waiting') onHelpOutcome?.(outcome, reason);
      },
      () => undefined,
    );
  }

  /**
   * Sends a typed question with the earlier turns, after the waiting message (task 23.1). An
   * empty question sends nothing. After the answer, focus goes back to the question box when it
   * was in the bubble.
   */
  function sendQuestion(typed: string, selection?: string): void {
    const question = cleanQuestion(typed);
    if (question === '') return;
    pauseSteps();
    show({ kind: 'waiting' }, { summon: selection !== undefined });
    const number = ++request;
    help.askQuestion(question, history, selection).then(
      (outcome) => {
        if (number !== request || state?.kind !== 'waiting') return;
        const hadFocus = focusInContent() !== null;
        if (selection !== undefined && typeof outcome === 'object' && outcome.task === 'question' && outcome.answeredBy === 'local-fallback') {
          // No AI is on, so the selected words went nowhere (task 27.5).
          show({ kind: 'notice', text: NO_AI_SELECTION_MESSAGE, tryAgain: false });
        } else if (typeof outcome !== 'object' || outcome.task !== 'question') {
          // The question stays in the box, so one press of Send asks it again (task 23.9). A question about a selection leaves the box empty, because Send would ask it without the selection (task 27.5).
          const kept = selection === undefined ? { question } : {};
          show({ kind: 'notice', text: outcome === 'slow' ? QUESTION_BUSY_MESSAGE : QUESTION_FAILED_MESSAGE, tryAgain: false, ...kept, ...(outcome === 'slow' ? { quiet: true } : {}) });
        } else {
          history = [...history, { question, answer: outcome.answer }].slice(-QUESTION_HISTORY_MAX);
          const answer: BubbleState = {
            kind: 'answer',
            text: answerText(outcome.answer, outcome.target),
            ...(outcome.target?.safetyNote === undefined ? {} : { safetyNote: outcome.target.safetyNote }),
            ...(outcome.answeredBy === undefined ? {} : { answeredBy: outcome.answeredBy }),
            ...(outcome.cloudProblem === undefined ? {} : { cloudProblem: outcome.cloudProblem }),
            ...(outcome.answerNote === undefined ? {} : { answerNote: outcome.answerNote }),
          };
          show(answer);
          if (outcome.target !== undefined) onAnswerTarget?.(outcome.target, answer);
        }
        const box = regions.content.querySelector('input');
        if (hadFocus && box !== null) focusKeep(box);
      },
      () => undefined,
    );
  }

  function accept(): void {
    if (state?.kind !== 'offer') return;
    link.reportOffer('accepted');
    startHelp('accept');
  }

  /** A Dismissal is reported before the close that follows it (2.6). */
  function dismiss(): void {
    if (state?.kind !== 'offer') return;
    link.reportOffer('dismissed');
    show(null);
  }

  function closeBubble(): void {
    if (state === null) return;
    request += 1;
    help.cancel();
    show(null);
  }

  // One capture-phase listener; it never calls preventDefault() or stopPropagation(), so the
  // Page's own Esc handling still runs (2.4, 4.10).
  const view = doc.defaultView;
  view?.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return;
      if (state?.kind === 'offer') dismiss();
      else closeBubble();
    },
    { capture: true, signal },
  );
  // A resize or a new Text_Size can make the main part start or stop scrolling.
  view?.addEventListener('resize', markScrollable, { signal });
  // Reading stops when the User leaves the Page (12.5).
  view?.addEventListener('pagehide', () => speaker?.stop(), { signal });
  // A Scam_Warning card hides the microphone button, and stops a recording at once (task 23.2).
  const cards = view?.MutationObserver === undefined ? null : new view.MutationObserver(() => {
    applyMood();
    if (regions.warnings.childElementCount === 0) return;
    for (const talk of regions.content.querySelectorAll('button.talk')) talk.remove();
    if (state?.kind === 'listening' && state.writing !== true) {
      request += 1;
      show({ kind: 'notice', text: VOICE_WARNING_MESSAGE, tryAgain: false });
    }
  });
  cards?.observe(regions.warnings, { childList: true });
  signal.addEventListener('abort', () => cards?.disconnect());

  /** Saves the Page element with focus before a Summon moves focus into the bubble. */
  function focusBubble(target: HTMLElement): void {
    // While focus is outside the overlay, the shadow root has no activeElement.
    const active = doc.activeElement;
    if (root !== doc && root.activeElement === null && active !== null && active !== doc.body) returnTo = active;
    focusKeep(target);
  }

  return {
    get state() {
      return state;
    },
    get history() {
      return history;
    },
    show,
    point(direction) {
      if (state === null || (state.kind !== 'step' && state.kind !== 'answer') || pointing === direction) return;
      pointing = direction;
      applyMood();
    },
    showOffer() {
      if (state !== null) return false;
      // No focus() and no autofocus: an offer never takes focus (3.10).
      show({ kind: 'offer' });
      return true;
    },
    summon(source) {
      // The shortcut and the corner button both move focus into the bubble (14.11, task 27.1).
      const focusIn = source !== 'toolbar';
      if (source === 'shortcut') {
        // While a warning or an offer is shown, the shortcut only moves focus there (14.8).
        const card = regions.warnings.firstElementChild;
        const cardButton = card instanceof HTMLElement ? card.querySelector('button') : null;
        if (card instanceof HTMLElement) {
          if (cardButton !== null) focusBubble(cardButton);
          return { summoned: false, pageKey: pageKey() };
        }
        const offerButton = regions.content.querySelector('button');
        if (state?.kind === 'offer') {
          if (offerButton !== null) focusBubble(offerButton);
          return { summoned: false, pageKey: pageKey() };
        }
      } else if (state?.kind === 'offer') {
        // A toolbar Summon replaces the offer, as accepting it would.
        link.reportOffer('accepted');
      }
      // The corner button has focus when the User clicks it, and it hides as the bubble opens, so
      // Esc brings focus back to it (task 27.1).
      const corner = regions.corner;
      if (source === 'button' && corner !== undefined && root !== doc && root.activeElement === corner) returnTo = corner;
      startHelp('summon');
      fromCorner = source === 'button';
      if (focusIn) focusBubble(regions.content);
      return { summoned: true, pageKey: pageKey() };
    },
    explain(text) {
      // As a toolbar Summon replaces an offer, this replaces it too, and the corner Ghost is not the source.
      if (state?.kind === 'offer') link.reportOffer('accepted');
      fromCorner = false;
      const selection = cleanSelection(text);
      if (selection === '') {
        request += 1;                            // a request still on its way is dropped
        help.cancel();
        show({ kind: 'notice', text: SELECT_FIRST_MESSAGE, tryAgain: false });
      } else {
        history = [];                            // a new selection starts a new talk
        sendQuestion(EXPLAIN_QUESTION, selection);
      }
      focusBubble(regions.content);
      return { summoned: true, pageKey: pageKey() };
    },
    updateSettings(next) {
      current = { voiceOutput: next.voiceOutput, summonShortcut: next.summonShortcut, talkToMe: next.talkToMe === true, ...(next.modelLocation === undefined ? {} : { modelLocation: next.modelLocation }) };
      if (!next.voiceOutput) speaker?.stop();
      // "Talk to me" turned off, or Gemini unchosen: a recording stops, and its words go nowhere.
      if (state?.kind === 'listening' && state.writing !== true && !voiceShown()) {
        request += 1;
        show({ kind: 'notice', text: VOICE_OFF_MESSAGE, tryAgain: false });
      }
    },
    stop() {
      listeners.abort();
      closeBubble();
      speaker?.stop();
      stopSpeaking.remove();
    },
  };
}
