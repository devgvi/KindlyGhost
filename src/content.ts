// Content script entry point (manifest `content_scripts`). Chrome injects it as a classic
// script at document_start in the top frame of every Page. It only connects modules to Chrome
// messaging: it asks the service worker for the settings with page-start, starts the Watcher and
// its link to the Interruption_Governor host, passes the link each offer-decision message, and
// starts the Ghost_UI's overlay.
import { startBrandLoginCheck } from './scam/brand-login.ts';
import { BRANDS } from './scam/brands.ts';
import { lookalikeBrand } from './scam/lookalike.ts';
import { RULE_ORDER, startRuleWarnings } from './scam/rules.ts';
import { startTechSupportCheck } from './scam/tech-support.ts';
import type { ContentToWorkerMessage } from './shared/messages.ts';
import { OUTLINE_MAX_CHARS, OUTLINE_MAX_CHARS_CLOUD } from './shared/constants.ts';
import { pageKeyOf } from './shared/page-key.ts';
import { isTrustedHost, readSettings } from './shared/settings.ts';
import type { DetailKind } from './shared/types.ts';
import { spokenText, startBubble, type BubbleSettings, type SpeechBubble } from './ui/bubble.ts';
import { startOverlay, type Overlay } from './ui/overlay.ts';
import { startShowMe, type ShowMe } from './ui/show-me.ts';
import { createNaturalSpeaker, type RemoteVoice } from './ui/natural-speaker.ts';
import { createSpeaker } from './ui/speaker.ts';
import { askButton, askSomeone } from './ui/caregiver-message.ts';
import { startWarningCards, type WarningCard, type WarningCards } from './ui/warning-card.ts';
import { linkWatcher, type GovernorLink } from './watcher/governor-link.ts';
import { helpRequester } from './watcher/help-request.ts';
import { voiceRequester } from './watcher/voice-request.ts';
import { currentPageKey } from './watcher/index.ts';
import { readSelection, selectionInField } from './watcher/selection.ts';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The Caregiver's trusted websites (17.4). Set from page-start and each settings-changed message. */
let trustedSites: readonly string[] = [];

/** Whether Gemini is chosen (Model_Location in TabSettings), which gives help requests the larger outline cap (task 23.5). */
let cloudChosen = false;

/** Whether the Caregiver allows the computer's voice when Gemini's voice can't play (task 24.6). Off means silence. */
let localFallback = false;

/** The outline cap for the next help request. The service worker trims it again for the on-device AI. */
function outlineMaxChars(): number {
  return cloudChosen ? OUTLINE_MAX_CHARS_CLOUD : OUTLINE_MAX_CHARS;
}

/** Voice_Output, the Summon shortcut, and the "Talk to me" flag with Model_Location from TabSettings, which readSettings() leaves out of the shortcut. */
function bubbleSettings(raw: unknown): BubbleSettings {
  const shortcut = isObject(raw) && typeof raw.summonShortcut === 'string' ? raw.summonShortcut : '';
  const { voiceOutput, talkToMe, modelLocation } = readSettings(raw);
  return { voiceOutput, summonShortcut: shortcut, talkToMe, modelLocation };
}

/**
 * Asks the service worker for one of the User's own details, only when a step's box matches its
 * kind (task 27.6). The reply is that one string; anything else counts as none saved. Nothing
 * asks at page load, and the answer is shown with textContent and never stored here.
 */
async function askMyDetail(kind: DetailKind): Promise<string> {
  const reply = await send({ type: 'my-details', kind }).catch(() => undefined);
  return typeof reply === 'string' ? reply : '';
}

/** Sends a message to the service worker. A message that Chrome cannot send rejects, as one whose reply is lost does. */
async function send(message: ContentToWorkerMessage): Promise<unknown> {
  return chrome.runtime.sendMessage(message);
}

/** The listeners of the natural voice, told when a speech-ended message comes from the service worker (task 24.1). */
const speechEndedListeners: ((speechId: string) => void)[] = [];

