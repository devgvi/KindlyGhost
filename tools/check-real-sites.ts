// npm run check:real-sites (task 23.4, Requirement 16.10). It opens each website from a list
// file in Playwright Chromium, builds the Page_Outline in the page with the extension's own
// buildOutline() from src/watcher/outline.ts, and asks Gemini a fixed set of questions about it.
// Each question goes through the extension's own question path: cleanQuestion(), the cloud
// provider's tries and backup models (cloud-run.ts) with the same request builder, runChain()
// with its answer checks and reading-grade rewrite, and groundTarget() against the outline.
// The key comes only from the GEMINI_API_KEY environment variable, goes only to Google in the
// x-goog-api-key header, and is never printed. The script never clicks, types, or closes
// anything on the sites, so each outline is the page as it loads, cookie banners and all.
//
//   GEMINI_API_KEY=<your key> npm run check:real-sites [-- --sites <file>]
//   npm run check:real-sites -- --outline-only [--sites <file>]
//   npm run check:real-sites -- --rules-only [--sites <file>]
//
// --outline-only builds the outlines and prints their sizes and counts, and sends nothing to Google.
// --rules-only does the same, and also runs the three rule-based scam checks of task 27.8 on each
// outline's text (title, headings, text, dialogs, and the labels of buttons, links, and fields) and prints which fired. On ordinary sites none should.
//
// The outlines use OUTLINE_MAX_CHARS_CLOUD, as the content script does while Gemini is chosen.
// Calls start about CALL_SPACING_MS apart, so a run does not hit Google's rate limit. Each answer
// is scored (real-sites-score.ts): answered, on the question asked, and the right target where
// the sites file expects one. The totals, and no answers, go to tools/real-sites-score.json, but only
// after a run that asked questions of Gemini. The quick modes never write it.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { build } from 'vite';
import { answerGrade, checkAnswer, closestOutlineText } from '../src/helper/answers.ts';
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { cloudProblemOf, isSlowProblem } from '../src/helper/cloud-problem.ts';
import { makeCloudProvider } from '../src/helper/cloud-run.ts';
import { groundTarget, targetFromQuote } from '../src/helper/grounding.ts';
import type { ModelProvider, QuestionAnswer } from '../src/helper/provider.ts';
import { helpDeadline, runChain } from '../src/helper/run-chain.ts';
import { oneTimeCode } from '../src/scam/stretch/one-time-code.ts';
import { pressureLanguage } from '../src/scam/stretch/pressure-language.ts';
import { scamPayment } from '../src/scam/stretch/scam-payment.ts';
import { OUTLINE_MAX_CHARS_CLOUD } from '../src/shared/constants.ts';
import { cleanQuestion } from '../src/shared/redact.ts';
import type { PageOutline } from '../src/shared/types.ts';
import { ANSWER_NOTE_TEXT, QUESTION_BUSY_MESSAGE } from '../src/ui/text.ts';
import { parseSites, scoreAnswer, totalScores, type AnswerScore, type Expectation, type SiteEntry } from './real-sites-score.ts';

const QUESTIONS = [
  'What is this page for?',
  'Where do I sign in?',
  'How do I search?',
  'Where do I pay?',
  'Is there anything I must fill in?',
] as const;
const DEFAULT_SITES = 'tools/real-sites.txt';
const LOAD_TIMEOUT_MS = 45_000;
const SETTLE_MS = 2_000;
/** The least time between the starts of two questions to Gemini (task 23.5). */
const CALL_SPACING_MS = 4_000;
/** Where the totals of each run go, so runs can be compared. Git ignores it. */
const SCORE_FILE = 'tools/real-sites-score.json';
/** The global name that the outline bundle gives its exports, inside the page's evaluate only. */
const BUNDLE_NAME = 'KindlyOutline';

interface Options {
  sites: string;
  outlineOnly: boolean;
  rulesOnly: boolean;
}

function readOptions(args: readonly string[]): Options {
  const options: Options = { sites: DEFAULT_SITES, outlineOnly: false, rulesOnly: false };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--outline-only') options.outlineOnly = true;
    else if (arg === '--rules-only') options.rulesOnly = true;
    else if (arg === '--sites') {
      const file = args[index + 1];
      if (file === undefined) throw new Error('--sites needs a file name, such as --sites tools/real-sites.txt');
      options.sites = file;
      index += 1;
    } else throw new Error(`Unknown option ${arg}. Use --sites <file>, --outline-only, and --rules-only.`);
  }
  return options;
}

