// The Speech_Bubble's content region, Unsolicited_Offers, and Summons (design.md "Ghost_UI",
// States, Focus, Screen readers, and Esc bullets, and "Voice_Output"; 1.11, 2.1, 2.3 to 2.5,
// 3.6, 3.10, 4.2, 12.1, 12.4, 12.5, 14.4, 14.8, 14.12, 14.13). The content region shows one
// BubbleState, with all text set by textContent. Every open and close goes to the
// Interruption_Governor host through the SpeechBubbleLink, which sends it in a watch-event.
// Each new text goes into the role="status" region, and is read aloud while Voice_Output is on.
// The Ghost only points and explains: nothing here touches the host Page's own elements, except
// to give focus back to the element that had it before the bubble took it.
import { HEARD_SEND_MS, QUESTION_HISTORY_MAX, QUESTION_MAX_CHARS, SLOW_WAIT_MS } from '../shared/constants.ts';
import type { AnswerNote, CloudProblem, SummonMessage, SummonReply, VoiceResult } from '../shared/messages.ts';
import { cleanQuestion } from '../shared/redact.ts';
import type { CaregiverMessage, GuidanceStep, HelperName, QuestionTarget, QuestionTurn, TabSettings } from '../shared/types.ts';
import type { HelpOutcome, HelpReason, HelpRequester } from '../watcher/help-request.ts';
import type { SpeechBubbleLink } from '../watcher/governor-link.ts';
import type { VoiceRequester } from '../watcher/voice-request.ts';
import { answeredByText } from './answered-by.ts';
import { copyText } from './caregiver-message.ts';
import type { Overlay } from './overlay.ts';
import type { Speaker } from './speaker.ts';
import {
  ASK_LABEL,
  BUTTON_LABELS,
  MARKED_ON_PAGE,
  QUESTION_FAILED_MESSAGE,
  QUESTION_BUSY_MESSAGE,
  lookForLabel,
  COPIED_MESSAGE,
  COPY_FAILED_MESSAGE,
  OFFER_MESSAGE,
  PRESS_SEND_NOTE,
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
  pressToReach,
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
  | { kind: 'step'; step: GuidanceStep; hint?: string; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote }   // hint: the autofill sentence, left out while a Scam_Warning is shown (19.2)
  // question: the question that got no answer, kept in the "Ask me" box so Send asks it again (task 23.9)
  // quiet: a status note about Gemini, such as "busy", which is shown but not read aloud (task 24.1)
  | { kind: 'notice'; text: string; tryAgain: boolean; question?: string; quiet?: boolean }
  // An answer to a typed question (task 23.1), with the label sentence for its target and the target's Safety_Note
  | { kind: 'answer'; text: string; safetyNote?: string; answeredBy?: HelperName; cloudProblem?: CloudProblem; answerNote?: AnswerNote }
  /** The Message_Preview (9.2): the whole message, Copy, one link per saved contact detail, and the missing ones. */
  | { kind: 'message-preview'; message: string; links?: CaregiverMessage['links']; missing?: CaregiverMessage['missing']; name?: string; note?: string }
  | { kind: 'continue-helping' }
  // A voice question (task 23.2): the microphone records, or (writing) the words are being written down
  | { kind: 'listening'; writing?: boolean }
  // The heard words in the "Ask me" box. While sending, they go after HEARD_SEND_MS unless the User stops them.
  | { kind: 'heard'; text: string; sending: boolean };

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
  /** Runs when the User activates the Ask_Someone_Button, which Summon bubbles show when this is set (9.1). */
  onAskSomeone?: () => void;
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
  /** Follows new settings. Turning Voice_Output off stops reading at once (12.5). */
  updateSettings(settings: BubbleSettings): void;
  /** Closes the bubble and removes its listeners. */
  stop(): void;
  /** The earlier questions and answers kept for the open bubble (task 23.1). Empty once it closes. */
  readonly history: readonly QuestionTurn[];
}

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

/** The Ghost's animation state for each BubbleState. */
function ghostFor(state: BubbleState): 'wave' | 'think' | 'idle' {
  if (state.kind === 'offer') return 'wave';
  if (state.kind === 'waiting' || (state.kind === 'listening' && state.writing === true)) return 'think';
  return 'idle';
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
      return join(state.step.instruction, state.step.safetyNote, state.hint);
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
  }
}

/**
 * The text that the voice reads for a BubbleState (task 24.1): shownText() without the status
 * notes. The "Answered by" line is not in shownText(). The autofill hint of a step and a notice
 * marked quiet (Gemini is busy) are shown and announced in the live region, and not read aloud.
 */