/**
 * The natural voice for this tab (task 24.1): the service worker gets the audio from Gemini and
 * has the offscreen document play it, so the tab asks, and never gets the audio. Any odd reply
 * counts as a failure.
 */
const remoteVoice: RemoteVoice = {
  async request(text, speechId) {
    const reply = await send({ type: 'speak', text, speechId });
    if (!isObject(reply)) return { ok: false, problem: 'failed' };
    if (reply.ok === true) return { ok: true };
    return { ok: false, problem: reply.problem === 'off' || reply.problem === 'muted' ? reply.problem : 'failed' };
  },
  stop() {
    send({ type: 'stop-speech' }).catch(() => undefined);
  },
  async report() {
    await send({ type: 'voice-problem', step: 'wait' });
  },
  onEnded(listener) {
    speechEndedListeners.push(listener);
  },
};

/**
 * Answers each offer-decision message with sendResponse(), even one that the link ignores,
 * because the service worker treats an unanswered message as a tab without a content script.
 * It answers each ping too, and does nothing else for it: the service worker sends one when the
 * tab starts loading, to learn whether this content script, with its Watcher started, still runs
 * in the tab (design.md "Interruption_Governor", per-tab flags). This listener starts only after
 * the Watcher, so a new document answers no ping before then. A summon message goes to the
 * Speech_Bubble; without one (no overlay), the reply says nothing was summoned. A get-selection
 * message gets the selected words, and an explain-selection message goes to the Speech_Bubble (task 27.5). A
 * settings-changed message passes Voice_Output and the Summon shortcut to the Speech_Bubble,
 * closes a shown Unsolicited_Offer when Quiet_Mode is on, sets the Text_Size, and passes the new
 * times to the Watcher, with no reply (13.4). Other messages are left for the listeners of later tasks.
 */
function listen(link: GovernorLink, overlay: Overlay | null, bubble: SpeechBubble | null): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isObject(message)) return false;
    if (message.type === 'ping') {
      sendResponse();
      return false;
    }
    if (message.type === 'summon') {
      const source = message.source === 'shortcut' || message.source === 'button' ? message.source : 'toolbar';
      sendResponse(bubble?.summon(source) ?? { summoned: false, pageKey: currentPageKey() });
      return false;
    }
    // "Ask the Ghost about this" (task 27.5): the worker asks for the selected words, or sends the ones
    // that the context menu gave. A selection inside a box that the User types in counts as none.
    if (message.type === 'get-selection') {
      sendResponse({ text: readSelection(document) });
      return false;
    }
    if (message.type === 'explain-selection') {
      const text = typeof message.text === 'string' && !selectionInField(document) ? message.text : '';
      sendResponse(bubble?.explain(text) ?? { summoned: false, pageKey: currentPageKey() });
      return false;
    }
    if (message.type === 'speech-ended') {
      // Only the extension's service worker says it (task 24.1).
      if (sender.id === chrome.runtime.id && sender.tab === undefined && typeof message.speechId === 'string') for (const listener of speechEndedListeners) listener(message.speechId);
      return false;
    }
    if (message.type === 'settings-changed') {
      const { quietMode, textSize, hesitationMs, abandonMs, cornerGhost } = readSettings(message.settings);
      trustedSites = readSettings(message.settings).trustedSites;
      cloudChosen = readSettings(message.settings).modelLocation === 'cloud';
      localFallback = readSettings(message.settings).localVoiceFallback;
      bubble?.updateSettings(bubbleSettings(message.settings));
      // Closing it is no Dismissal: the User did not turn it down.
      if (quietMode && bubble?.state?.kind === 'offer') bubble.show(null);
      overlay?.setTextSize(textSize);
      overlay?.setCornerGhost(cornerGhost);
      link.setTimes({ hesitationMs, abandonMs });
      return false;
    }
    if (message.type !== 'offer-decision') return false;
    try {
      link.receive(message);
    } finally {
      sendResponse();
    }
    return false;
  });
}