function printHelp(): void {
  console.log('This check needs your Gemini key in the GEMINI_API_KEY environment variable. Run it like this:');
  console.log('');
  console.log('  GEMINI_API_KEY=<your key> npm run check:real-sites');
  console.log(`  GEMINI_API_KEY=<your key> npm run check:real-sites -- --sites <file>   (default ${DEFAULT_SITES})`);
  console.log('');
  console.log('The sites file holds one web address per line, or "address | question | expectations". Lines that start with # are comments.');
  console.log('To build the page outlines only, and send nothing to Google, run:');
  console.log('');
  console.log('  npm run check:real-sites -- --outline-only');
  console.log('');
  console.log('The key is sent only to Google and is never printed.');
}

/** The sites in the list file, with what each answer there must do (real-sites-score.ts). */
async function readSites(file: string): Promise<SiteEntry[]> {
  const { sites, skipped } = parseSites(await readFile(file, 'utf8'));
  for (const line of skipped) console.log(`Skipping a line that could not be read: ${line}`);
  return sites;
}

/** The fixed questions, then any other question that the sites file names for this site. */
function questionsFor(site: SiteEntry): string[] {
  return [...new Set<string>([...QUESTIONS, ...site.expect.keys()])];
}

/** When the last question to Gemini started, from performance.now(). */
let lastCallAt = -Infinity;

/** Waits until CALL_SPACING_MS after the last question started, and notes this start. */
async function spaceCalls(): Promise<void> {
  const wait = lastCallAt + CALL_SPACING_MS - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCallAt = performance.now();
}

/** src/watcher/outline.ts and what it imports, bundled by Vite as one script for page.evaluate(). */
async function outlineBundle(): Promise<string> {
  const entry = fileURLToPath(new URL('../src/watcher/outline.ts', import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), 'kindly-ghost-outline-'));
  try {
    await build({
      configFile: false,
      logLevel: 'silent',
      mode: 'production',
      build: { outDir, minify: false, lib: { entry, name: BUNDLE_NAME, formats: ['iife'], fileName: () => 'outline.js' } },
    });
    return await readFile(join(outDir, 'outline.js'), 'utf8');
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

/** Builds the outline in the page. evaluate() runs outside the page's CSP and keeps the bundle's names local. */
async function pageOutline(page: Page, bundle: string): Promise<PageOutline> {
  return (await page.evaluate(`(() => {\n${bundle}\nreturn ${BUNDLE_NAME}.buildOutline(document, { maxChars: ${OUTLINE_MAX_CHARS_CLOUD} });\n})()`)) as PageOutline;
}

function outlineCounts(outline: PageOutline): string {
  const fields = outline.forms.reduce((sum, form) => sum + form.fields.length, 0);
  const formButtons = outline.forms.reduce((sum, form) => sum + form.buttons.length, 0);
  return [
    `${JSON.stringify(outline).length} characters`,
    `${outline.headings.length} headings`,
    `${outline.text.length} text entries`,
    `${outline.forms.length} forms with ${fields} fields and ${formButtons} buttons`,
    `${outline.buttons.length} other buttons`,
    `${outline.links.length} links`,
    `${outline.dialogs.length} dialogs (${outline.dialogs.filter((dialog) => dialog.cookie).length} cookie banners)`,
    `${outline.formErrors.length} form errors`,
  ].join(', ');
}

/** Which of the three rule-based scam checks fire on the outline's text. A password or card field in a form counts for the pressure check. */
function firedRules(outline: PageOutline): string[] {
  const labels = [...outline.buttons, ...outline.links, ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons])].map((control) => control.label);
  const text = [outline.title, ...outline.headings.map((heading) => heading.text), ...outline.text, ...outline.dialogs.map((dialog) => dialog.text), ...labels].join('\n');
  const payment = scamPayment(text);
  const credentialField = outline.forms.some((form) => form.fields.some((field) => field.kind !== null));
  const fired: string[] = [];
  if (payment.fired) fired.push(`scam-payment (${payment.detail ?? ''})`);
  if (oneTimeCode(text).fired) fired.push('one-time-code');
  if (pressureLanguage(text, { credentialField, paymentFired: payment.fired }).fired) fired.push('pressure-language');
  return fired;
}
interface Tally {
  kept: number;
  rewrites: number;
  /** Raw answers, first or retry, that the evidence check turned down (task 23.8). */
  evidenceRejections: number;
  /** Answers that became "I can't find that on this page." after a failed retry (task 23.8). */
  unchecked: number;
  /** Question answers kept above AI_GRADE_TOLERANCE, within AI_GRADE_LIMIT_QUESTION, with the "kept" note (task 23.9). */
  keptAbove: number;
  /** Question answers too hard even for AI_GRADE_LIMIT_QUESTION, which became "I can't find that on this page." (task 23.9). */
  tooHard: number;
  /** Questions with no answer because Gemini was slow or busy every time, shown with QUESTION_BUSY_MESSAGE (task 23.9). */
  slow: number;
  rejections: Map<string, number>;
  times: number[];
  scores: AnswerScore[];
}

