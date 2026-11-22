// npm run record:demo (tasks 25.1 and 26.3). Records a feature tour of Kindly Ghost into
// demo/kindly-ghost-demo.mp4, with or without narration. It builds the extension into dist-demo/ with the open shadow root
// of the axe test build, so Playwright can find the Ghost's buttons, serves the fixture pages in
// tests/fixtures/ and the scam pages in tests/scam-pages/ from local servers, and plays one
// scripted scene per Playwright page. Each page records its own clip, which opens with a 1.5-second
// title card, and shows a caption bar at the bottom (tools/demo-captions.ts). The narration script
// (tools/demo-narration.ts) is saved as demo/narration.json. The scenes save a still of each key
// moment into demo/frames/. ffmpeg then joins the clips, mixes in the narration, and an SRT file
// is written next to the video.
//
// Options (task 26.3):
//   (none)             Recorded answers, silent video with captions, and an SRT file.
//   --live             The real Gemini answers. Needs GEMINI_API_KEY in the environment. The key is
//                      saved in the settings of the temporary browser profile only, which is deleted
//                      when the run ends. It is never printed, written to a file, or shown in the video.
//                      Each scene has a key-moment check, and a scene that fails it is tried again
//                      (up to 2 more times) in a fresh page.
//   --narrate          Reads each scene's narration (demo/narration.json) with Gemini's speech model
//                      and mixes it into the video. Needs GEMINI_API_KEY. The audio is cached in
//                      demo/narration/, so a re-run makes no request.
//   --stand-in         With --live, runs the live checks and retries against the recorded answers and a
//                      made-up key. For testing the tool. No key, no request.
//   --fake-narration   Mixes a quiet test tone of a plausible length instead, with no API call, to
//                      test the mixing. The tones are kept in demo/narration-fake/.
//
// Without --live, context.route() answers every Gemini request with fixed, plain answers, and the
// host resolver sends Google's name nowhere, so no request can reach the real API. A key in the
// environment is then ignored by the recording.
//
// The script only moves the mouse and types, as a person would. The Ghost itself never acts on a page.
import { execFile } from 'node:child_process';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { chromium, type BrowserContext, type Locator, type Page, type Route, type Worker } from '@playwright/test';
import { build } from 'vite';
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { CAPTIONS } from './demo-captions.ts';
import { stubAnswer } from './demo-answers.ts';
import {
  cachedNarration,
  cuesOf,
  fakeWav,
  lengthReport,
  makeLogger,
  MAX_VIDEO_S,
  NARRATION,
  planScenes,
  REQUEST_GAP_MS,
  requestSpeech,
  srtOf,
  wavSeconds,
  type SceneTiming,
} from './demo-narration.ts';
import { CLOUD_KEY_PATTERN, ERROR_SETTLE_MS, SAFETY_NOTES, WARNING_TEXT } from '../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import type { Settings } from '../src/shared/types.ts';
import { FIELD_LABELS, SAVED_MESSAGE } from '../src/panel/text.ts';
import { OPEN_SHADOW_BUILD_MODE } from '../src/ui/build-mode.ts';
import {
  ANSWERED_BY_LABELS,
  ASK_LABEL,
  BUTTON_LABELS,
  CORNER_BUTTON_NAME,
  DETAIL_COPIED_MESSAGE,
  OFFER_MESSAGE,
  SAFETY_VERDICT_LINES,
  copyDetailLabel,
  detailLabel,
  pageSaysMessage,
} from '../src/ui/text.ts';
import { startFixtureServer, type FixtureServer } from '../tests/support/fixture-server.ts';

const run = promisify(execFile);
const fromRoot = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));

/** Kept apart from dist/, dist-dev/, dist-test/, and dist-axe/, which other tools rebuild. */
const EXTENSION_DIR = fromRoot('dist-demo');
const DEMO_DIR = fromRoot('demo');
const RAW_DIR = join(DEMO_DIR, 'raw');
const CLIP_DIR = join(DEMO_DIR, 'clips');
const CARD_DIR = join(DEMO_DIR, 'cards');
const FRAME_DIR = join(DEMO_DIR, 'frames');
const NARRATION_DIR = join(DEMO_DIR, 'narration');
/** Test tones live apart from the real audio, so a fake file is never taken for a cached one. */
const FAKE_NARRATION_DIR = join(DEMO_DIR, 'narration-fake');
const OUTPUT = join(DEMO_DIR, 'kindly-ghost-demo.mp4');
const SUBTITLES = join(DEMO_DIR, 'kindly-ghost-demo.srt');
const SCAM_DIR = fromRoot('tests/scam-pages');
const NARRATION_FILE = join(DEMO_DIR, 'narration.json');
const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE ?? '/opt/homebrew/bin/ffprobe';

const SIZE = { width: 1280, height: 720 } as const;
const LOOKALIKE_HOST = 'paypa1.com';
/** Ends in .test, a name that can never be a real website (RFC 6761). */
const TECH_SUPPORT_HOST = 'pc-help-desk.test';
/** The fake webmail host for the "Is this safe?" pages in tests/scam-pages/ (task 27.4). Also a .test name. */
const WEBMAIL_HOST = 'webmail.test';
const REAL_HOST = 'www.paypal.com';
/** A title card shows for 1.5 seconds, so the video stays short (task 27.10). */
const CARD_MS = 1_500;
const KEY_DELAY_MS = 70;

const flags = new Set(process.argv.slice(2));
const live = flags.has('--live');
const narrate = flags.has('--narrate');
const fakeNarration = flags.has('--fake-narration');
/** For testing the live checks: --live with the recorded answers and a made-up key, so no key is needed and no request leaves the computer. */
const standIn = flags.has('--stand-in');
/** Whether the recorded answers stand in for Gemini. */
const recordedAnswers = !live || standIn;
/** The key from the environment, used only by --live and --narrate, and never printed. */
const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
/** Every line that this tool prints goes through here, which removes the key first. */
const out = makeLogger(apiKey);
/** A made-up key in the right shape, for recorded answers only. */
const STUB_KEY = `AIza${'k'.repeat(35)}`;
/** How long a live answer may take before a scene's key moment, in ms. */
const LIVE_WAIT_MS = 25_000;
/** How many more times a live scene is tried when its key-moment check fails. */
const LIVE_RETRIES = 2;