/**
 * Checks the host name against the Brand_List at page load, with no AI_Model and no network,
 * and shows the lookalike-site Scam_Warning card on a match (8.1, 8.2). It also starts the
 * tech-support check, which shows its card once per Page load at SCAM_CLEAR_SCORE (8.3), and the three
 * rule-based checks of task 27.8. None reads Quiet_Mode or the Offer_Budget, so both show in Quiet_Mode too (8.16). A lookalike-site
 * warning closed on this Page_Key within WARNING_HOLDBACK_MS, as the page-start reply lists,
 * stays closed (8.15).
 */
export function startScamWarnings(overlay: Overlay, link: GovernorLink, reply: unknown, summonShortcut: () => string, bubble: SpeechBubble): WarningCards {
  const closed = isObject(reply) && Array.isArray(reply.closedWarnings) ? reply.closedWarnings : [];
  // Each card gets the Ask_Someone_Button, whose message names the card's warning (9.1, 9.10).
  const onShown = (card: WarningCard): void => {
    const warning = { type: card.type, ...(card.brand === undefined ? {} : { brand: card.brand }) };
    card.actions.append(askButton(document, () => void askSomeone(document, send, (state) => bubble.show(state), warning).catch(logContentError)));
  };
  let rules: { recheck(): void } | null = null;
  // A card that closes leaves room for a rule-based card that waited (task 27.8).
  const onClosed = (): void => rules?.recheck();
  const cards = startWarningCards({ regions: overlay.regions, summonShortcut, onShown, onClosed, onBubbleShown: (shown) => link.setBubbleShown(shown) });
  // The page-start reply carries the trusted websites that this Page loads with (17.4).
  const replySites = readSettings(isObject(reply) ? reply.settings : undefined).trustedSites;
  const trusted = isTrustedHost(location.hostname, replySites);
  const brand = trusted ? null : lookalikeBrand(location.hostname, BRANDS);
  if (brand !== null && !closed.includes('lookalike-site')) cards.show({ type: 'lookalike-site', brand: brand.name });
  startTechSupportCheck(document, () => cards.show({ type: 'tech-support' }));
  // The three rule-based warnings (task 27.8): payment, one-time code, and pressure language. Each shows once per Page load, at most 2 at a time.
  rules = startRuleWarnings(document, {
    show: (finding) => cards.show({ type: finding.type, ...(finding.detail === undefined ? {} : { method: finding.detail }) }),
    openCount: () => cards.cards.filter((card) => (RULE_ORDER as readonly string[]).includes(card.type)).length,
    closed,
  });
  if (!closed.includes('brand-login')) {
    startBrandLoginCheck(
      document,
      location.hostname,
      (brand) => cards.show({ type: 'brand-login', brand: brand.name }),
      (host) => isTrustedHost(host, trustedSites),
    );
  }
  return cards;
}