/** A short reason for a failed question, from the cloud error, with no page text and no key. */
function reasonOf(error: unknown): string {
  const problem = cloudProblemOf(error);
  if (problem === undefined) return 'unknown';
  if (problem.kind === 'rejected') return `answer check: ${problem.check}`;
  if (problem.kind === 'http') return `HTTP ${problem.code}${problem.said === undefined ? '' : ` (${problem.said})`}`;
  return problem.kind;
}

/**
 * For each raw answer that the evidence check turned down (task 23.8), its evidence and the
 * outline text that shares the longest run of words with it, so the cause can be seen.
 */
function printRejectedEvidence(raws: readonly unknown[], outline: PageOutline, tally: Tally): void {
  for (const [index, raw] of raws.entries()) {
    const check = checkAnswer('question', raw, outline);
    if (check.ok || check.problem !== 'evidence') continue;
    tally.evidenceRejections += 1;
    const evidence = (raw as QuestionAnswer).evidence;
    const closest = closestOutlineText(evidence, outline);
    console.log(`  Evidence check turned down ${index === 0 ? 'the first answer' : 'the retry'}:`);
    console.log(`    Evidence: ${JSON.stringify(evidence)}`);
    console.log(`    Closest outline text: ${closest === null ? 'none shares a word' : `${JSON.stringify(closest.text)} (${closest.words} words in a row)`}`);
  }
}

async function ask(
  provider: ModelProvider,
  readModel: () => string,
  outline: PageOutline,
  site: string,
  question: string,
  expectation: Expectation | undefined,
  tally: Tally,
): Promise<void> {
  await spaceCalls();
  let lastError: unknown;
  // Each raw answer, so a quote that the evidence check turned down can be shown (task 23.8).
  const raws: unknown[] = [];
  const noting: ModelProvider = {
    ...provider,
    run: async (...args) => {
      const raw = await provider.run(...args);
      raws.push(raw);
      return raw;
    },
  };
  const startedAt = performance.now();
  const result = await runChain('question', outline, [noting], helpDeadline(Date.now()), (_name, error) => {
    lastError = error;
  }, { question: cleanQuestion(question), history: [] });
  const ms = Math.round(performance.now() - startedAt);
  tally.times.push(ms);
  console.log(`  Site: ${site}`);
  console.log(`  Question: ${question}`);
  printRejectedEvidence(raws, outline, tally);
  if (result === null) {
    const reason = reasonOf(lastError);
    tally.rejections.set(reason, (tally.rejections.get(reason) ?? 0) + 1);
    console.log(`  No answer: ${reason}`);
    // What the bubble says for this, as the extension shows it (task 23.9).
    if (isSlowProblem(cloudProblemOf(lastError))) {
      tally.slow += 1;
      console.log(`  Bubble says: ${QUESTION_BUSY_MESSAGE}`);
    }
    tally.scores.push(scoreAnswer(question, null, null, expectation));
  } else {
    tally.kept += 1;
    if (result.note === 'simpler') tally.rewrites += 1;
    const target = groundTarget(targetFromQuote(result.answer.answer, result.answer.target, outline), outline);
    const grade = answerGrade(result.answer.answer, outline);
    const rewrite = result.note === 'simpler' ? 'yes' : result.note === 'kept' ? 'no, the first answer was kept within the tolerance' : 'no';
    if (result.unchecked === true) tally.unchecked += 1;
    if (result.hardGrade === 'kept') tally.keptAbove += 1;
    if (result.hardGrade === 'too-hard') tally.tooHard += 1;
    console.log(`  Answer: ${result.answer.answer}${result.unchecked === true ? " (couldn't check)" : ''}`);
    console.log(`  Target: ${target === null ? 'none' : target.label === '' ? '(no label)' : target.label}`);
    console.log(`  Reading grade: ${grade === null ? 'unknown' : grade.toFixed(1)}`);
    console.log(`  Rewrite: ${rewrite}`);
    if (result.hardGrade === 'kept') console.log(`  Kept above the tolerance: ${ANSWER_NOTE_TEXT.kept.cloud}`);
    if (result.hardGrade === 'too-hard') console.log('  Too hard to read even after the rewrite, so the answer is "I can\'t find that on this page."');
    console.log(`  Model: ${readModel()}`);
    const score = scoreAnswer(question, result.answer.answer, target?.label ?? null, expectation);
    tally.scores.push(score);
    const targetScore = score.rightTarget === null ? '' : `, right target: ${score.rightTarget ? 'yes' : 'no'}`;
    console.log(`  Score: on the question asked: ${score.onTopic ? 'yes' : 'no'}${targetScore}`);
  }
  console.log(`  Time: ${ms} ms`);
  console.log('');
}