/** Checks the flags, and stops with a plain message when they can't be used. */
function checkFlags(): void {
  const known = new Set(['--live', '--narrate', '--fake-narration', '--stand-in']);
  const unknown = [...flags].filter((flag) => !known.has(flag));
  if (unknown.length > 0) {
    out.error(`Unknown option: ${unknown.join(', ')}. The options are --live, --narrate, and --fake-narration.`);
    process.exit(1);
  }
  if (narrate && fakeNarration) {
    out.error('Use --narrate or --fake-narration, not both.');
    process.exit(1);
  }
  if (((live && !standIn) || narrate) && apiKey === '') {
    out.log('This needs your Gemini key in the GEMINI_API_KEY environment variable. Run it like this:');
    out.log('');
    out.log(`  GEMINI_API_KEY=<your key> npm run record:demo -- ${[...flags].join(' ')}`);
    out.log('');
    out.log('The key is sent only to Google. It is never printed or saved in a file.');
    process.exit(1);
  }
  if (apiKey !== '' && !CLOUD_KEY_PATTERN.test(apiKey)) {
    out.error('GEMINI_API_KEY does not look like a Gemini key. Check it and try again.');
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------------------------
// The Gemini stand-in: the recorded answers in tools/demo-answers.ts, for the pages and questions in the scenes.

const POSTCODE_QUESTION = 'Where do I put my postcode?';

async function answerGemini(route: Route): Promise<void> {
  let answer: object | null;
  try {
    answer = stubAnswer(route.request().postDataJSON());
  } catch {
    answer = null;
  }
  if (answer === null) {
    await route.fulfill({ status: 404, body: 'Not part of the demo' });
    return;
  }
  await route.fulfill({ json: { responseId: 'demo', candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] } });
}

// ---------------------------------------------------------------------------------------------
// Title cards and the pointer dot.

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char);
}