export function spokenText(state: BubbleState): string {
  if (state.kind === 'step') return [state.step.instruction, state.step.safetyNote].filter((part) => part).join(' ');
  if (state.kind === 'notice' && state.quiet === true) return '';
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

export function startBubble({ overlay, link, help, pageKey, onHelpOutcome, onNextStep, onShow, speaker = null, settings, onAskSomeone, onAnswerTarget, voice }: BubbleOptions): SpeechBubble {
  const { regions } = overlay;
  const doc = regions.content.ownerDocument;
  const root = overlay.root ?? (regions.content.getRootNode() as ShadowRoot | Document);
  const listeners = new AbortController();
  const signal = listeners.signal;
  let state: BubbleState | null = null;
  let request = 0;                               // the number of the latest help request, so a replaced one is dropped
  let current: BubbleSettings = settings ?? { voiceOutput: false, summonShortcut: '' };
  let returnTo: Element | null = null;           // the Page element that had focus before the bubble (14.13)
  let summoned = false;                          // whether the bubble opened from a Summon, so it shows the Ask_Someone_Button (9.1)
  let slowWait: ReturnType<typeof setTimeout> | undefined;   // the timer for SLOW_WAIT_MESSAGE (22.7)
  let heardSend: ReturnType<typeof setTimeout> | undefined;  // the timer that sends heard words (task 23.2)
  // The question box shows in Summon bubbles and after a Page_Summary until the bubble closes (task 23.1).
  let canAsk = false;
  // The last QUESTION_HISTORY_MAX questions and answers. Kept in memory only, and forgotten when the bubble closes.
  let history: QuestionTurn[] = [];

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
  function renderPreview(next: Extract<BubbleState, { kind: 'message-preview' }>): Node[] {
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
    return [element('p', next.message), copy, ...note, ...links, ...(missing === '' ? [] : [element('p', missing)]), result];
  }

  /**
   * The "Ask me" box and its Send button (task 23.1). Enter in the box sends too. Keys typed in
   * the box stop at the box, except Esc, so the Page's own key shortcuts don't act on the typing.
   */
  function askBox(prefill = ''): Node[] {
    if (!canAsk) return [];
    const box = element('div');
    box.className = 'ask';
    const label = element('label', ASK_LABEL);
    const input = element('input');
    input.type = 'text';
    input.maxLength = QUESTION_MAX_CHARS;
    input.autocomplete = 'off';
    input.enterKeyHint = 'send';
    input.value = prefill;
    label.append(input);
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
    box.append(label, send);
    if (voiceShown()) {
      const talk = button(BUTTON_LABELS.talk, startListening);
      talk.className = 'talk';
      box.append(talk);
    }
    return [box];
  }

  /** Whether the microphone button may show: "Talk to me" on, Gemini chosen, and no Scam_Warning card (task 23.2). */
  function voiceShown(): boolean {
    return voice !== undefined && current.talkToMe === true && current.modelLocation === 'cloud' && regions.warnings.childElementCount === 0;
  }

  /** Moves focus to a button in the content region when focus was already in the bubble. */
  function focusButton(label: string, hadFocus: boolean): void {
    if (!hadFocus) return;
    const match = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label);
    match?.focus({ preventScroll: true });
  }

  /** The User's press of the microphone button: records until the second press, the time limit, or silence. */
  function startListening(): void {
    if (voice === undefined || !voiceShown()) return;
    const hadFocus = focusInContent() !== null;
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
          if (focused) regions.content.querySelector('input')?.focus({ preventScroll: true });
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
      input.focus({ preventScroll: true });
    }
  }

  function render(next: BubbleState): Node[] {
    const close = (): Node => button(BUTTON_LABELS.close, closeBubble);
    // The Ask_Someone_Button, in bubbles that a Summon opened (9.1).
    const ask = (): Node[] => (summoned && onAskSomeone ? [button(BUTTON_LABELS.askSomeone, onAskSomeone)] : []);
    const nextStep = (): Node => button(BUTTON_LABELS.next, () => onNextStep?.());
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
        return [element('p', OFFER_MESSAGE), button(BUTTON_LABELS.accept, accept), button(BUTTON_LABELS.dismiss, dismiss)];
      case 'waiting':
        return [element('p', WAITING_MESSAGE), ...ask(), close()];
      case 'summary':
        canAsk = true;
        return [element('p', next.text), ...note(next.safetyNote), ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote), nextStep(), ...askBox(), ...ask(), close()];
      case 'answer':
        return [element('p', next.text), ...note(next.safetyNote), ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote), ...askBox(), ...ask(), close()];
      case 'step':
        // The stop button ends Show_Me_Mode by closing the bubble (5.9).
        return [element('p', next.step.instruction), ...note(next.step.safetyNote), ...note(next.hint), ...answeredBy(next.answeredBy, next.cloudProblem, next.answerNote), nextStep(), button(BUTTON_LABELS.stop, closeBubble), ...ask(), close()];
      case 'notice':
        return [element('p', next.text), ...(next.tryAgain ? [button(BUTTON_LABELS.tryAgain, () => startHelp('try-again'))] : []), ...askBox(next.question), ...ask(), close()];
      case 'message-preview':
        return [...renderPreview(next), close()];
      case 'continue-helping':
        return [close()];
      case 'listening':
        return next.writing === true
          ? [element('p', WRITING_MESSAGE), close()]
          : [element('p', LISTENING_MESSAGE), button(BUTTON_LABELS.stopListening, stopListening), close()];
      case 'heard':
        return [
          element('p', heardMessage(next.text)),
          element('p', next.sending ? HEARD_SEND_NOTE : HEARD_HELD_NOTE),
          ...(next.sending ? [button(BUTTON_LABELS.dontSend, holdHeard)] : []),
          ...askBox(next.text),
          ...ask(),
          close(),
        ];
    }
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
    // Only a shown answer or Page_Summary may go to Gemini's natural voice (task 23.3). The voice
    // reads spokenText(), which leaves out the status notes (task 24.1).
    if (aloud === '') {
      speaker?.stop();
      return;
    }
    if (current.voiceOutput && doc.visibilityState !== 'hidden') speaker?.speak(aloud, next.kind === 'summary' || next.kind === 'answer');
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

  function show(next: BubbleState | null): void {
    clearTimeout(slowWait);
    slowWait = undefined;
    clearTimeout(heardSend);
    heardSend = undefined;
    // A recording stops when the bubble leaves it, and its words go nowhere.
    if (state?.kind === 'listening' && state.writing !== true && next?.kind !== 'listening') voice?.cancel();
    // Focus inside the content region stays on the matching control after a redraw.
    const focused = focusInContent();
    const label = focused instanceof HTMLButtonElement ? focused.textContent : null;
    state = next;
    if (next === null) {
      summoned = false;
      canAsk = false;
      history = [];
      regions.content.replaceChildren();
      regions.bubble.hidden = regions.warnings.childElementCount === 0;
      overlay.setGhost(null);
      speaker?.stop();
      if (focused !== null) returnFocus();
    } else {
      regions.content.replaceChildren(...render(next));
      regions.bubble.hidden = false;
      overlay.setGhost(ghostFor(next));
      if (focused !== null) {
        const match = [...regions.content.querySelectorAll('button')].find((node) => node.textContent === label);
        (match ?? regions.content).focus({ preventScroll: true });
      }
      announce(next);
      if (next.kind === 'waiting') startSlowWait(next);
      // Heard words go after a short pause, unless the User stops them (task 23.2).
      if (next.kind === 'heard' && next.sending) heardSend = setTimeout(() => sendQuestion(next.text), HEARD_SEND_MS);
    }
    // Every open and close goes in a watch-event (1.11, 3.9). The same state again sends nothing.
    link.setBubbleShown(!regions.bubble.hidden);
    onShow?.(next);
  }

  /** Shows the waiting message at once, and asks for a Page_Summary (2.5, 4.1, 4.7). */
  function startHelp(reason: HelpReason): void {
    show({ kind: 'waiting' });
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
  function sendQuestion(typed: string): void {
    const question = cleanQuestion(typed);
    if (question === '') return;
    show({ kind: 'waiting' });
    const number = ++request;
    help.askQuestion(question, history).then(
      (outcome) => {
        if (number !== request || state?.kind !== 'waiting') return;
        const hadFocus = focusInContent() !== null;
        if (typeof outcome !== 'object' || outcome.task !== 'question') {
          // The question stays in the box, so one press of Send asks it again (task 23.9).
          show({ kind: 'notice', text: outcome === 'slow' ? QUESTION_BUSY_MESSAGE : QUESTION_FAILED_MESSAGE, tryAgain: false, question, ...(outcome === 'slow' ? { quiet: true } : {}) });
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
        if (hadFocus) regions.content.querySelector('input')?.focus({ preventScroll: true });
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
  // Reading stops when the User leaves the Page (12.5).
  view?.addEventListener('pagehide', () => speaker?.stop(), { signal });
  // A Scam_Warning card hides the microphone button, and stops a recording at once (task 23.2).
  const cards = view?.MutationObserver === undefined ? null : new view.MutationObserver(() => {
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
    target.focus();
  }

  return {
    get state() {
      return state;
    },
    get history() {
      return history;
    },
    show,
    showOffer() {
      if (state !== null) return false;
      // No focus() and no autofocus: an offer never takes focus (3.10).
      show({ kind: 'offer' });
      return true;
    },
    summon(source) {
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
      summoned = true;
      canAsk = true;
      startHelp('summon');
      if (source === 'shortcut') focusBubble(regions.content);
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