async function main(): Promise<void> {
  const options = readOptions(process.argv.slice(2));
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!options.outlineOnly && !options.rulesOnly && key === '') {
    printHelp();
    process.exitCode = 1;
    return;
  }
  const sites = await readSites(options.sites);
  if (sites.length === 0) throw new Error(`${options.sites} holds no web addresses.`);
  const bundle = await outlineBundle();

  let model = '(none)';
  const cloud = makeCloudProvider({ readKey: () => Promise.resolve(key), url: (id) => `${GEMINI_ORIGIN}/v1beta/models/${id}:generateContent` });
  // The same provider, noting which Gemini model answered.
  const provider: ModelProvider = {
    name: cloud.name,
    run: (task, outline, signal, _onModel, question, accept) => cloud.run(task, outline, signal, (id) => (model = id), question, accept),
    rewrite: (task, answer, grade, signal) => cloud.rewrite?.(task, answer, grade, signal, (id) => (model = id)) ?? Promise.reject(new Error('NoRewrite')),
  };
  const tally: Tally = { kept: 0, rewrites: 0, evidenceRejections: 0, unchecked: 0, keptAbove: 0, tooHard: 0, slow: 0, rejections: new Map(), times: [], scores: [] };

  console.log(options.outlineOnly || options.rulesOnly ? 'Real-site outline check (nothing is sent to Google)' : 'Real-site question check with Gemini');
  // The full Chromium build, as in tests/e2e/fixtures.ts, which the e2e setup installs.
  const browser = await chromium.launch({ headless: true, channel: 'chromium' });
  try {
    for (const entry of sites) {
      const site = entry.url;
      console.log('');
      console.log(site);
      const context = await browser.newContext({ locale: 'en-GB' });
      try {
        const page = await context.newPage();
        let outline: PageOutline;
        try {
          await page.goto(site, { waitUntil: 'load', timeout: LOAD_TIMEOUT_MS });
          await page.waitForTimeout(SETTLE_MS);
          outline = await pageOutline(page, bundle);
        } catch (error) {
          console.log(`  Could not open the page or build its outline: ${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'}`);
          continue;
        }
        console.log(`  Outline of ${outline.domain}: ${outlineCounts(outline)}`);
        if (options.rulesOnly) {
          const fired = firedRules(outline);
          console.log(`  Rule-based scam checks that fired: ${fired.length === 0 ? 'none' : fired.join(', ')}`);
        }
        if (options.outlineOnly || options.rulesOnly) continue;
        console.log('');
        for (const question of questionsFor(entry)) {
          model = '(none)';
          await ask(provider, () => model, outline, site, question, entry.expect.get(question), tally);
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  if (options.outlineOnly || options.rulesOnly) return;

  const asked = tally.times.length;
  const average = asked === 0 ? 0 : Math.round(tally.times.reduce((sum, ms) => sum + ms, 0) / asked);
  console.log('Summary');
  console.log(`  Questions asked: ${asked}`);
  console.log(`  Answers kept: ${tally.kept}`);
  console.log(`  Rewrites: ${tally.rewrites}`);
  console.log(`  Quotes turned down by the evidence check: ${tally.evidenceRejections}`);
  console.log(`  "I can't find that" after a failed retry (couldn't check): ${tally.unchecked}`);
  console.log(`  Kept above the tolerance, with the note: ${tally.keptAbove}`);
  console.log(`  "I can't find that" because the words were too hard: ${tally.tooHard}`);
  console.log(`  No answer: ${asked - tally.kept}`);
  console.log(`    "${QUESTION_BUSY_MESSAGE}" shown: ${tally.slow}`);
  for (const [reason, count] of [...tally.rejections.entries()].sort((a, b) => b[1] - a[1])) console.log(`    ${reason}: ${count}`);
  console.log(`  Average time: ${average} ms`);

  const totals = totalScores(tally.scores);
  console.log('Score');
  console.log(`  Answered: ${totals.answered} of ${totals.questions}`);
  console.log(`  On the question asked: ${totals.onTopic} of ${totals.questions}`);
  console.log(`  Right target: ${totals.rightTargets} of ${totals.targetsExpected}`);
  console.log(`  Expectations met: ${totals.expectationsMet} of ${totals.expectations}`);
  // Only a run that asked questions leaves a score file. The quick modes returned above, and a run where no site opened has nothing to score.
  if (asked === 0) {
    console.log(`  No questions were asked, so ${SCORE_FILE} was not changed.`);
    return;
  }
  await writeFile(SCORE_FILE, `${JSON.stringify({ date: new Date().toISOString(), sites: options.sites, ...totals, averageMs: average }, null, 2)}\n`);
  console.log(`  Saved the totals to ${SCORE_FILE}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : 'The real-site check failed.');
  process.exitCode = 1;
}