/** Writes a title card page and gives its file address. */
async function writeCard(file: string, title: string, lines: readonly string[]): Promise<string> {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  html, body { margin: 0; height: 100%; }
  body { display: flex; flex-direction: column; justify-content: center; padding: 0 120px; box-sizing: border-box;
    background: #14306b; color: #fff; font-family: "Helvetica Neue", Arial, sans-serif; }
  h1 { font-size: 76px; font-weight: bold; margin: 0 0 36px; }
  p { font-size: 38px; line-height: 1.35; margin: 0 0 18px; max-width: 26em; }
</style></head>
<body><h1>${escapeHtml(title)}</h1>${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')}</body></html>
`;
  const path = join(CARD_DIR, file);
  await writeFile(path, html);
  return pathToFileURL(path).href;
}

/**
 * Runs in every page before its own scripts. It adds a red dot that follows the mouse, because
 * the recorded video has no system pointer. The dot is aria-hidden, takes no pointer events, sits
 * outside the Ghost_UI host, and moves through a stylesheet rule, so no attribute on the Page
 * changes as it moves. It is a manual popover, so it can show above the Ghost's own popover.
 */
function installPointer(): void {
  if (window !== window.top) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    'kindly-demo-pointer { display: block; position: fixed; inset: auto; left: 0; top: 0; margin: -11px 0 0 -11px; padding: 0; ' +
      'width: 22px; height: 22px; box-sizing: border-box; border-radius: 50%; border: 3px solid #fff; background: rgb(214 40 40 / 0.85); ' +
      'box-shadow: 0 0 0 1px rgb(0 0 0 / 0.6); pointer-events: none; overflow: visible; z-index: 2147483647; transform: translate(-100px, -100px); }',
  );
  const rule = sheet.cssRules[0] as CSSStyleRule;
  let dot: HTMLElement | null = null;
  const place = (x: number, y: number): void => {
    rule.style.transform = `translate(${x}px, ${y}px)`;
  };
  const add = (): void => {
    if (dot !== null) return;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    dot = document.createElement('kindly-demo-pointer');
    dot.setAttribute('aria-hidden', 'true');
    dot.setAttribute('popover', 'manual');
    document.documentElement.append(dot);
    dot.showPopover();
  };
  addEventListener('mousemove', (event) => place(event.clientX, event.clientY), { capture: true, passive: true });
  /** Puts the dot back on top of any popover shown since, at the given place. */
  (window as unknown as { kindlyDemoPointer: (x: number, y: number) => void }).kindlyDemoPointer = (x, y) => {
    add();
    place(x, y);
    if (dot?.matches(':popover-open')) dot.hidePopover();
    dot?.showPopover();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add, { once: true });
  else add();
}

/**
 * Runs in every page before its own scripts. It adds the caption bar: white text on a dark
 * background at 28 px, fixed at the bottom of the page, aria-hidden, with no pointer events, and
 * outside the Ghost_UI host. It is a manual popover, so it shows above the Ghost's own popover.
 * Four times a second it checks whether the Ghost's bubble, sprite, or corner button would sit under the bar, and
 * if so moves the bar to the top of the page, unless that is covered too. It changes a stylesheet
 * rule only, so no attribute on the Page changes when it moves.
 */
function installCaption(): void {
  if (window !== window.top) return;
  const BAR_HEIGHT = 84;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    'kindly-demo-caption { display: block; position: fixed; inset: auto; left: 0; right: 0; bottom: 0; width: 100%; height: auto; margin: 0; ' +
      'padding: 14px 40px; box-sizing: border-box; border: 0; overflow: visible; background: #111; color: #fff; ' +
      'font: 28px/1.3 "Helvetica Neue", Arial, sans-serif; text-align: center; pointer-events: none; z-index: 2147483647; }',
  );
  const rule = sheet.cssRules[0] as CSSStyleRule;
  let bar: HTMLElement | null = null;
  let text = '';
  const covered = (from: number, to: number): boolean => {
    const root = document.querySelector('html > div[popover]')?.shadowRoot;
    if (!root) return false;
    return [...root.querySelectorAll('.bubble, .ghost, .corner')].some((each) => {
      if ((each as HTMLElement).hidden) return false;
      const box = each.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.bottom > from && box.top < to;
    });
  };
  const place = (): void => {
    const top = covered(innerHeight - BAR_HEIGHT, innerHeight) && !covered(0, BAR_HEIGHT);
    rule.style.top = top ? '0' : 'auto';
    rule.style.bottom = top ? 'auto' : '0';
  };
  const add = (): void => {
    if (bar !== null) return;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    bar = document.createElement('kindly-demo-caption');
    bar.setAttribute('aria-hidden', 'true');
    bar.setAttribute('popover', 'manual');
    document.documentElement.append(bar);
  };
  (window as unknown as { kindlyDemoCaption: (value: string) => void }).kindlyDemoCaption = (value) => {
    text = value;
    add();
    if (bar === null) return;
    bar.textContent = text;
    place();
    if (text === '') {
      if (bar.matches(':popover-open')) bar.hidePopover();
    } else {
      if (bar.matches(':popover-open')) bar.hidePopover();
      bar.showPopover();
    }
  };
  setInterval(() => {
    if (text !== '') place();
  }, 250);
}

// ---------------------------------------------------------------------------------------------
// What the person does.

const pointers = new WeakMap<Page, { x: number; y: number }>();

const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

const captions = new WeakMap<Page, string>();
/** The name of the scene being played, for the names of its stills. */
let currentSlug = '';

async function showCaption(page: Page): Promise<void> {
  const text = captions.get(page) ?? '';
  await page
    .evaluate((value) => (window as unknown as { kindlyDemoCaption?: (value: string) => void }).kindlyDemoCaption?.(value), text)
    .catch(() => undefined);
}

/** Shows one of the captions in tools/demo-captions.ts at the bottom of the page, and keeps it across page loads. */
async function say(page: Page, id: string): Promise<void> {
  const found = CAPTIONS.find((each) => each.id === id);
  if (found === undefined) throw new Error(`No caption "${id}".`);
  captions.set(page, found.caption);
  await showCaption(page);
}

/** Saves a still of the page at a key moment into demo/frames/, named by scene and moment. */
async function still(page: Page, moment: string): Promise<void> {
  await page.screenshot({ path: join(FRAME_DIR, `${currentSlug}-${moment}.png`) });
}

/** Moves the mouse to the middle of the element in 20 steps, with the dot on top. */
async function pointAt(page: Page, target: Locator): Promise<{ x: number; y: number }> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error('The element to point at has no box.');
  const from = pointers.get(page) ?? { x: SIZE.width / 2, y: SIZE.height / 2 };
  await page.evaluate(({ x, y }) => (window as unknown as { kindlyDemoPointer?: (x: number, y: number) => void }).kindlyDemoPointer?.(x, y), from);
  await page.mouse.move(from.x, from.y);
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(to.x, to.y, { steps: 20 });
  pointers.set(page, to);
  await pause(page, 350);
  return to;
}

/** Scrolls one part of the bubble with the mouse wheel, as a person does to read the rest of it. */
async function scrollBubble(page: Page, part: 'main' | 'lower' = 'main'): Promise<void> {
  const main = page.locator(`.${part}`).first();
  if (!(await main.isVisible())) return;
  await pointAt(page, main);
  await page.mouse.wheel(0, 400);
  await pause(page, 600);
}

async function clickOn(page: Page, target: Locator): Promise<void> {
  const { x, y } = await pointAt(page, target);
  await page.mouse.click(x, y);
}

async function typeSlowly(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text, { delay: KEY_DELAY_MS });
}

const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });

/** A paragraph of the Ghost_UI with exactly this text, not the copy in its role="status" or role="alert" region. */
function shows(page: Page, text: string): Locator {
  const pattern = new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return page.locator(':not([role="status"]):not([role="alert"]) > p', { hasText: pattern }).first();
}

async function waitFor(target: Locator, timeout = live ? LIVE_WAIT_MS : 15_000): Promise<void> {
  await target.waitFor({ state: 'visible', timeout });
}

/** Whether the Spotlight is on the element that the selector names: the middle of the element is inside the Spotlight. */
async function spotlightIsOn(page: Page, selector: string): Promise<boolean> {
  const spot = await page.locator('.spotlight').first().boundingBox().catch(() => null);
  const target = await page.locator(selector).first().boundingBox().catch(() => null);
  if (spot === null || target === null) return false;
  const x = target.x + target.width / 2;
  const y = target.y + target.height / 2;
  return x >= spot.x && x <= spot.x + spot.width && y >= spot.y && y <= spot.y + spot.height;
}

/** Waits up to `timeout` ms for the Spotlight to be on the element. Gives false when it never is. */
async function spotlightReaches(page: Page, selector: string, timeout: number): Promise<boolean> {
  const until = Date.now() + timeout;
  for (;;) {
    if (await spotlightIsOn(page, selector)) return true;
    if (Date.now() >= until) return false;
    await pause(page, 250);
  }
}

/**
 * Waits for a step. With the recorded answers the step has a known sentence. A live answer is
 * worded by Gemini, so the key moment is that the Spotlight is on the box that the step is about.
 */
async function reach(page: Page, text: string, selector: string): Promise<void> {
  if (!live) return waitFor(shows(page, text));
  if (!(await spotlightReaches(page, selector, LIVE_WAIT_MS))) throw new Error(`The Spotlight did not reach ${selector}.`);
}

/** In live mode, checks that the answer on show says that Gemini wrote it, and not the simple rules. */
async function answeredByGemini(page: Page): Promise<void> {
  if (!live) return;
  await waitFor(page.getByText(ANSWERED_BY_LABELS.cloud, { exact: true }).first());
}

/** Opens a page and waits for the content script, which listens once the overlay host is on the Page. */
async function openPage(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.locator('html > div[popover]').waitFor({ state: 'attached', timeout: 15_000 });
}

/** Does what the Summon shortcut does: the service worker's summon message to the tab (src/background/summon.ts). */
async function summon(worker: Worker, page: Page): Promise<void> {
  await worker.evaluate(async (url) => {
    const found = (await chrome.tabs.query({})).find((each) => each.url === url);
    if (found?.id === undefined) throw new Error('No tab has the page.');
    await chrome.tabs.sendMessage(found.id, { type: 'summon', source: 'shortcut' }, { frameId: 0 });
  }, page.url());
}

/** Does what a click on the menu item "Ask the Ghost about this" does: the service worker's own contextMenus listeners run with the selected words (tests/e2e/explain-selection.spec.ts). */
async function askAboutSelection(worker: Worker, page: Page): Promise<void> {
  const selected = (await page.evaluate(() => window.getSelection()?.toString() ?? '')).trim();
  if (selected === '') throw new Error('No words are selected.');
  await worker.evaluate(
    async ({ url, text }) => {
      const found = (await chrome.tabs.query({})).find((each) => each.url === url);
      if (found === undefined) throw new Error('No tab has the page.');
      (chrome.contextMenus.onClicked as unknown as { dispatch(info: object, tab: chrome.tabs.Tab): void }).dispatch({ menuItemId: 'ask-ghost-selection', selectionText: text }, found);
    },
    { url: page.url(), text: selected },
  );
}

/** Selects a whole paragraph with a triple click, as a person does. The Watcher knows that this is a selection, so no offer appears. */
async function selectParagraph(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error('The paragraph has no box.');
  const at = { x: box.x + Math.min(box.width / 2, 250), y: box.y + 8 };
  const start = pointers.get(page) ?? { x: SIZE.width / 2, y: SIZE.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.move(at.x, at.y, { steps: 20 });
  await page.mouse.click(at.x, at.y, { clickCount: 3 });
  pointers.set(page, at);
}

/** Presses "Next step" until the step's text shows, or in live mode until the Spotlight is on the element. */
async function nextUntil(page: Page, text: string, selector: string): Promise<void> {
  for (let count = 0; count < 8; count++) {
    if (live ? await spotlightIsOn(page, selector) : await shows(page, text).isVisible()) return;
    await clickOn(page, button(page, BUTTON_LABELS.next));
    // A live answer for the steps takes a few seconds, and the Spotlight shows when it comes.
    if (live) await page.locator('.spotlight').waitFor({ state: 'visible', timeout: LIVE_WAIT_MS }).catch(() => undefined);
    await pause(page, 900);
  }
  await reach(page, text, selector);
}

/** Presses the government form's "Continue" with every box empty, twice, so the same errors show twice. */
async function submitEmptyTwice(page: Page): Promise<void> {
  await clickOn(page, page.locator('#continue'));
  await waitFor(page.locator('.error-summary'));
  await pause(page, ERROR_SETTLE_MS + 250);
  await clickOn(page, page.locator('#continue'));
}

// ---------------------------------------------------------------------------------------------
// The scenes.

interface Env {
  context: BrowserContext;
  worker: Worker;
  panelUrl: string;
  fixture: (name: string) => string;
  scamPort: string;
}

interface Scene {
  name: string;
  line: string;
  /** For the opening and closing cards: more lines, and no page after the card. */
  extra?: readonly string[];
  cardOnly?: boolean;
  /** Settings this scene needs on top of the demo's own, such as a saved postcode. */
  settings?: Partial<Settings>;
  play?: (page: Page, env: Env) => Promise<void>;
}

const POSTCODE = 'SW1A 1AA';
/** Where the explanation of the selected paragraph ends, in the recorded answer (tools/demo-answers.ts). */
const EXPLAIN_END = 'you must say no before the deadline.';
/** The made-up webmail page with the scam message, on the host that only the demo resolves. */
const SCAM_EMAIL_PAGE = 'scam-email.html';

const SCENES: readonly Scene[] = [
  {
    name: 'Kindly Ghost',
    line: 'A calm helper for people who find websites hard',
    extra: [live ? (standIn ? 'Gemini: live (test run with recorded answers)' : 'Gemini: live') : 'Gemini: recorded answers', 'Captions tell the story.'],
    cardOnly: true,
  },
  {
    name: 'Always there',
    line: 'The small Ghost in the corner of every page.',
    async play(page, { fixture }) {
      await openPage(page, fixture('explain-selection.html'));
      await say(page, 'corner');
      const corner = page.getByRole('button', { name: CORNER_BUTTON_NAME });
      await waitFor(corner);
      await pause(page, 1_500);
      await still(page, 'corner');
      await clickOn(page, corner);
      await say(page, 'hello');
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 400);
      await still(page, 'hello');
      await pause(page, 2_800);
    },
  },
  {
    name: 'Stuck on a form',
    line: 'Margaret presses "Continue" twice on an empty form.',
    async play(page, { fixture }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'offer');
      await pause(page, 500);
      await submitEmptyTwice(page);
      await waitFor(page.getByText(OFFER_MESSAGE, { exact: true }));
      await pause(page, 400);
      await still(page, 'offer');
      await pause(page, 1_500);
      await clickOn(page, button(page, BUTTON_LABELS.accept));
      await waitFor(button(page, BUTTON_LABELS.next));
      await answeredByGemini(page);
      await say(page, 'summary');
      await pause(page, 300);
      await scrollBubble(page, 'lower');
      await still(page, 'summary');
      await pause(page, 1_500);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      // The boxes show the page's errors now, and the first step is the first box.
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
      await pause(page, 1_500);
    },
  },
  {
    name: 'A page error',
    line: 'The page says no to an email address.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('email-signup.html'));
      await say(page, 'error');
      await pause(page, 500);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 800);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      await reach(page, 'Type your email address in the "Email address" box.', '#email');
      await pause(page, 300);
      await clickOn(page, page.locator('#email'));
      await typeSlowly(page, 'margaret@example.com');
      await pause(page, 300);
      await page.keyboard.press('Tab');
      await waitFor(shows(page, pageSaysMessage('This email address is not available.')));
      if (!live) await waitFor(page.getByText('Someone may already use this email address.', { exact: false }).first());
      await pause(page, 400);
      await scrollBubble(page, 'lower');
      await still(page, 'error-quote');
      await pause(page, 1_800);
    },
  },
  {
    name: 'Ask the Ghost',
    line: 'You can type a question while you follow the steps.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'ask');
      await pause(page, 500);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 500);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
      await pause(page, 500);
      await clickOn(page, page.getByLabel(ASK_LABEL, { exact: true }));
      await typeSlowly(page, POSTCODE_QUESTION);
      await pause(page, 300);
      await page.keyboard.press('Enter');
      if (!live) await waitFor(page.getByText('Type your postcode in the "Postcode" box.').first());
      // The key moment: the Spotlight moves from the name box to the postcode box.
      if (!(await spotlightReaches(page, '#postcode', live ? LIVE_WAIT_MS : 15_000))) throw new Error('The Spotlight did not reach the postcode box.');
      await waitFor(page.getByRole('button', { name: /^Back to: / }));
      await answeredByGemini(page);
      await pause(page, 400);
      await still(page, 'answer-spotlight');
      await pause(page, 2_800);
      await clickOn(page, page.getByRole('button', { name: /^Back to: / }));
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
    },
  },
  {
    name: 'My details',
    line: 'The Ghost can show a detail that you saved, such as your postcode.',
    settings: { myDetails: { ...DEFAULT_SETTINGS.myDetails, postcode: POSTCODE } },
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'details');
      await pause(page, 400);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 400);
      // Steps go in page order, so press "Next step" until the postcode step shows its saved detail.
      const line = page.getByText(`${detailLabel('postcode')} ${POSTCODE}`, { exact: true });
      for (let count = 0; count < 6 && !(await line.isVisible()); count++) {
        await clickOn(page, button(page, BUTTON_LABELS.next));
        if (live) await page.locator('.spotlight').waitFor({ state: 'visible', timeout: LIVE_WAIT_MS }).catch(() => undefined);
        await pause(page, 700);
      }
      await waitFor(line);
      const copy = button(page, copyDetailLabel('postcode'));
      await waitFor(copy);
      await still(page, 'saved-postcode');
      await pause(page, 1_000);
      await say(page, 'copy');
      await clickOn(page, copy);
      await waitFor(page.getByText(DETAIL_COPIED_MESSAGE, { exact: true }).first());
      await pause(page, 400);
      await still(page, 'copied');
      await pause(page, 700);
      // The person pastes it with their own hand. The Ghost never types into the page.
      await clickOn(page, page.locator('#postcode'));
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
      await pause(page, 600);
      if ((await page.locator('#postcode').inputValue()) !== POSTCODE) throw new Error('The pasted postcode is not in the box.');
      await still(page, 'pasted');
      await pause(page, 1_500);
    },
  },
  {
    name: 'Ask the Ghost about this',
    line: 'Select words that are hard to read, then ask the Ghost.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('explain-selection.html'));
      await say(page, 'selection');
      await pause(page, 500);
      await selectParagraph(page, page.locator('#letter'));
      await pause(page, 900);
      if (await page.getByText(OFFER_MESSAGE, { exact: true }).isVisible()) throw new Error('An offer showed while the paragraph was selected.');
      await still(page, 'selected');
      await askAboutSelection(worker, page);
      if (live) await answeredByGemini(page);
      else await waitFor(page.getByText(EXPLAIN_END, { exact: false }).first());
      await say(page, 'explain');
      await pause(page, 400);
      await still(page, 'explanation');
      await pause(page, 3_600);
    },
  },
  {
    name: 'Careful with passwords and cards',
    line: 'The cookie message, a password, and a card number.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('cookie-login.html'));
      await say(page, 'cookies');
      await pause(page, 500);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await waitFor(shows(page, SAFETY_NOTES.sensitive));
      await pause(page, 300);
      await scrollBubble(page, 'lower');
      await still(page, 'password-note');
      await pause(page, 1_800);
      await nextUntil(page, 'Press "Reject all" to say no to the cookies.', '#reject-all');
      await pause(page, 400);
      await still(page, 'decline-cookies');
      await pause(page, 2_600);
      await clickOn(page, page.locator('#reject-all'));
      await page.locator('#cookie-wall').waitFor({ state: 'hidden' });
      // Then a shop's checkout page.
      await openPage(page, fixture('shop-checkout.html'));
      await say(page, 'card');
      await pause(page, 500);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await nextUntil(page, 'Type the long number from the front of your card in the "Card number" box.', '#card-number');
      await waitFor(shows(page, SAFETY_NOTES.sensitive));
      await pause(page, 400);
      await still(page, 'card-note');
      await pause(page, 2_600);
    },
  },
  {
    name: 'No nagging',
    line: 'The Ghost does not ask again and again.',
    async play(page, { fixture, panelUrl }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'nagging');
      await pause(page, 400);
      await submitEmptyTwice(page);
      const offer = page.getByText(OFFER_MESSAGE, { exact: true });
      await waitFor(offer);
      await pause(page, 800);
      await page.keyboard.press('Escape');
      await offer.waitFor({ state: 'hidden' });
      // Struggling again during the cooldown brings no new offer.
      await submitEmptyTwice(page);
      await pause(page, 2_600);
      if (await offer.isVisible()) throw new Error('A new offer showed during the cooldown.');
      await still(page, 'quiet-cooldown');
      await page.goto(panelUrl);
      await say(page, 'quiet');
      await pause(page, 500);
      const quiet = page.getByLabel(FIELD_LABELS.quietMode, { exact: true });
      await clickOn(page, quiet);
      await waitFor(page.getByText(SAVED_MESSAGE, { exact: true }));
      await pause(page, 1_200);
    },
  },
  {
    name: 'A fake PayPal',
    line: 'The address is paypa1.com, with the number 1.',
    async play(page, { scamPort }) {
      await openPage(page, `http://${LOOKALIKE_HOST}:${scamPort}/phishing-login.html`);
      await say(page, 'fake');
      await waitFor(shows(page, WARNING_TEXT['lookalike-site'].replace('<brand>', 'PayPal')));
      await pause(page, 400);
      await still(page, 'lookalike-warning');
      await pause(page, 2_300);
      await clickOn(page, button(page, BUTTON_LABELS.askSomeone));
      const preview = page.getByText(/Is it OK to go on\?$/).first();
      await waitFor(preview);
      await say(page, 'ask-someone');
      // The person scrolls the bubble down to read the whole message.
      await preview.scrollIntoViewIfNeeded();
      await pause(page, 400);
      await still(page, 'ask-someone-preview');
      await pause(page, 3_000);
    },
  },
  {
    name: 'A fake tech-support alert',
    line: 'A page that says your computer is locked.',
    async play(page, { scamPort }) {
      await openPage(page, `http://${TECH_SUPPORT_HOST}:${scamPort}/tech-support.html`);
      await say(page, 'tech-support');
      await waitFor(shows(page, WARNING_TEXT['tech-support']));
      await pause(page, 400);
      await still(page, 'tech-support-warning');
      await pause(page, 3_000);
    },
  },
  {
    name: 'The real PayPal',
    line: 'A sign-in page on the real paypal.com address.',
    async play(page) {
      await openPage(page, `https://${REAL_HOST}/login`);
      await say(page, 'real');
      await waitFor(page.locator('#password'));
      await pause(page, 2_500);
      if ((await page.getByText('might not be the real').count()) > 0) throw new Error('The real brand host showed a warning.');
      await still(page, 'quiet-real-address');
      await pause(page, 600);
    },
  },
  {
    name: 'Is this safe?',
    line: 'A message from a stranger that asks for gift cards.',
    settings: {},
    async play(page, { scamPort, worker }) {
      await openPage(page, `http://${WEBMAIL_HOST}:${scamPort}/${SCAM_EMAIL_PAGE}`);
      await say(page, 'safe');
      await pause(page, 500);
      await summon(worker, page);
      const safe = button(page, BUTTON_LABELS.safe);
      await waitFor(safe);
      await pause(page, 1_000);
      await clickOn(page, safe);
      // The key moment: the verdict, with its signs and the message's own words.
      await waitFor(page.locator('.verdict'), live ? LIVE_WAIT_MS : 15_000);
      if ((await page.locator('.verdict').textContent())?.trim() !== SAFETY_VERDICT_LINES['looks-like-a-scam'] && !live) throw new Error('The verdict is not "looks like a scam".');
      await say(page, 'safe-signs');
      await pause(page, 400);
      await still(page, 'verdict');
      await pause(page, 3_800);
      await clickOn(page, button(page, BUTTON_LABELS.askSomeone));
      await waitFor(page.getByText(/Is it OK to go on\?$/).first());
      await say(page, 'safe-trust');
      await pause(page, 400);
      await still(page, 'ask-someone');
      await pause(page, 2_000);
    },
  },
  {
    name: 'Settings',
    line: 'Someone you trust can set up the Ghost.',
    async play(page, { panelUrl }) {
      // Only a glance at the simple settings. The panel's own tests cover the rest (task 27.10).
      await page.goto(panelUrl);
      await say(page, 'settings');
      await pause(page, 500);
      await still(page, 'settings');
      await pause(page, 3_200);
    },
  },
  { name: 'Kindly Ghost.', line: 'Built with Kiro.', cardOnly: true },
];