async function start(): Promise<void> {
  const pageKey = pageKeyOf(new URL(location.href));
  const reply = await send({ type: 'page-start', pageKey, domain: location.hostname }).catch(() => undefined);
  // Without an answer, the Watcher uses the default Hesitation_Time and Abandon_Time, and the
  // Ghost_UI the default Text_Size.
  const rawSettings = isObject(reply) ? reply.settings : undefined;
  const { hesitationMs, abandonMs, textSize } = readSettings(rawSettings);
  trustedSites = readSettings(rawSettings).trustedSites;
  cloudChosen = readSettings(rawSettings).modelLocation === 'cloud';
  localFallback = readSettings(rawSettings).localVoiceFallback;
  const link = linkWatcher({ send, hesitationMs, abandonMs });
  // The Ghost_UI's overlay host goes on the Page once the body exists. It starts after the
  // Watcher, so a Ghost_UI that fails stops no Struggle_Signal. The overlay that it returns holds
  // the only reference to the closed shadow root, for the rest of the Ghost_UI (tasks 8.4 to
  // 8.11), and is null in a browser without popovers.
  let bubble: SpeechBubble | null = null;
  let overlay: Overlay | null = null;
  try {
    // After a reload of the extension this script loses its connection to Chrome, and
    // chrome.runtime.id becomes undefined, so its overlay gives way to the new instance's.
    overlay = startOverlay({
      textSize,
      isCurrent: () => chrome.runtime?.id !== undefined,
      cornerGhost: readSettings(rawSettings).cornerGhost,
      // A press of the corner button asks for a Summon as a toolbar click does: the service worker
      // sends the summon message back with source 'button' and saves the Summon (task 27.1).
      onCornerPress: () => void send({ type: 'summon', source: 'button' }).catch(logContentError),
    });
    if (overlay !== null) {
      const help = helpRequester({ send, pageKey: currentPageKey, outlineMaxChars, isTrusted: (host) => isTrustedHost(host, trustedSites) });
      // The bubble and Show_Me_Mode each need the other, so the bubble's callbacks look it up late.
      let showMe: ShowMe | null = null;
      bubble = startBubble({
        overlay,
        link,
        help,
        pageKey: currentPageKey,
        onHelpOutcome: (outcome) => showMe?.showSummary(outcome),
        onNextStep: () => showMe?.next(),
        onShow: (state) => showMe?.bubbleChanged(state),
        onAnswerTarget: (target, state) => showMe?.pointAt(target, state),
        onPauseSteps: () => showMe?.pause(),
        onResumeSteps: () => showMe?.resume(),
        // The tab never opens the microphone: the service worker records in the offscreen document (task 23.2).
        voice: voiceRequester(send),
        // With Gemini chosen, every text is read in Gemini's natural voice. The computer's voice reads only
        // without Gemini, or when the Caregiver allows it after a failure (task 24.6).
        speaker: createNaturalSpeaker({ local: createSpeaker(), useCloud: () => cloudChosen, localFallback: () => localFallback, remote: remoteVoice }),
        settings: bubbleSettings(rawSettings),
        onAskSomeone: (concern) => {
          askSomeone(document, send, (state) => bubble?.show(state), undefined, concern).catch(logContentError);
        },
        isThisSafe: true,
      });
      // Model_Location is always Gemini or the on-device AI, so a page error is always put to the AI.
      // When no AI answers, the fixed hint stays (task 24.11).
      showMe = startShowMe({ overlay, bubble, help, explainErrors: () => true, myDetail: askMyDetail });
      // The Governor allows an offer: the service worker gets its speech ready first, so the clip
      // is kept or on its way when the offer shows and is read (task 24.6). It checks the settings too.
      link.setOfferHandler(() => {
        if (cloudChosen && bubble?.state === null) send({ type: 'warm-voice', text: spokenText({ kind: 'offer' }) }).catch(() => undefined);
        return bubble?.showOffer() ?? false;
      });
      startScamWarnings(overlay, link, reply, () => bubbleSettings(rawSettings).summonShortcut, bubble);
    }
  } finally {
    listen(link, overlay, bubble);
  }
}

/** Logs only the module and the error's name, never page text (design.md "Error Handling"). */
function logContentError(error: unknown): void {
  console.error('content:', error instanceof Error ? error.name : 'Error');
}

/**
 * Set on the isolated world's global object by the first run. The service worker injects this
 * script into tabs that were open before an install, update, or reload (summon.ts), so a tab can
 * get it twice in the same world, and the second run must do nothing. A script from an earlier
 * extension instance runs in its own world and can't see this flag; the overlay replaces its host.
 */
const STARTED_FLAG = '__kindlyGhostContentStarted';

const world = globalThis as typeof globalThis & { [STARTED_FLAG]?: true };
if (world[STARTED_FLAG] !== true) {
  world[STARTED_FLAG] = true;
  start().catch(logContentError);
}