// ---------------------------------------------------------------------------------------------
// Recording and joining.

function slug(index: number, name: string): string {
  return `${String(index).padStart(2, '0')}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

async function launch(): Promise<{ context: BrowserContext; worker: Worker }> {
  const rules = [`MAP ${LOOKALIKE_HOST} 127.0.0.1`, `MAP www.${LOOKALIKE_HOST} 127.0.0.1`, `MAP ${TECH_SUPPORT_HOST} 127.0.0.1`, `MAP ${WEBMAIL_HOST} 127.0.0.1`];
  // With no key, Google's name goes nowhere, so the stand-in is the only answer.
  if (recordedAnswers) rules.push(`MAP ${new URL(GEMINI_ORIGIN).host} ~NOTFOUND`);
  const context = await chromium.launchPersistentContext('', {
    // The full Chromium build, which runs extensions in headless mode.
    channel: 'chromium',
    viewport: SIZE,
    recordVideo: { dir: RAW_DIR, size: SIZE },
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`, `--host-resolver-rules=${rules.join(', ')}`],
  });
  // A step that hangs fails its scene instead of stalling the whole run.
  context.setDefaultTimeout(20_000);
  context.setDefaultNavigationTimeout(30_000);
  await context.addInitScript(installPointer);
  await context.addInitScript(installCaption);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return { context, worker };
}

/**
 * Waits for the install's DEFAULT_SETTINGS, then saves the demo's settings. In live mode the key
 * goes in here, into the settings of the temporary profile, and nowhere else. It is passed in and
 * never printed. Saved again before each scene, so a scene that changed a setting (the quiet
 * mode, a trusted website) does not change the next one, or a retry.
 */
async function saveSettings(worker: Worker, extra: Partial<Settings> = {}): Promise<void> {
  for (let tries = 0; tries < 50; tries++) {
    if (await worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings !== undefined)) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  // Anna is the contact that "Ask someone I trust" writes to.
  const caregiver = { name: 'Anna', email: 'anna@example.com', phone: '' };
  const settings = { ...DEFAULT_SETTINGS, caregiver, modelLocation: 'cloud' as const, cloudApiKey: live && !standIn ? apiKey : STUB_KEY, voiceOutput: false, localVoiceFallback: false, ...extra };
  await worker.evaluate((value) => chrome.storage.local.set({ settings: value }), settings);
}

/** The first part of the footage that is cut off, in seconds (the blank page before the card shows). */
const TRIM_S = 0.4;

interface Recorded {
  /** The saved clip, or null when the scene failed and its clip was dropped. */
  path: string | null;
  /** When the title card ends in the clip, in seconds. */
  cardEnd: number;
  /** Whether the scene played to its end and passed its key-moment checks. */
  ok: boolean;
}

/**
 * Plays one scene in a page of its own, and saves its clip. A failed scene keeps its clip only
 * when `keepFailed` is set (the last live try, which is recorded anyway).
 */
async function record(index: number, scene: Scene, env: Env, keepFailed: boolean): Promise<Recorded> {
  await saveSettings(env.worker, scene.settings);
  const created = Date.now();
  const page = await env.context.newPage();
  await page.bringToFront();
  const lines = [scene.line, ...(scene.extra ?? [])];
  currentSlug = slug(index, scene.name);
  // The caption comes back after each page load in this scene.
  page.on('domcontentloaded', () => void showCaption(page));
  const card = await writeCard(`${slug(index, scene.name)}.html`, scene.name, lines);
  let ok = true;
  let cardEnd = CARD_MS / 1_000;
  try {
    await page.goto(card);
    await pause(page, scene.cardOnly && index === 0 ? CARD_MS + 500 : CARD_MS);
    // A scene that is only a card is narrated over its card, so its narration starts at the start.
    cardEnd = scene.cardOnly === true ? 0 : Math.max(0, (Date.now() - created) / 1_000 - TRIM_S);
    await scene.play?.(page, env);
    await pause(page, 500);
  } catch (error) {
    ok = false;
    out.error(`Scene "${scene.name}" failed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    await page.screenshot({ path: join(DEMO_DIR, `failed-${slug(index, scene.name)}.png`) }).catch(() => undefined);
  }
  const video = page.video();
  await page.close();
  if (video === null) return { path: null, cardEnd, ok: false };
  if (!ok && !keepFailed) {
    await video.delete().catch(() => undefined);
    return { path: null, cardEnd, ok };
  }
  const path = join(RAW_DIR, `${slug(index, scene.name)}.webm`);
  await video.saveAs(path);
  await video.delete();
  out.log(`Recorded "${scene.name}" in ${Math.round((Date.now() - created) / 1_000)} s.`);
  return { path, cardEnd, ok };
}

/** What went wrong in live mode, for the list at the end. */
const retried: { scene: string; tries: number }[] = [];
const stillFailing: string[] = [];

/**
 * Records one scene. In live mode a scene that fails its key-moment check is tried again, up to
 * LIVE_RETRIES times, in a fresh page. If it still fails, the last try is kept, with a warning.
 */
async function recordScene(index: number, scene: Scene, env: Env): Promise<Recorded> {
  const tries = live ? 1 + LIVE_RETRIES : 1;
  let last: Recorded = { path: null, cardEnd: CARD_MS / 1_000, ok: false };
  for (let attempt = 1; attempt <= tries; attempt++) {
    last = await record(index, scene, env, live && attempt === tries);
    if (last.ok) {
      if (attempt > 1) retried.push({ scene: scene.name, tries: attempt });
      return last;
    }
    if (attempt < tries) out.log(`Trying "${scene.name}" again in a fresh page (try ${attempt + 1} of ${tries}).`);
  }
  if (live) {
    retried.push({ scene: scene.name, tries });
    stillFailing.push(scene.name);
    out.error(`WARNING: the scene "${scene.name}" did not pass its key-moment check after ${tries} tries. It is recorded anyway. Look at it before you use the video.`);
  }
  return last;
}

// ---------------------------------------------------------------------------------------------
// Narration audio.

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Clip {
  index: number;
  name: string;
  path: string;
  cardEnd: number;
}

interface Spoken {
  file: string;
  seconds: number;
}

/**
 * The narration audio of each recorded scene, by scene name. With --narrate it comes from
 * Gemini's speech model, one request for each scene that is not in the cache, about 4 s apart.
 * With --fake-narration it is a quiet tone. With neither it is empty, and the video has no audio.
 */
async function makeNarration(clips: readonly Clip[]): Promise<Map<string, Spoken>> {
  const spoken = new Map<string, Spoken>();
  if (!narrate && !fakeNarration) return spoken;
  const dir = fakeNarration ? FAKE_NARRATION_DIR : NARRATION_DIR;
  let lastRequest = 0;
  const ask = fakeNarration
    ? (text: string): Promise<Buffer> => Promise.resolve(fakeWav(text))
    : async (text: string): Promise<Buffer> => {
        const wait = lastRequest + REQUEST_GAP_MS - Date.now();
        if (wait > 0) await sleep(wait);
        try {
          return await requestSpeech(text, apiKey, { fetch: (url, init) => fetch(url, init), sleep });
        } finally {
          lastRequest = Date.now();
        }
      };
  for (const clip of clips) {
    const line = NARRATION.find((each) => each.scene === clip.name);
    if (line === undefined) continue;
    const name = slug(clip.index, clip.name);
    try {
      const { wav, fromCache } = await cachedNarration(dir, name, line.narration, ask);
      const seconds = wavSeconds(wav);
      if (seconds <= 0) throw new Error('The audio could not be read.');
      spoken.set(clip.name, { file: join(dir, `${name}.wav`), seconds });
      out.log(`Narration for "${clip.name}": ${seconds.toFixed(1)} s${fromCache ? ' (kept from an earlier run, no request)' : fakeNarration ? ' (test tone)' : ''}.`);
    } catch (error) {
      out.error(`No narration for "${clip.name}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return spoken;
}

// ---------------------------------------------------------------------------------------------
// Joining.

async function duration(file: string): Promise<number> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return Number(stdout.trim());
}

/** Turns one clip into H.264 at 30 fps and 1280 by 720, holding its last frame for `hold` seconds when it is above 0. */
async function encodeClip(clip: Clip, file: string, hold: number): Promise<void> {
  const scale = `scale=${SIZE.width}:${SIZE.height}:force_original_aspect_ratio=decrease,pad=${SIZE.width}:${SIZE.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  const filter = `fps=30,${scale}${hold > 0 ? `,tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)}` : ''}`;
  await run(FFMPEG, [
    '-y', '-v', 'error', '-ss', String(TRIM_S), '-i', clip.path,
    '-vf', filter, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', file,
  ]);
}

/**
 * Joins the clips into the video. Each narration starts 0.5 s after its scene's title card. A
 * scene whose narration would run past its footage holds its last frame, so no sentence is cut.
 * Writes the MP4 (and its audio, when there is any) and the SRT file, and prints the length.
 */
async function assemble(clips: readonly Clip[], spoken: ReadonlyMap<string, Spoken>): Promise<void> {
  const files = clips.map((_clip, position) => join(CLIP_DIR, `${String(position).padStart(2, '0')}.mp4`));
  const footage: number[] = [];
  for (const [position, clip] of clips.entries()) {
    const file = files[position] ?? '';
    await encodeClip(clip, file, 0);
    footage.push(await duration(file));
  }
  const plan = planScenes(clips.map((clip, position) => ({ name: clip.name, footage: footage[position] ?? 0, cardEnd: clip.cardEnd, narration: spoken.get(clip.name)?.seconds ?? null })));
  for (const [position, scene] of plan.entries()) {
    if (scene.hold > 0.01) await encodeClip(clips[position] as Clip, files[position] ?? '', scene.hold);
  }
  // The real lengths of the encoded scenes decide where each narration goes, so frame rounding adds up to no drift.
  const lengths: number[] = [];
  for (const file of files) lengths.push(await duration(file));
  let at = 0;
  const final: SceneTiming[] = plan.map((scene, position) => {
    const shift = at - scene.start;
    const length = lengths[position] ?? scene.duration;
    at += length;
    const moved = (value: number | null): number | null => (value === null ? null : value + shift);
    return { ...scene, start: scene.start + shift, duration: length, speechStart: scene.speechStart + shift, narrationStart: moved(scene.narrationStart), narrationEnd: moved(scene.narrationEnd) };
  });
  const total = at;

  const list = join(CLIP_DIR, 'list.txt');
  await writeFile(list, files.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join('\n') + '\n');
  const narrated = final.flatMap((scene, position) => {
    const found = spoken.get(clips[position]?.name ?? '');
    return found === undefined || scene.narrationStart === null ? [] : [{ file: found.file, start: scene.narrationStart, name: scene.name }];
  });
  if (narrated.length === 0) {
    await run(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-an', '-c', 'copy', '-movflags', '+faststart', OUTPUT]);
  } else {
    const silent = join(CLIP_DIR, 'all.mp4');
    await run(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-an', '-c', 'copy', silent]);
    const seconds = total.toFixed(3);
    const voices = narrated.map((each, k) => `[${k + 1}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(each.start * 1_000)}:all=1[a${k}]`);
    const filter = `${voices.join(';')};${narrated.map((_each, k) => `[a${k}]`).join('')}amix=inputs=${narrated.length}:duration=longest:normalize=0,apad=whole_dur=${seconds}[mix]`;
    await run(FFMPEG, [
      '-y', '-v', 'error', '-i', silent, ...narrated.flatMap((each) => ['-i', each.file]),
      '-filter_complex', filter, '-map', '0:v', '-map', '[mix]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '1', '-t', seconds, '-movflags', '+faststart', OUTPUT,
    ]);
  }
  await writeFile(SUBTITLES, srtOf(cuesOf(final, NARRATION)));

  for (const scene of final) {
    if (scene.narrationEnd === null || scene.narrationStart === null) continue;
    const room = scene.start + scene.duration - scene.narrationEnd;
    const held = scene.hold > 0.01 ? `, last frame held ${scene.hold.toFixed(1)} s` : '';
    out.log(`  "${scene.name}": speaks from ${scene.narrationStart.toFixed(1)} s to ${scene.narrationEnd.toFixed(1)} s, scene ends at ${(scene.start + scene.duration).toFixed(1)} s${held}${room < 0 ? ' (CUT)' : ''}`);
  }
  const report = lengthReport(final);
  out.log(`The video is ${report.total.toFixed(1)} s long.`);
  if (report.total > MAX_VIDEO_S) {
    out.error(`WARNING: that is ${report.over.toFixed(1)} s over the limit of ${MAX_VIDEO_S} s. The longest scenes are: ${report.longest.map((each) => `"${each.name}" (${each.duration.toFixed(1)} s)`).join(', ')}.`);
  }
}

async function main(): Promise<void> {
  checkFlags();
  await build({ configFile: fromRoot('vite.config.ts'), mode: OPEN_SHADOW_BUILD_MODE, logLevel: 'warn', build: { outDir: EXTENSION_DIR } });
  for (const dir of [RAW_DIR, CLIP_DIR, CARD_DIR, FRAME_DIR]) {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
  }
  // The narration script (tools/demo-narration.ts), with each scene's captions.
  await writeFile(NARRATION_FILE, `${JSON.stringify(NARRATION, null, 2)}\n`);
  const servers: FixtureServer[] = [];
  let context: BrowserContext | null = null;
  try {
    const fixtures = await startFixtureServer();
    servers.push(fixtures);
    const scams = await startFixtureServer(0, SCAM_DIR);
    servers.push(scams);
    const launched = await launch();
    context = launched.context;
    if (recordedAnswers) await context.route(`${GEMINI_ORIGIN}/**`, answerGemini);
    // Chromium's HSTS preload list sends www.paypal.com to https, which the local server does not
    // speak, so the request is answered with a neutral sign-in page from tests/scam-pages/.
    await context.route(`https://${REAL_HOST}/**`, (route) => route.fulfill({ path: join(SCAM_DIR, 'real-brand-login.html') }));
    // "My details" copies to the clipboard, and the person pastes it, so the fixture pages may use it.
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: fixtures.origin });
    await saveSettings(launched.worker);
    const env: Env = {
      context,
      worker: launched.worker,
      panelUrl: `chrome-extension://${new URL(launched.worker.url()).host}/panel/index.html`,
      fixture: (name) => new URL(name, fixtures.origin).href,
      scamPort: new URL(scams.origin).port,
    };
    // Playwright opens one blank page with the context. Closing it keeps its empty clip out.
    for (const blank of context.pages()) {
      const video = blank.video();
      await blank.close();
      await video?.delete();
    }
    const clips: Clip[] = [];
    const dropped: string[] = [];
    for (const [index, scene] of SCENES.entries()) {
      const recorded = await recordScene(index, scene, env);
      if (recorded.path === null) dropped.push(scene.name);
      else clips.push({ index, name: scene.name, path: recorded.path, cardEnd: recorded.cardEnd });
    }
    // Closing the context deletes the temporary profile, and the key in its settings with it.
    await context.close();
    context = null;
    const spoken = await makeNarration(clips);
    await assemble(clips, spoken);
    const { size } = await stat(OUTPUT);
    out.log(`Wrote ${OUTPUT} (${(size / 1_048_576).toFixed(1)} MB) with ${clips.length} scenes${dropped.length === 0 ? '' : `. Dropped: ${dropped.join(', ')}`}.`);
    out.log(`Wrote ${SUBTITLES}. ${spoken.size === 0 ? 'The video has no audio.' : `The video has narration for ${spoken.size} scenes.`}`);
    const stills = (await readdir(FRAME_DIR)).filter((file) => file.endsWith('.png')).sort();
    out.log(`Stills of the key moments (${stills.length}) are in ${FRAME_DIR}: ${stills.join(', ')}.`);
    if (live) {
      out.log(retried.length === 0 ? 'No scene needed a retry.' : `Scenes that needed retries: ${retried.map((each) => `"${each.scene}" (${each.tries} tries)`).join(', ')}.`);
      if (stillFailing.length > 0) out.error(`WARNING: these scenes did not pass their check, so look at them: ${stillFailing.join(', ')}.`);
    }
  } finally {
    await context?.close().catch(() => undefined);
    await Promise.all(servers.map((server) => server.close()));
  }
}

await main().catch((error: unknown) => {
  out.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
