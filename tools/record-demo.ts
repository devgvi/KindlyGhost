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
// Task 28.1: the video opens with intro slides and ends with a closing slide
// (tools/demo-slides.ts). Task 30.1: the first slide is a title slide, which is also the poster
// (demo/kindly-ghost-demo-poster.png) and the first frame of the video. Each scene has a time budget (tools/demo-budget.ts, printed at the
// start): footage over its budget is sped up between the key moments, which stay at normal speed
// for at least 3 s, and the final lengths are printed at the end. A label badge in the caption
// bar says "Test page" or "Real website: <host>".
//
// Options (task 26.3):
//   (none)             Recorded answers, silent video with captions, and an SRT file.
//   --live             The real Gemini answers. Needs GEMINI_API_KEY in the environment. The key is
//                      saved in the settings of the temporary browser profile only, which is deleted
//                      when the run ends. It is never printed, written to a file, or shown in the video.
//                      Each scene has a key-moment check, and a scene that fails it is tried again
//                      (up to 2 more times) in a fresh page. Task 35.2: the wait for each real answer plays at up to 8x,
//                      the answer and the 1.2 s pause at 1x, and a video over 175 s is not written.
//   --narrate          Reads each scene's narration (demo/narration.json) with Gemini's speech model
//                      and mixes it into the video. Needs GEMINI_API_KEY. The audio is cached in
//                      demo/narration/, so a re-run makes no request.
//   --elevenlabs       Task 34.1. Reads each scene's two narration lines with ElevenLabs (tools/demo-elevenlabs.ts), one request
//                      for each line, and mixes them in like the other voices. Needs ELEVENLABS_API_KEY in the environment
//                      (read -s ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY). ELEVENLABS_VOICE_ID may change the voice.
//                      Works with --live and --real-sites. It does not work with --narrate, --mac-voice, or --fake-narration.
//                      The audio is cached in demo/narration-elevenlabs/, so a re-run makes no request for audio already made.
//                      Before any request the run prints how many requests and characters it will use.
//                      Task 35.1: a 400 or 422 whose reason names an option of the request (the audio type, the speed, the
//                      text before or after, or the voice settings) is tried once more without it, with one plain line.
//                      The reason ElevenLabs gives is printed after every failure.
//   --check-voice      Task 35.1. With --elevenlabs only. Makes exactly one small request ("Hello, this is a test.") with the
//                      same voice and settings, writes demo/voice-check.wav, and prints "ElevenLabs voice works" and the
//                      length, or the HTTP status, detail.status, and detail.message. It records nothing and writes no video.
//   --stand-in         With --live, runs the live checks and retries against the recorded answers and a
//                      made-up key. For testing the tool. No key, no request.
//   --real-sites       Tasks 28.2, 30.1, and 42.4. Adds six short scenes (about 7 s each) on real public websites
//                      (tools/demo-real-sites.ts): gov.uk, the BBC, Amazon, the NHS, Age UK, and a bank, each with a
//                      "Real website: <host>" badge. A site may change, so a scene may be skipped one day. It needs network
//                      access. Also on with --live. Without a key, the two story scenes use recorded, page-grounded example
//                      answers and real Spotlights, marked "recorded example", so the review video still shows Margaret finishing
//                      her task. `--stand-in` keeps the deliberately empty "I can't find that on this page." path for tests.
//                      A site that cannot load is skipped with a plain printed warning, and the rest of the video is still made.
//                      The script never clicks a site's own links or buttons, never types into its forms, and
//                      never signs in. Before each scene a separate tab says no to the cookie message, as a
//                      person would, and is closed.
//                      Task 29.1: with --narrate, a scene that has a narration line but no audio stops the
//                      run with a non-zero exit code, and so does a total over 175 s. Neither the video
//                      nor the SRT file is written then. The audio made so far is kept in demo/narration/.
//   --allow-silent     With --narrate, writes the video even when some scenes have no audio. The warning is printed at the end.
//   --allow-long       With --narrate, writes the video even when it is over 175 s. Separate from --allow-silent.
//   --fake-narration   Mixes a test tone of a plausible length (about -20 dB, "test tone, not a voice") instead,
//                      with no API call, to test the mixing. The tones are kept in demo/narration-fake/.
//   --mac-voice        Task 30.2. Macs only. Makes the audio with the macOS `say` command and ffmpeg, with no
//                      request and no key. With --narrate, the cached Gemini audio is used where it exists and
//                      macOS audio fills the gaps (Gemini is not asked). Alone, every scene uses macOS audio.
//                      Voice: Samantha, Ava, Allison, Serena, or Daniel (Premium and Enhanced first), else the
//                      default voice. Kept in demo/narration-mac/. The missing-audio and length checks of task
//                      29.1 apply to it as to --narrate.
//
//   --more-sites       Task 32.1. Also records the four extra real websites (nhs.uk, bbc.co.uk, ageuk.org.uk, and nationwide.co.uk).
//                      The story cut has gov.uk and amazon.co.uk. Includes --real-sites.
//   --full             Task 32.1. A full tour: every scene (also the ones cut from the submission video to fit 175 s) and all
//                      six real websites, at the same calm pace, with no length limit. Includes --real-sites and --more-sites.
//                      Prints "full tour, not for the submission", and writes demo/kindly-ghost-demo-full.mp4 and its own
//                      .srt file and poster, so the submission video is never overwritten.
//
//   --submission      Task 43.1. Records the no-brand public-submission cut on original local passport, gift-shop, and
//                      suspicious-message pages. It writes demo/kindly-ghost-submission.mp4 and its own subtitles and poster.
//                      Use --live --elevenlabs for the final public video. Do not combine it with --full, --more-sites,
//                      --real-sites, or --opening.
//
//   --opening          Task 33.1. Records only the three opening slides (the title slide, "Then and now", and "Meet Margaret") into
//                      promises) into demo/opening/, to check the opening's timing by eye. It is not a video to hand in.
//   --reassemble       Task 33.1. Joins the clips of the last recording again (demo/raw/clips.json), with new narration or
//                      a changed plan, and with no new recording. For testing the mix.
//
// Task 33.1: the video opens slowly, like a story (tools/demo-slides.ts, OPENING): the title slide with the Ghost floating in
// and about 1 s of silence, then the second line, then a soft cross-fade to "Meet Margaret". Each scene has two narration
// parts (tools/demo-narration.ts): `before` starts 0.5 s into the scene, over its title card, and `after` starts at the key moment.
//
// Task 32.1: no stretch of footage plays faster than 2x (MAX_SPEEDUP), key moments play at normal speed, and every scene
// holds for 1.2 s after its key moment (PAUSE_S). The end of the run prints the fastest stretch of each scene.
//
// Every narration voice is normalised in the final mix to about -16 LUFS (true peak -1.5 dB). The run prints
// the mean volume of the final audio, and a warning when it is below -30 dB.
//
// Without --live, context.route() answers every Gemini request with fixed, plain answers, and the
// host resolver sends Google's name nowhere, so no request can reach the real API. A key in the
// environment is then ignored by the recording.
//
// Task 41.1: the video tells the story of demo/storyboard-v2.html, in the order of tools/demo-budget.ts: three slides (who it is
// for, the old idea it brings back, and Margaret's list), her four jobs (gov.uk, a council form on our own copy, nhs.uk, and
// amazon.co.uk), a fake page that an email leads to, and three slides (how it works, how Kiro built it, and the end). Each
// scene on a page opens with a card that names her job. On a real website she clicks the small Ghost in the corner and asks in
// her own words. Other companies' logos are blurred (installLogoBlur), and local pages say "Our demo page".
//
// Task 42.1: one second between ideas. On our copy of the passport form she waits and the Ghost offers help by itself; the
// wait plays as a time-lapse with a caption. The Ghost's own voice is kept from the speech requests of the extension
// (tools/demo-ghost-voice.ts) and mixed in where its words show. A slide "All that Kindly Ghost does" and a slide "Under
// the hood" come before "Built with Kiro". Each clip is cut from the moment its page has drawn itself.
//
// The script only moves the mouse and types, as a person would. The Ghost itself never acts on a page.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { chromium, type BrowserContext, type Locator, type Page, type Route, type Worker } from '@playwright/test';
import { build } from 'vite';
import { GEMINI_ORIGIN } from '../src/helper/cloud-endpoint.ts';
import { CANT_FIND } from '../src/helper/text.ts';
import { AFTER_AT, answerStart, budgetLines, budgetOf, DULL_END_MARGIN_S, DULL_SPEEDUP, demoPlan, fitToBudget, fittedTime, maxPlainSpeed, maxSpeed, PAUSE_S, siteLabel, type Fit, type Moment } from './demo-budget.ts';
import { CAPTIONS } from './demo-captions.ts';
import { FADE_IN_SLIDES, OPENING, POSTER_AT_S, SLIDE_TIMING, SLIDES, slideHtml, type Slide } from './demo-slides.ts';
import {
  dismissConsent,
  hostOf,
  REAL_ANSWER_MS,
  REAL_LOAD_MS,
  realLabel,
  realExampleLabel,
  recordedExampleAnswer,
  realSitesFor,
  realStandInAnswer,
  REAL_SITES,
  skipWarning,
  skippedScenes,
  videoAnswerAttempts,
  type RealSite,
} from './demo-real-sites.ts';
import { stubAnswer } from './demo-answers.ts';
import { smsDemoUrl } from './demo-sms.ts';
import { fitGhostLines, ghostVoiceFile, isSpeechRequest, normalText, pickGhostMacVoice, placeGhostLines, speechReply, speechTextOf, wavOfSpeechReply, type PlacedLine, type VoiceMoment } from './demo-ghost-voice.ts';
import {
  cacheKeyCandidates,
  checkElevenLabsVoice,
  chooseVoiceId,
  CHECK_TEXT,
  ElevenLabsStopError,
  elevenLabsConflict,
  elevenLabsPlan,
  elevenLabsVoiceKey,
  ELEVENLABS_KEY_VARIABLE,
  LIMIT_MESSAGE as ELEVENLABS_LIMIT_MESSAGE,
  missingKeyLines as elevenLabsMissingKey,
  mp3ToWavArgs,
  newSession,
  requestElevenLabs,
  voiceCheckLines,
  VOICE_CHECK_FILE,
  type ElevenLabsDeps,
  type SpeechContext,
} from './demo-elevenlabs.ts';
import {
  cachedNarration,
  checkRun,
  cuesOf,
  DAILY_LIMIT_MESSAGE,
  DailyLimitError,
  fakePairWav,
  fakeWav,
  findVideoMarks,
  FULL_NOTE,
  GHOST_VOICE_DELAY_S,
  lengthReport,
  longestSilence,
  macVoiceScenes,
  macVoiceUnavailable,
  macWav,
  makeLogger,
  MAX_VIDEO_S,
  narrateAll,
  NARRATION,
  NARRATION_VOICE_KEY,
  normaliseArgs,
  parseMeanVolume,
  parsePaintedAt,
  parseSilences,
  partKey,
  PARTS,
  partText,
  PAUSE_CUE,
  pickMacVoice,
  planScenes,
  quietWarning,
  REQUEST_GAP_MS,
  requestNote,
  requestSpeech,
  scenesToRequest,
  SILENCE_FILTER,
  slidePad,
  speakScene,
  srtOf,
  TONE_LABEL,
  voiceFilter,
  wavSeconds,
  type Part,
  type RunCheck,
  type SceneTiming,
  type Silence,
  type Span,
} from './demo-narration.ts';
import { CLOUD_KEY_PATTERN, ERROR_SETTLE_MS, HESITATION_RANGE_MS, SAFETY_NOTES, SPEECH_MODEL_ID, SPEECH_VOICE_NAME, WARNING_TEXT } from '../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import type { Settings } from '../src/shared/types.ts';
import { FIELD_LABELS, SAVED_MESSAGE } from '../src/panel/text.ts';
import { OPEN_SHADOW_BUILD_MODE } from '../src/ui/build-mode.ts';
import {
  ANSWERED_BY_LABELS,
  ASK_LABEL,
  WAITING_MESSAGE,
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
/** Task 32.1: what this run records and where it writes. --full writes its own files, so it never overwrites the submission cut. */
const demo = demoPlan(new Set(process.argv.slice(2)));
/** Task 33.1: --opening works in its own folder, so it never wipes the clips of a full recording. */
const WORK_DIR = demo.opening ? join(DEMO_DIR, 'opening') : DEMO_DIR;
const RAW_DIR = join(WORK_DIR, 'raw');
const CLIP_DIR = join(WORK_DIR, 'clips');
const CARD_DIR = join(WORK_DIR, 'cards');
const FRAME_DIR = join(WORK_DIR, 'frames');
/** The clips of the last recording, for --reassemble (task 33.1). */
const CLIPS_FILE = join(RAW_DIR, 'clips.json');
const NARRATION_DIR = join(DEMO_DIR, 'narration');
/** Test tones live apart from the real audio, so a fake file is never taken for a cached one. */
const FAKE_NARRATION_DIR = join(DEMO_DIR, 'narration-fake');
/** Task 30.2: the audio made with the macOS `say` command. */
const MAC_NARRATION_DIR = join(DEMO_DIR, 'narration-mac');
/** Task 34.1: the audio made with ElevenLabs. */
const ELEVENLABS_NARRATION_DIR = join(DEMO_DIR, 'narration-elevenlabs');
/** Task 42.1: the Ghost's own voice, one WAV file for each line it says (tools/demo-ghost-voice.ts). */
const GHOST_VOICE_DIR = join(DEMO_DIR, 'ghost-voice');
const OUTPUT = join(WORK_DIR, demo.video);
const SUBTITLES = join(WORK_DIR, demo.subtitles);
const POSTER = join(WORK_DIR, demo.poster);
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
/** Task 43.2: the original local host in the submission story, so the text to Anna names the suspicious address rather than the generic webmail host. */
const PARCEL_FEE_HOST = 'parcel-fee.example';
const REAL_HOST = 'www.paypal.com';
/** A title card shows for 1 second, so the video stays short (tasks 27.10 and 28.1). */
const CARD_MS = 1_000;
const KEY_DELAY_MS = 70;
/** How long a key moment stays on screen, in ms (the least is MIN_KEY_MOMENT_S). */
const KEY_MOMENT_MS = 3_000;

const flags = new Set(process.argv.slice(2));
const live = flags.has('--live');
const narrate = flags.has('--narrate');
const fakeNarration = flags.has('--fake-narration');
/** Task 30.2: macOS `say` fills the scenes that have no cached Gemini audio. */
const macVoice = flags.has('--mac-voice');
/** Task 34.1: ElevenLabs reads the narration, one request for each line. */
const elevenLabs = flags.has('--elevenlabs');
/** Task 35.1: with --elevenlabs, makes one small speech request to check the voice and the key, and records nothing. */
const checkVoice = flags.has('--check-voice');
/** Whether the video gets a real voice, from Gemini, ElevenLabs, or macOS: the missing-audio and length checks then apply (tasks 29.1, 30.2, and 34.1). */
const voiced = narrate || macVoice || elevenLabs;
/** Task 29.1: write the video even when a scene has no narration audio. */
const allowSilent = flags.has('--allow-silent');
/** Task 29.1: write the narrated video even when it is over the length limit. */
const allowLong = flags.has('--allow-long');
/** For testing the live checks: --live with the recorded answers and a made-up key, so no key is needed and no request leaves the computer. */
const standIn = flags.has('--stand-in');
/** Task 28.2: the real-website scenes. On with --live too, and with --more-sites and --full (task 32.1). */
const realSites = demo.realSites;
/** Whether the recorded answers stand in for Gemini. */
const recordedAnswers = !live || standIn;
/** Whether the real-website scenes get Gemini's own answers. */
const realAnswers = live && !standIn;
/** Task 42.4: the normal no-key review uses known page-grounded answers. `--stand-in` keeps the deliberate no-answer test path. */
const noKeyRecordedExamples = !realAnswers && !standIn;
/** True while a real-website scene is on show with the deliberate no-answer stand-in. */
let realStandInOn = false;
/** True while a real scene gets its recorded example answer, either in a no-key review or after live retries fail. */
let recordedExampleOn = false;
/** True only for the one recorded-example attempt after all live retries failed. */
let forceRecordedExample = false;
/** The key from the environment, used only by --live and --narrate, and never printed. */
const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
/** Task 34.1: the ElevenLabs key from the environment. Only this tool reads it, only --elevenlabs uses it, and it is never printed. */
const elevenKey = elevenLabs ? (process.env[ELEVENLABS_KEY_VARIABLE] ?? '').trim() : '';
/** Every line that this tool prints goes through here, which removes both keys first. */
const out = makeLogger([apiKey, elevenKey]);
/** A made-up key in the right shape, for recorded answers only. */
const STUB_KEY = `AIza${'k'.repeat(35)}`;
/** How long a live answer may take before a scene's key moment, in ms. */
const LIVE_WAIT_MS = 25_000;
/** How many more times a live scene is tried when its key-moment check fails. */
const LIVE_RETRIES = 2;

/** Checks the flags, and stops with a plain message when they can't be used. */
function checkFlags(): void {
  const known = new Set(['--live', '--narrate', '--fake-narration', '--mac-voice', '--elevenlabs', '--check-voice', '--stand-in', '--real-sites', '--more-sites', '--full', '--submission', '--opening', '--reassemble', '--allow-silent', '--allow-long']);
  const unknown = [...flags].filter((flag) => !known.has(flag));
  if (unknown.length > 0) {
    out.error(`Unknown option: ${unknown.join(', ')}. The options are --live, --narrate, --fake-narration, --mac-voice, --elevenlabs, --check-voice, --stand-in, --real-sites, --more-sites, --full, --submission, --opening, --reassemble, --allow-silent, and --allow-long.`);
    process.exit(1);
  }
  // Task 35.1: --check-voice is a test of the ElevenLabs voice, so it needs --elevenlabs.
  if (checkVoice && !elevenLabs) {
    out.error('--check-voice checks the ElevenLabs voice, so use it with --elevenlabs: npm run record:demo -- --elevenlabs --check-voice. Nothing was sent.');
    process.exit(1);
  }
  // Task 34.1: --elevenlabs is its own voice. This stops before any key is read and any request is made.
  const clash = elevenLabsConflict(flags);
  if (clash !== null) {
    out.error(clash);
    process.exit(1);
  }
  if (narrate && fakeNarration) {
    out.error('Use --narrate or --fake-narration, not both.');
    process.exit(1);
  }
  if (macVoice && fakeNarration) {
    out.error('Use --mac-voice or --fake-narration, not both.');
    process.exit(1);
  }
  if (demo.submission && (flags.has('--full') || flags.has('--more-sites') || flags.has('--real-sites') || flags.has('--opening'))) {
    out.error('--submission uses its own original local pages. Do not combine it with --full, --more-sites, --real-sites, or --opening.');
    process.exit(1);
  }
  const unavailable = macVoice ? macVoiceUnavailable(process.platform) : null;
  if (unavailable !== null) {
    out.error(unavailable);
    process.exit(1);
  }
  // --narrate with --mac-voice reads only the cached Gemini audio, so it asks Gemini for nothing and needs no key.
  if (!checkVoice && ((live && !standIn) || (narrate && !macVoice)) && apiKey === '') {
    out.log('This needs your Gemini key in the GEMINI_API_KEY environment variable. Run it like this:');
    out.log('');
    out.log(`  GEMINI_API_KEY=<your key> npm run record:demo -- ${[...flags].join(' ')}`);
    out.log('');
    out.log('The key is sent only to Google. It is never printed or saved in a file.');
    process.exit(1);
  }
  // Task 42.1: --reassemble makes no request for audio that is kept, so it needs the key only for a line that is not.
  if (elevenLabs && elevenKey === '' && !demo.reassemble) {
    for (const line of elevenLabsMissingKey()) out.log(line);
    process.exit(1);
  }
  const voiceChoice = chooseVoiceId(process.env.ELEVENLABS_VOICE_ID);
  if (elevenLabs && 'error' in voiceChoice) {
    out.error(voiceChoice.error);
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
    const body: unknown = route.request().postDataJSON();
    // Task 42.1: a line that the Ghost reads out loud gets the stand-in voice, which the video then plays.
    if (isSpeechRequest(body)) {
      const words = speechTextOf(body);
      const wav = words === null ? null : await standInGhostVoice(words).catch(() => null);
      if (wav === null) {
        await route.fulfill({ status: 404, body: 'Not part of the demo' });
        return;
      }
      await route.fulfill({ json: speechReply(wav.toString('base64')) });
      return;
    }
    answer = recordedExampleOn ? recordedExampleAnswer(body) : realStandInOn ? realStandInAnswer(body) : stubAnswer(body);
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
// Task 42.1: the Ghost's own voice. Playwright records no sound, so each line that the extension asks Gemini's speech model
// for is kept by its words, and the video plays it where the scene marked it (ghostCue).

/** The audio of each line said in this run, by its words. */
const ghostAudio = new Map<string, { file: string; seconds: number }>();
/** The voice of the stand-in, picked once. */
let ghostMacVoice: string | null | undefined;
/** The Ghost's voice tag for the cache: the real voice with --live, or the stand-in's. */
const ghostVoiceTag = (): string => (realAnswers ? `gemini:${SPEECH_MODEL_ID}:${SPEECH_VOICE_NAME}` : `mac:${ghostMacVoice ?? 'default'}`);

/** Keeps the audio of one line, and notes when the extension asked for it in the scene being played. */
async function keepGhostLine(words: string, wav: Buffer): Promise<void> {
  const fileName = ghostVoiceFile(GHOST_VOICE_DIR, words, ghostVoiceTag());
  await mkdir(GHOST_VOICE_DIR, { recursive: true });
  await writeFile(fileName, wav);
  ghostAudio.set(normalText(words), { file: fileName, seconds: wavSeconds(wav) });
}

/** The audio of a line that an earlier run kept, or null. */
async function keptGhostLine(words: string): Promise<Buffer | null> {
  const fileName = ghostVoiceFile(GHOST_VOICE_DIR, words, ghostVoiceTag());
  try {
    const wav = await readFile(fileName);
    ghostAudio.set(normalText(words), { file: fileName, seconds: wavSeconds(wav) });
    return wav;
  } catch {
    return null;
  }
}

/** The stand-in's voice for a line: a macOS voice that is not the narrator's, made once and kept. No request leaves the computer. */
async function standInGhostVoice(words: string): Promise<Buffer> {
  currentCaptures.push({ at: footageNow(), text: normalText(words) });
  if (ghostMacVoice === undefined) {
    ghostMacVoice = pickGhostMacVoice((await run('/usr/bin/say', ['-v', '?']).catch(() => ({ stdout: '' }))).stdout, null);
  }
  const kept = await keptGhostLine(words);
  if (kept !== null) return kept;
  await mkdir(GHOST_VOICE_DIR, { recursive: true });
  const wav = await macWav(words, ghostMacVoice, join(GHOST_VOICE_DIR, `line-${Date.now()}`), { say: (args) => run('/usr/bin/say', args), ffmpeg: (args) => run(FFMPEG, args) });
  await keepGhostLine(words, wav);
  return wav;
}

/**
 * With --live: a speech request goes on to Google as the extension sent it, and the recorder keeps the WAV of the answer for
 * the video. A line that an earlier run kept is answered from the file, so a run again makes no request for it. Every other
 * request to Gemini goes on untouched. Nothing is logged from a request, and its key stays in its header.
 */
async function captureGhostVoice(route: Route): Promise<void> {
  let body: unknown;
  try {
    body = route.request().postDataJSON();
  } catch {
    body = null;
  }
  const words = isSpeechRequest(body) ? speechTextOf(body) : null;
  if (words === null) {
    // Task 42.4: after the live retries fail, the recorder uses a known, page-grounded example answer. It is only for the video,
    // and the bubble and caption say so. The extension itself still keeps its ordinary failure behavior.
    if (recordedExampleOn) {
      const answer = recordedExampleAnswer(body);
      if (answer === null) {
        await route.fulfill({ status: 404, body: 'No recorded example for this request.' });
      } else {
        await route.fulfill({ json: { responseId: 'recorded-example', candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] } });
      }
      return;
    }
    await route.continue();
    return;
  }
  currentCaptures.push({ at: footageNow(), text: words });
  const kept = await keptGhostLine(words);
  if (kept !== null) {
    await route.fulfill({ json: speechReply(kept.toString('base64')) });
    return;
  }
  const response = await route.fetch();
  const reply: unknown = await response.json().catch(() => null);
  const wav = wavOfSpeechReply(reply);
  if (wav !== null) await keepGhostLine(words, Buffer.from(wav, 'base64'));
  await route.fulfill({ response });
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

/** Writes a slide page (tools/demo-slides.ts) and gives its file address. */
async function writeSlide(file: string, slide: Slide): Promise<string> {
  const path = join(CARD_DIR, file);
  await writeFile(path, slideHtml(slide));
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
 * A scene with a page shows a label badge at the left end of the bar (task 28.1): "Test page" or "Real website: <host>".
 * Four times a second it checks whether the Ghost's bubble, sprite, or corner button would sit under the bar, and
 * if so moves the bar to the top of the page, unless that is covered too. It changes a stylesheet
 * rule only, so no attribute on the Page changes when it moves.
 */
function installCaption(): void {
  if (window !== window.top) return;
  const MIN_BAR_HEIGHT = 84;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    'kindly-demo-caption { display: block; position: fixed; inset: auto; left: 0; right: 0; bottom: 0; width: 100%; height: auto; margin: 0; ' +
      'padding: 14px 40px; box-sizing: border-box; border: 0; overflow: visible; background: #111; color: #fff; ' +
      'font: 28px/1.3 "Helvetica Neue", Arial, sans-serif; text-align: center; pointer-events: none; z-index: 2147483647; }' +
      // The label badge sits at the left end of the bar, inside it, so it never adds a second box over the page.
      'kindly-demo-label { display: block; position: absolute; left: 14px; top: 50%; transform: translateY(-50%); width: 190px; box-sizing: border-box; ' +
      'padding: 4px 10px; border: 2px solid #fff; border-radius: 8px; background: #14306b; color: #fff; ' +
      'font: bold 18px/1.2 "Helvetica Neue", Arial, sans-serif; text-align: left; overflow-wrap: anywhere; }',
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
  // On a real website (task 28.2) the bar sits at the bottom left, left of the Ghost's bubble, so it never hides the top of the page where the Spotlight may be.
  let compact = false;
  const place = (): void => {
    if (compact) {
      rule.style.top = 'auto';
      rule.style.bottom = '0';
      return;
    }
    const height = Math.max(MIN_BAR_HEIGHT, bar?.getBoundingClientRect().height ?? 0);
    const top = covered(innerHeight - height, innerHeight) && !covered(0, height);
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
  (window as unknown as { kindlyDemoCaption: (value: string, label?: string) => void }).kindlyDemoCaption = (value, label = '') => {
    text = value;
    add();
    if (bar === null) return;
    compact = label.startsWith('Real website');
    const badge = label === '' ? [] : [Object.assign(document.createElement('kindly-demo-label'), { textContent: label })];
    if (compact && badge[0] !== undefined) Object.assign(badge[0].style, { position: 'static', transform: 'none', width: 'auto', margin: '0 0 8px' });
    bar.replaceChildren(...badge, document.createTextNode(text));
    // An empty caption (the title slide) shows no bar at all, so it adds no strip to the first frame.
    rule.style.display = text === '' ? 'none' : 'block';
    rule.style.right = compact ? '560px' : '0';
    // Task 42.1: the base rule sets width 100%, which made the compact bar cover the small Ghost in the corner.
    rule.style.width = compact ? 'auto' : '100%';
    rule.style.font = compact ? '24px/1.3 "Helvetica Neue", Arial, sans-serif' : '28px/1.3 "Helvetica Neue", Arial, sans-serif';
    // Equal room on both sides keeps the caption centered next to the badge.
    rule.style.paddingLeft = rule.style.paddingRight = label === '' || compact ? '40px' : '240px';
    place();
    if (text === '') {
      if (bar.matches(':popover-open')) bar.hidePopover();
    } else {
      if (bar.matches(':popover-open')) bar.hidePopover();
      bar.showPopover();
      place();
    }
  };
  setInterval(() => {
    if (text !== '') place();
  }, 250);
}

/**
 * Task 41.1: runs in every web page and frame before its own scripts. The hackathon asks for no third-party trademarks without
 * permission, so other companies' logos are blurred in the video: every element whose class, id, alt text, or label says
 * "logo", as sites mark their logos, and on the real websites every picture. It adds a stylesheet only, so no attribute on the Page changes, and it never clicks or
 * types. The Ghost's own parts sit in its shadow root, which this style does not reach. Slides and cards are files, so it
 * leaves them alone.
 */
function installLogoBlur(realHosts: readonly string[]): void {
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  const sheet = new CSSStyleSheet();
  const rules = ['[class*="logo" i], [id*="logo" i], img[alt*="logo" i], [aria-label*="logo" i] { filter: blur(10px) !important; }'];
  // On a real website the pictures may show other brands too, such as toys and films in a shop's adverts, so they are blurred as well.
  const real = realHosts.some((host) => location.hostname === host || location.hostname.endsWith(`.${host}`));
  // Adverts often sit in frames from another host, so the frames and canvases are blurred too.
  if (real) rules.push('img, picture, video, canvas, iframe, svg image, [style*="background-image"] { filter: blur(14px) !important; }');
  sheet.replaceSync(rules.join('\n'));
  const add = (): void => {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add, { once: true });
  else add();
}

// ---------------------------------------------------------------------------------------------
// What the person does.

const pointers = new WeakMap<Page, { x: number; y: number }>();

const pause = (page: Page, ms: number): Promise<void> => page.waitForTimeout(ms);

const captions = new WeakMap<Page, string>();
/** The label badge of each page's caption: "" for a slide or card, "Test page" for a local page, "Real website: <host>" for a real one. */
const labels = new WeakMap<Page, string>();
/** The name of the scene being played, for the names of its stills. */
let currentSlug = '';
/** The key moments of the scene being played, in seconds from the page's start, and when that page started. */
let currentMoments: Moment[] = [];
/** Task 35.2: the waiting stretches of the scene being played (a live scene waits for a real answer), in the same seconds. */
let currentDull: Moment[] = [];
let currentStart = 0;
/** Task 42.1: when the Ghost starts a line in the scene being played (cues), and when the extension asked for one (captures). */
let currentVoices: VoiceMoment[] = [];
let currentCaptures: VoiceMoment[] = [];

/** Now, in seconds of the footage of the scene being played. */
const footageNow = (): number => (Date.now() - currentStart) / 1_000 - TRIM_S;

/** Task 42.1: the Ghost starts to say a line now. Without words, the line is the next one that the extension asks for. */
function ghostCue(words: string | null = null): void {
  currentVoices.push({ at: footageNow(), text: words === null ? null : normalText(words) });
}

/**
 * Task 42.1: a stretch where nothing moves (she waits on a form), played fast like a time-lapse, at DULL_SPEEDUP. Its caption
 * says how long the wait really was. The pointer does not move in it.
 */
function markTimeLapse(from: number, to: number): void {
  if (to - from > 1) currentDull.push({ from, to });
}

/**
 * Task 42.1: a soft blue ring around the small Ghost in the corner for a moment, so the viewer sees it before she clicks it.
 * It is our own element in the top layer, like the pointer dot, and it never touches the Page.
 */
async function ringAround(page: Page, target: Locator, ms = 1_600): Promise<void> {
  const box = await target.boundingBox();
  if (box === null) return;
  await page.evaluate(
    ({ x, y, width, height, ms: hold }) => {
      const ring = document.createElement('kindly-demo-ring');
      ring.setAttribute('aria-hidden', 'true');
      ring.setAttribute('popover', 'manual');
      Object.assign(ring.style, {
        position: 'fixed', inset: 'auto', left: `${x - 12}px`, top: `${y - 12}px`, width: `${width + 24}px`, height: `${height + 24}px`, margin: '0', padding: '0',
        boxSizing: 'border-box', border: '5px solid #2f6bff', borderRadius: '50%', background: 'transparent', boxShadow: '0 0 20px 6px rgb(47 107 255 / 0.5)',
        pointerEvents: 'none', overflow: 'visible', opacity: '0', transition: 'opacity 0.4s ease-in-out',
      });
      document.documentElement.append(ring);
      ring.showPopover();
      requestAnimationFrame(() => requestAnimationFrame(() => (ring.style.opacity = '1')));
      setTimeout(() => {
        ring.style.opacity = '0';
        setTimeout(() => ring.remove(), 450);
      }, hold);
    },
    { ...box, ms },
  );
  await pause(page, ms);
}

async function showCaption(page: Page): Promise<void> {
  const text = captions.get(page) ?? '';
  const label = labels.get(page) ?? '';
  await page
    .evaluate(
      ({ value, badge }) => (window as unknown as { kindlyDemoCaption?: (value: string, label: string) => void }).kindlyDemoCaption?.(value, badge),
      { value: text, badge: label },
    )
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

/**
 * Stays on a key moment for `ms` (3 s or more, task 28.1) and notes it, so the fitting of the
 * scene to its budget never speeds up or cuts it. The moment starts now.
 */
async function dwell(page: Page, ms = KEY_MOMENT_MS): Promise<void> {
  const from = (Date.now() - currentStart) / 1_000 - TRIM_S;
  await pause(page, ms);
  currentMoments.push({ from, to: from + ms / 1_000 });
}

/** Saves a still of a key moment and stays on it for 3 s. */
async function keep(page: Page, moment: string, ms = KEY_MOMENT_MS): Promise<void> {
  await still(page, moment);
  await dwell(page, ms);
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
  // A bubble can replace its own node while it is filling in an answer. A Locator finds the new node on the next try.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { x, y } = await pointAt(page, target);
      await page.mouse.click(x, y);
      return;
    } catch (error) {
      if (attempt === 2 || !(error instanceof Error) || !/not attached to the DOM/.test(error.message)) throw error;
      await pause(page, 200);
    }
  }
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

/**
 * Task 35.2: runs a wait for a real Gemini answer and, with --live, marks it as a dull stretch (the spinner text "I'm reading
 * this page"), so the video plays it fast. The mark ends a little before the answer shows, so the answer plays at normal speed.
 * Without --live nothing is marked, and no stretch plays faster than 2x.
 */
async function waiting<T>(task: () => Promise<T>): Promise<T> {
  if (!live) return task();
  const from = (Date.now() - currentStart) / 1_000 - TRIM_S;
  try {
    return await task();
  } finally {
    currentDull.push({ from, to: (Date.now() - currentStart) / 1_000 - TRIM_S - DULL_END_MARGIN_S });
  }
}

async function waitFor(target: Locator, timeout = live ? LIVE_WAIT_MS : 15_000): Promise<void> {
  await waiting(() => target.waitFor({ state: 'visible', timeout }));
}

/**
 * Whether the Spotlight is on an element that the selector names: the middle of the element is inside the Spotlight.
 * Task 41.1: any of the first 25 matches counts, because a name such as "gift" can match several links on a real site.
 */
async function spotlightIsOn(page: Page, selector: string): Promise<boolean> {
  const spot = await page.locator('.spotlight').first().boundingBox().catch(() => null);
  if (spot === null) return false;
  for (const target of (await page.locator(selector).all().catch(() => [])).slice(0, 25)) {
    const box = await target.boundingBox().catch(() => null);
    if (box === null) continue;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (x >= spot.x && x <= spot.x + spot.width && y >= spot.y && y <= spot.y + spot.height) return true;
  }
  return false;
}

/** Task 41.1: the person looks down a long page with the mouse wheel and back up, as people do before they ask. It never clicks the page. */
async function lookDownThePage(page: Page): Promise<void> {
  const at = { x: SIZE.width / 2, y: SIZE.height / 2 };
  await page.evaluate(({ x, y }) => (window as unknown as { kindlyDemoPointer?: (x: number, y: number) => void }).kindlyDemoPointer?.(x, y), pointers.get(page) ?? at);
  await page.mouse.move(at.x, at.y, { steps: 10 });
  pointers.set(page, at);
  await page.mouse.wheel(0, 600);
  await pause(page, 1_100);
  await page.mouse.wheel(0, -600);
  await pause(page, 800);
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
  if (!(await waiting(() => spotlightReaches(page, selector, LIVE_WAIT_MS)))) throw new Error(`The Spotlight did not reach ${selector}.`);
}

/** In live mode, checks that the answer on show says that Gemini wrote it, and not the simple rules. */
async function answeredByGemini(page: Page): Promise<void> {
  if (!live) return;
  await waitFor(page.getByText(ANSWERED_BY_LABELS.cloud, { exact: true }).first());
}

/** Task 42.4: a no-key or after-retry answer is a recorded example. Change only the recorder's open test shadow root, never the product source or a host page. */
async function markRecordedExample(page: Page): Promise<void> {
  await waitFor(page.getByText(ANSWERED_BY_LABELS.cloud, { exact: true }).first());
  await page.evaluate((source) => {
    const root = document.querySelector('html > div[popover]')?.shadowRoot;
    const line = [...(root?.querySelectorAll('p') ?? [])].find((node) => node.textContent === source);
    if (line !== undefined) line.textContent = 'Recorded example answer.';
  }, ANSWERED_BY_LABELS.cloud);
}

/** Task 43.1: the no-brand submission video names an online answer without showing an AI-provider trademark. */
async function markSubmissionAnswer(page: Page, recorded: boolean): Promise<void> {
  await waitFor(page.getByText(ANSWERED_BY_LABELS.cloud, { exact: true }).first());
  await page.evaluate(
    ({ source, label }) => {
      const root = document.querySelector('html > div[popover]')?.shadowRoot;
      const line = [...(root?.querySelectorAll('p') ?? [])].find((node) => node.textContent === source);
      if (line !== undefined) line.textContent = label;
    },
    { source: ANSWERED_BY_LABELS.cloud, label: recorded ? 'Recorded example answer.' : 'Online answer.' },
  );
}

/** Task 43.1: reject a live answer that would put an outside mark into the no-brand public video. */
async function assertNoVideoMarks(page: Page): Promise<void> {
  const text = await page.evaluate(() => document.querySelector('html > div[popover]')?.shadowRoot?.textContent ?? '');
  const marks = findVideoMarks(text);
  if (marks.length > 0) throw new Error(`The submission answer holds an outside mark: ${marks.join(', ')}.`);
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
    if (live) await waiting(() => page.locator('.spotlight').waitFor({ state: 'visible', timeout: LIVE_WAIT_MS }).catch(() => undefined));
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
  /** Task 41.1: the title of the scene's card, such as "Job 2: her bus pass". Without it the card shows the scene's name. */
  card?: string;
  line: string;
  /** An intro or closing slide, shown instead of a title card (tools/demo-slides.ts). */
  slide?: Slide;
  /** For a slide: no page after it. */
  cardOnly?: boolean;
  /** Settings this scene needs on top of the demo's own, such as a saved postcode. */
  settings?: Partial<Settings>;
  /** A real website (task 28.2): it is opened after a consent tab, tried up to 3 times, and skipped when it cannot be recorded. */
  real?: RealSite;
  /** Task 43.1: an original local submission page. It retries and, with no live answer, uses its recorded grounded answer. */
  showcase?: true;
  play?: (page: Page, env: Env) => Promise<void>;
}

const POSTCODE = 'SW1A 1AA';
/** Where the explanation of the selected paragraph ends, in the recorded answer (tools/demo-answers.ts). */
const EXPLAIN_END = 'you must say no before the deadline.';
/** The made-up webmail page with the scam message, on the host that only the demo resolves. */
const SCAM_EMAIL_PAGE = 'scam-email.html';
/** Task 41.1: the made-up webmail page whose link opens the lookalike page, on the same host. */
const PARCEL_EMAIL_PAGE = 'parcel-fee-email.html';
/** Task 42.3: the local visual stand-in of the phone's own text app. It never sends a real message. */
const SMS_APP_PAGE = 'sms-app.html';

// ---------------------------------------------------------------------------------------------
// The real-website scenes (task 28.2).

/**
 * Says no to the cookie message of a real site in a separate tab of the same browser context, as a
 * person would, then closes the tab. The tab's own clip is deleted, so it is not in the video. The
 * answer is kept in the context's cookies, so the recorded page opens without the message. A site
 * with no message is fine. A site that cannot be reached throws, which counts as a failed try.
 */
async function clearConsent(context: BrowserContext, url: string): Promise<void> {
  const tab = await context.newPage();
  const video = tab.video();
  try {
    await tab.goto(url, { timeout: REAL_LOAD_MS, waitUntil: 'domcontentloaded' });
    const pressed = await dismissConsent({
      frames: () => tab.frames().map((frame) => ({ rejectButton: (name) => frame.getByRole('button', { name }).first() })),
      wait: (ms) => tab.waitForTimeout(ms),
    });
    out.log(pressed > 0 ? `  Said no to the cookie message of ${hostOf(url)} in a separate tab.` : `  No cookie message to answer on ${hostOf(url)}.`);
  } finally {
    await tab.close().catch(() => undefined);
    await video?.delete().catch(() => undefined);
  }
}

/** Opens a real page and waits for the content script. The load may take up to REAL_LOAD_MS. */
async function openRealPage(page: Page, url: string): Promise<void> {
  await page.goto(url, { timeout: REAL_LOAD_MS, waitUntil: 'domcontentloaded' });
  await page.locator('html > div[popover]').waitFor({ state: 'attached', timeout: 15_000 });
}

/** Whether the Spotlight is on any one of the elements that the selectors name. */
async function spotlightOnAny(page: Page, selectors: readonly string[]): Promise<boolean> {
  for (const selector of selectors) if (await spotlightIsOn(page, selector)) return true;
  return false;
}

/** Waits up to `timeout` ms for the Spotlight to reach one of the elements. Gives false when it never does. */
async function spotlightReachesAny(page: Page, selectors: readonly string[], timeout: number): Promise<boolean> {
  const until = Date.now() + timeout;
  for (;;) {
    if (await spotlightOnAny(page, selectors)) return true;
    if (Date.now() >= until) return false;
    await pause(page, 250);
  }
}

/** The caption-bar label for one real page, keeping a recorded example visibly distinct from a live answer. */
function labelForRealPage(host: string): string {
  if (realAnswers) return realLabel(host, false);
  return recordedExampleOn ? realExampleLabel(host) : realLabel(host, true);
}

/** One real-website scene: a typed question and the Ghost's answer. The Ghost only points; the script only moves the mouse on the Ghost's own buttons and types into the Ghost's own box. */
function realScene(site: RealSite): Scene {
  const where = `On the real ${hostOf(site.url)} website`;
  return {
    name: site.scene,
    ...(site.card === undefined ? {} : { card: site.card }),
    ...(site.speaks === true ? { settings: { voiceOutput: true } } : {}),
    line: site.card !== undefined ? where : realAnswers ? 'A real website, with real answers from Gemini.' : recordedExampleOn ? 'A real website, with a recorded example answer.' : 'A real website, with stand-in answers.',
    real: site,
    async play(page, { worker }) {
      await say(page, site.captionId);
      await openRealPage(page, site.url);
      // The badge names the host that the page really ended on, such as bbc.com when the BBC sends the browser there.
      labels.set(page, labelForRealPage(hostOf(page.url())));
      await showCaption(page);
      await pause(page, 400);
      if (site.scroll === true) await lookDownThePage(page);
      if (site.card !== undefined) {
        // Task 41.1: in the story she clicks the small Ghost in the corner, which asks the service worker for a Summon.
        const corner = page.getByRole('button', { name: CORNER_BUTTON_NAME });
        await waitFor(corner, REAL_ANSWER_MS);
        if (site.ring === true) await ringAround(page, corner);
        await clickOn(page, corner);
      } else {
        await summon(worker, page);
      }
      const box = page.getByLabel(ASK_LABEL, { exact: true });
      await waitFor(box, REAL_ANSWER_MS);
      await shows(page, WAITING_MESSAGE).waitFor({ state: 'hidden', timeout: REAL_ANSWER_MS });
      if (realAnswers) await answeredByGemini(page);
      // The person types a question into the Ghost's own box. Nothing is typed unless the box has the focus.
      await clickOn(page, box);
      if (!(await box.evaluate((input) => (input.getRootNode() as ShadowRoot | Document).activeElement === input))) throw new Error("The Ghost's question box did not take the focus.");
      await typeSlowly(page, site.question);
      await pause(page, 200);
      await page.keyboard.press('Enter');
      // The key moment: live Gemini answers and recorded examples both have to light up the real control. The explicit --stand-in keeps the old no-answer check.
      if (realAnswers || recordedExampleOn) {
        if (!(await spotlightReachesAny(page, site.targets, REAL_ANSWER_MS))) throw new Error('The Spotlight did not reach the element.');
        if (recordedExampleOn) await markRecordedExample(page);
      } else {
        await waitFor(shows(page, CANT_FIND), REAL_ANSWER_MS);
      }
      const answerCaption = recordedExampleOn ? site.exampleCaptionId : site.answerCaptionId;
      if (answerCaption !== undefined) await say(page, answerCaption);
      // Task 42.1: the Ghost reads its answer out loud, and the video plays that line here.
      if (site.speaks === true) ghostCue();
      await pause(page, 300);
      await keep(page, 'answer', site.speaks === true ? 4_000 : KEY_MOMENT_MS);
    },
  };
}

/** Task 43.1: one original local page in the no-brand public-submission story. */
function submissionShowcaseScene({ name, card, line, fixtureName, captionId, answerCaptionId, question, targets, speaks = false, ring = false }: {
  name: string;
  card: string;
  line: string;
  fixtureName: string;
  captionId: string;
  answerCaptionId: string;
  question: string;
  targets: readonly string[];
  speaks?: boolean;
  ring?: boolean;
}): Scene {
  return {
    name,
    card,
    line,
    showcase: true,
    ...(speaks ? { settings: { voiceOutput: true } } : {}),
    async play(page, { fixture }) {
      await openPage(page, fixture(fixtureName));
      await say(page, captionId);
      const corner = page.getByRole('button', { name: CORNER_BUTTON_NAME });
      await waitFor(corner);
      if (ring) await ringAround(page, corner);
      await clickOn(page, corner);
      const box = page.getByLabel(ASK_LABEL, { exact: true });
      await waitFor(box);
      await markSubmissionAnswer(page, recordedExampleOn);
      await assertNoVideoMarks(page);
      await clickOn(page, box);
      await typeSlowly(page, question);
      await pause(page, 200);
      await page.keyboard.press('Enter');
      if (!(await spotlightReachesAny(page, targets, live ? LIVE_WAIT_MS : 15_000))) throw new Error('The Spotlight did not reach the element.');
      await markSubmissionAnswer(page, recordedExampleOn);
      await assertNoVideoMarks(page);
      await say(page, answerCaptionId);
      if (speaks) ghostCue();
      await pause(page, 300);
      await keep(page, 'answer', speaks ? 4_000 : KEY_MOMENT_MS);
    },
  };
}

/** Every scene that a run may record. The order of a run comes from tools/demo-budget.ts (SCENES below). */
const ALL_SCENES: readonly Scene[] = [
  // The slides of the story (tasks 28.1, 30.1, and 41.1).
  ...SLIDES.map((slide): Scene => ({ name: slide.scene, line: slide.title, slide, cardOnly: true })),
  // Task 43.1: original local pages for the public no-brand submission cut.
  submissionShowcaseScene({
    name: 'Government passport service',
    card: 'The passport',
    line: 'An original government passport service',
    fixtureName: 'passport-start.html',
    captionId: 'submission-passport-ask',
    answerCaptionId: 'submission-passport-answer',
    question: 'How do I renew my passport?',
    targets: ['#start-application'],
    ring: true,
  }),
  submissionShowcaseScene({
    name: 'Gift shop',
    card: 'The present',
    line: 'An original gift shop',
    fixtureName: 'gift-shop.html',
    captionId: 'submission-gift-ask',
    answerCaptionId: 'submission-gift-answer',
    question: 'How do I find a wedding gift?',
    targets: ['#gift-search'],
    speaks: true,
  }),
  {
    name: 'Always there',
    line: 'The small Ghost in the corner of every page.',
    async play(page, { fixture }) {
      await openPage(page, fixture('explain-selection.html'));
      await say(page, 'corner');
      const corner = page.getByRole('button', { name: CORNER_BUTTON_NAME });
      await waitFor(corner);
      await pause(page, 500);
      await keep(page, 'corner');
      await clickOn(page, corner);
      await say(page, 'hello');
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 300);
      await keep(page, 'hello');
    },
  },
  {
    // Task 42.1: the passport form, on our own copy of it. She waits, and the Ghost offers help by itself and says it out loud.
    name: 'The passport form',
    card: 'The form',
    line: 'Our own copy, so no real details are sent',
    settings: { hesitationMs: HESITATION_RANGE_MS.min, voiceOutput: true },
    async play(page, { fixture }) {
      await openPage(page, fixture('passport-form.html'));
      await say(page, 'passport-copy');
      // She reads the form with the mouse still. A mouse that moves is not typing, so the pause goes on.
      await pause(page, 3_500);
      await say(page, 'passport-wait');
      const from = footageNow();
      const offer = page.getByText(OFFER_MESSAGE, { exact: true });
      await offer.waitFor({ state: 'visible', timeout: HESITATION_RANGE_MS.min + 20_000 });
      // The rest of her long pause plays fast, and the caption says how long it was.
      markTimeLapse(from, footageNow() - 0.4);
      ghostCue(OFFER_MESSAGE);
      await say(page, 'passport-offer');
      await pause(page, 300);
      await keep(page, 'offer', 4_200);
      await clickOn(page, button(page, BUTTON_LABELS.accept));
      await waitFor(button(page, BUTTON_LABELS.next));
      await answeredByGemini(page);
      await say(page, 'summary');
      await pause(page, 1_500);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
      await pause(page, 300);
      await keep(page, 'first-step');
    },
  },
  {
    // The full tour only: our own copy of a council form, where the same error twice brings the Ghost.
    name: 'Stuck on a form',
    line: 'Our own copy of a council form',
    async play(page, { fixture }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'form-copy');
      // She reads the form for a moment first, so the words about our own copy end as the page says no.
      await pause(page, 1_500);
      await submitEmptyTwice(page);
      await waitFor(page.getByText(OFFER_MESSAGE, { exact: true }));
      await say(page, 'offer');
      await pause(page, 300);
      await keep(page, 'offer');
      await clickOn(page, button(page, BUTTON_LABELS.accept));
      await waitFor(button(page, BUTTON_LABELS.next));
      await answeredByGemini(page);
      await say(page, 'form-summary');
      await pause(page, 200);
      await scrollBubble(page, 'lower');
      await keep(page, 'summary');
      await clickOn(page, button(page, BUTTON_LABELS.next));
      // The boxes show the page's errors now, and the first step is the first box.
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
      await pause(page, 300);
      await keep(page, 'first-step');
    },
  },
  {
    name: 'A page error',
    line: 'The page says no to an email address.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('email-signup.html'));
      await say(page, 'error');
      await pause(page, 300);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 300);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      await reach(page, 'Type your email address in the "Email address" box.', '#email');
      await pause(page, 200);
      await clickOn(page, page.locator('#email'));
      await typeSlowly(page, 'margaret@example.com');
      await pause(page, 200);
      await page.keyboard.press('Tab');
      await waitFor(shows(page, pageSaysMessage('This email address is not available.')));
      if (!live) await waitFor(page.getByText('Someone may already use this email address.', { exact: false }).first());
      await pause(page, 300);
      await scrollBubble(page, 'lower');
      await keep(page, 'error-quote');
    },
  },
  {
    name: 'Ask the Ghost',
    line: 'You can type a question while you follow the steps.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'ask');
      await pause(page, 300);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 300);
      await clickOn(page, button(page, BUTTON_LABELS.next));
      await reach(page, 'Type your full name in the "Full name" box.', '#full-name');
      await pause(page, 300);
      await clickOn(page, page.getByLabel(ASK_LABEL, { exact: true }));
      await typeSlowly(page, POSTCODE_QUESTION);
      await pause(page, 200);
      await page.keyboard.press('Enter');
      if (!live) await waitFor(page.getByText('Type your postcode in the "Postcode" box.').first());
      // The key moment: the Spotlight moves from the name box to the postcode box.
      if (!(await waiting(() => spotlightReaches(page, '#postcode', live ? LIVE_WAIT_MS : 15_000)))) throw new Error('The Spotlight did not reach the postcode box.');
      await waitFor(page.getByRole('button', { name: /^Back to: / }));
      await answeredByGemini(page);
      await pause(page, 300);
      await keep(page, 'answer-spotlight');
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
      await pause(page, 300);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await pause(page, 300);
      // Steps go in page order, so press "Next step" until the postcode step shows its saved detail.
      const line = page.getByText(`${detailLabel('postcode')} ${POSTCODE}`, { exact: true });
      for (let count = 0; count < 6 && !(await line.isVisible()); count++) {
        await clickOn(page, button(page, BUTTON_LABELS.next));
        if (live) await waiting(() => page.locator('.spotlight').waitFor({ state: 'visible', timeout: LIVE_WAIT_MS }).catch(() => undefined));
        await pause(page, 500);
      }
      await waitFor(line);
      const copy = button(page, copyDetailLabel('postcode'));
      await waitFor(copy);
      await still(page, 'saved-postcode');
      await say(page, 'copy');
      await clickOn(page, copy);
      await waitFor(page.getByText(DETAIL_COPIED_MESSAGE, { exact: true }).first());
      await pause(page, 300);
      await keep(page, 'copied');
      // The person pastes it with their own hand. The Ghost never types into the page.
      await clickOn(page, page.locator('#postcode'));
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
      await pause(page, 500);
      if ((await page.locator('#postcode').inputValue()) !== POSTCODE) throw new Error('The pasted postcode is not in the box.');
      await still(page, 'pasted');
      await pause(page, 500);
    },
  },
  {
    name: 'Ask the Ghost about this',
    line: 'Select words that are hard to read, then ask the Ghost.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('explain-selection.html'));
      await say(page, 'selection');
      await pause(page, 300);
      await selectParagraph(page, page.locator('#letter'));
      await pause(page, 700);
      if (await page.getByText(OFFER_MESSAGE, { exact: true }).isVisible()) throw new Error('An offer showed while the paragraph was selected.');
      await still(page, 'selected');
      await askAboutSelection(worker, page);
      if (live) await answeredByGemini(page);
      else await waitFor(page.getByText(EXPLAIN_END, { exact: false }).first());
      await say(page, 'explain');
      await pause(page, 300);
      await keep(page, 'explanation');
    },
  },
  {
    name: 'Careful with passwords and cards',
    line: 'The cookie message, a password, and a card number.',
    async play(page, { fixture, worker }) {
      await openPage(page, fixture('cookie-login.html'));
      await say(page, 'cookies');
      await pause(page, 300);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await waitFor(shows(page, SAFETY_NOTES.sensitive));
      await pause(page, 200);
      await scrollBubble(page, 'lower');
      await keep(page, 'password-note');
      await nextUntil(page, 'Press "Reject all" to say no to the cookies.', '#reject-all');
      await pause(page, 300);
      await keep(page, 'decline-cookies');
      await clickOn(page, page.locator('#reject-all'));
      await page.locator('#cookie-wall').waitFor({ state: 'hidden' });
      // Then a shop's checkout page.
      await openPage(page, fixture('shop-checkout.html'));
      await say(page, 'card');
      await pause(page, 300);
      await summon(worker, page);
      await waitFor(button(page, BUTTON_LABELS.next));
      await nextUntil(page, 'Type the long number from the front of your card in the "Card number" box.', '#card-number');
      await waitFor(shows(page, SAFETY_NOTES.sensitive));
      await pause(page, 300);
      await keep(page, 'card-note');
    },
  },
  {
    name: 'No nagging',
    line: 'The Ghost does not ask again and again.',
    async play(page, { fixture, panelUrl }) {
      await openPage(page, fixture('government-form.html'));
      await say(page, 'nagging');
      await pause(page, 200);
      await submitEmptyTwice(page);
      const offer = page.getByText(OFFER_MESSAGE, { exact: true });
      await waitFor(offer);
      await pause(page, 400);
      await page.keyboard.press('Escape');
      await offer.waitFor({ state: 'hidden' });
      // Struggling again during the cooldown brings no new offer.
      await submitEmptyTwice(page);
      await pause(page, 1_000);
      await keep(page, 'quiet-cooldown');
      if (await offer.isVisible()) throw new Error('A new offer showed during the cooldown.');
      await page.goto(panelUrl);
      await say(page, 'quiet');
      await pause(page, 300);
      const quiet = page.getByLabel(FIELD_LABELS.quietMode, { exact: true });
      await clickOn(page, quiet);
      await waitFor(page.getByText(SAVED_MESSAGE, { exact: true }));
      await keep(page, 'quiet-mode');
    },
  },
  {
    // Task 43.1: an original local scam email, no third-party brand. Margaret asks "Is this safe?" and sends Anna a text herself.
    name: 'A suspicious message',
    card: 'A suspicious message',
    line: 'An original email made for this demonstration',
    showcase: true,
    async play(page, { fixture, scamPort, worker }) {
      await openPage(page, `http://${PARCEL_FEE_HOST}:${scamPort}/${SCAM_EMAIL_PAGE}`);
      await say(page, 'submission-message');
      await summon(worker, page);
      const safe = button(page, BUTTON_LABELS.safe);
      await waitFor(safe);
      await clickOn(page, safe);
      await waitFor(page.locator('.verdict'), live ? LIVE_WAIT_MS : 15_000);
      await markSubmissionAnswer(page, recordedExampleOn);
      await assertNoVideoMarks(page);
      await say(page, 'submission-message-safe');
      await pause(page, 300);
      await keep(page, 'safety', 2_800);
      await clickOn(page, button(page, BUTTON_LABELS.askSomeone));
      const preview = page.getByText(/Is it OK to go on\?$/).first();
      await waitFor(preview);
      await say(page, 'submission-text-preview');
      const textLink = page.getByRole('link', { name: 'Send by text message to Anna', exact: true });
      await waitFor(textLink);
      await preview.scrollIntoViewIfNeeded();
      await pause(page, 300);
      await keep(page, 'text-preview', 2_400);
      await pointAt(page, textLink);
      const smsHref = await textLink.getAttribute('href');
      const textApp = smsHref === null ? null : smsDemoUrl(fixture(SMS_APP_PAGE), smsHref);
      if (textApp === null) throw new Error('The text-message link has no usable sms address.');
      await openPage(page, textApp);
      await say(page, 'submission-sms-open');
      await pause(page, 300);
      await keep(page, 'text-app', 2_400);
      await clickOn(page, button(page, 'Send'));
      await waitFor(page.getByText('Message sent to Anna.', { exact: true }));
      await say(page, 'submission-sms-sent');
      await pause(page, 300);
      await keep(page, 'text-sent', 2_400);
    },
  },
  {
    // Task 41.1: the next day an email leads her to the lookalike page. Task 42.3: Anna has a phone saved, so Margaret sends a text, not an email.
    name: 'A fake PayPal',
    card: 'A fishy website',
    line: 'Our own made-up email and page',
    async play(page, { scamPort, fixture }) {
      await openPage(page, `http://${WEBMAIL_HOST}:${scamPort}/${PARCEL_EMAIL_PAGE}`);
      await say(page, 'parcel-email');
      // She reads the email while the narration says what it asks, then clicks its link.
      await pause(page, 2_500);
      // She clicks the link in the email, as a person does. The link and the page it opens are ours.
      await clickOn(page, page.locator('#pay-link'));
      await page.waitForURL((url) => url.hostname === LOOKALIKE_HOST, { timeout: 15_000 });
      await page.locator('html > div[popover]').waitFor({ state: 'attached', timeout: 15_000 });
      await say(page, 'fake');
      await waitFor(shows(page, WARNING_TEXT['lookalike-site'].replace('<brand>', 'PayPal')));
      await pause(page, 300);
      await keep(page, 'lookalike-warning');
      await clickOn(page, button(page, BUTTON_LABELS.askSomeone));
      const preview = page.getByText(/Is it OK to go on\?$/).first();
      await waitFor(preview);
      await say(page, 'ask-someone');
      // The message preview has only the SMS link because Anna's phone is set up and no email is saved.
      const textLink = page.getByRole('link', { name: 'Send by text message to Anna', exact: true });
      await waitFor(textLink);
      await preview.scrollIntoViewIfNeeded();
      await pause(page, 300);
      await keep(page, 'text-preview', 2_400);
      // This move is the User choosing the real sms: link. The video then shows a local stand-in of the phone app, so it never opens or sends a real message.
      await pointAt(page, textLink);
      const smsHref = await textLink.getAttribute('href');
      const textApp = smsHref === null ? null : smsDemoUrl(fixture(SMS_APP_PAGE), smsHref);
      if (textApp === null) throw new Error('The text-message link has no usable sms address.');
      await openPage(page, textApp);
      await say(page, 'sms-open');
      await pause(page, 300);
      await keep(page, 'text-app', 2_400);
      // The User presses Send in the phone's own app. This local stand-in shows the handoff without sending anything.
      await clickOn(page, button(page, 'Send'));
      await waitFor(page.getByText('Message sent to Anna.', { exact: true }));
      await say(page, 'sms-sent');
      await pause(page, 300);
      await keep(page, 'text-sent', 2_400);
    },
  },
  {
    // The fake tech-support alert and the real PayPal address in one scene (task 28.1).
    name: 'Warnings',
    line: 'A page that says your computer is locked, and the real paypal.com.',
    async play(page, { scamPort }) {
      await openPage(page, `http://${TECH_SUPPORT_HOST}:${scamPort}/tech-support.html`);
      await say(page, 'tech-support');
      await waitFor(shows(page, WARNING_TEXT['tech-support']));
      await pause(page, 200);
      await keep(page, 'tech-support-warning');
      // A stand-in page on the real brand's address (the route in main()), so it is a test page too.
      await openPage(page, `https://${REAL_HOST}/login`);
      await say(page, 'real');
      await waitFor(page.locator('#password'));
      await pause(page, 500);
      await keep(page, 'quiet-real-address');
      if ((await page.getByText('might not be the real').count()) > 0) throw new Error('The real brand host showed a warning.');
    },
  },
  {
    name: 'Is this safe?',
    line: 'A message from a stranger that asks for gift cards.',
    settings: {},
    async play(page, { scamPort, worker }) {
      await openPage(page, `http://${WEBMAIL_HOST}:${scamPort}/${SCAM_EMAIL_PAGE}`);
      await say(page, 'safe');
      await pause(page, 300);
      await summon(worker, page);
      const safe = button(page, BUTTON_LABELS.safe);
      await waitFor(safe);
      await pause(page, 500);
      await clickOn(page, safe);
      // The key moment: the verdict, with its signs and the message's own words.
      await waitFor(page.locator('.verdict'), live ? LIVE_WAIT_MS : 15_000);
      if ((await page.locator('.verdict').textContent())?.trim() !== SAFETY_VERDICT_LINES['looks-like-a-scam'] && !live) throw new Error('The verdict is not "looks like a scam".');
      await say(page, 'safe-signs');
      await pause(page, 300);
      await keep(page, 'verdict');
      await clickOn(page, button(page, BUTTON_LABELS.askSomeone));
      await waitFor(page.getByText(/Is it OK to go on\?$/).first());
      await say(page, 'safe-trust');
      await pause(page, 300);
      await keep(page, 'ask-someone');
    },
  },
  {
    name: 'Settings',
    line: 'Someone you trust can set up the Ghost.',
    async play(page, { panelUrl }) {
      // Only a glance at the simple settings. The panel's own tests cover the rest (task 27.10).
      await page.goto(panelUrl);
      await say(page, 'settings');
      await pause(page, 300);
      await keep(page, 'settings');
    },
  },
  // The real-website scenes of task 28.2, with --real-sites or --live.
  ...(realSites ? realSitesFor(demo.moreSites).map(realScene) : []),
];

/**
 * The scenes of this run (task 32.1): the cut scenes only with --full, and the real websites only with --real-sites.
 * Task 41.1: in the order of the story (demo.scenes, from tools/demo-budget.ts), so the real websites sit between the other scenes.
 */
const SCENES: readonly Scene[] = demo.scenes.map((name) => {
  const found = ALL_SCENES.find((scene) => scene.name === name);
  if (found === undefined) throw new Error(`No scene is written for "${name}".`);
  return found;
});

// ---------------------------------------------------------------------------------------------
// Recording and joining.

function slug(index: number, name: string): string {
  return `${String(index).padStart(2, '0')}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

async function launch(): Promise<{ context: BrowserContext; worker: Worker }> {
  const rules = [`MAP ${LOOKALIKE_HOST} 127.0.0.1`, `MAP www.${LOOKALIKE_HOST} 127.0.0.1`, `MAP ${TECH_SUPPORT_HOST} 127.0.0.1`, `MAP ${WEBMAIL_HOST} 127.0.0.1`, `MAP ${PARCEL_FEE_HOST} 127.0.0.1`];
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
  await context.addInitScript(installLogoBlur, REAL_SITES.map((site) => hostOf(site.url)));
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
  // Anna is the contact that "Ask someone I trust" writes to. The demo uses a fake UK test number, with no email, so the video shows the text-message route only.
  const caregiver = { name: 'Anna', email: '', phone: '+44 7700 900 123' };
  const settings = { ...DEFAULT_SETTINGS, caregiver, modelLocation: 'cloud' as const, cloudApiKey: live && !standIn ? apiKey : STUB_KEY, voiceOutput: false, localVoiceFallback: false, ...extra };
  await worker.evaluate((value) => chrome.storage.local.set({ settings: value }), settings);
}

/** The first part of the footage that is cut off, in seconds (the blank page before the card shows). */
const TRIM_S = 0.4;
/**
 * Task 42.1: a new page's video can start a second or more late, or stay white, and the live run of 2026-11-29 lost the card of
 * its gov.uk scene that way. Each scene first shows this dark page for WARM_UP_MS, so its video is running before the card or
 * slide that the viewer must see. That time is cut off with the rest of the lead.
 */
const WARM_UP_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Kindly Ghost</title></head><body style="margin:0;background:#14306b"></body></html>';
const WARM_UP_MS = 1_200;

interface Recorded {
  /** The saved clip, or null when the scene failed and its clip was dropped. */
  path: string | null;
  /** When the title card ends in the clip, in seconds. */
  cardEnd: number;
  /** Whether the scene played to its end and passed its key-moment checks. */
  ok: boolean;
  /** The key moments of the clip, in seconds of the trimmed footage. */
  moments: Moment[];
  /** Task 35.2: the waiting stretches of a live scene, in the same seconds. Empty without --live. */
  dull: Moment[];
  /** Task 42.1: the Ghost's lines of the scene, at their moments in the footage, with their audio files. */
  ghost: PlacedLine[];
  /** Task 42.1: the seconds at the start of the clip before its page had drawn itself, which are cut off. */
  lead: number;
}

/**
 * Plays one scene in a page of its own, and saves its clip. A failed scene keeps its clip only
 * when `keepFailed` is set (the last live try, which is recorded anyway).
 */
async function record(index: number, scene: Scene, env: Env, keepFailed: boolean): Promise<Recorded> {
  await saveSettings(env.worker, scene.settings);
  if (scene.real !== undefined) {
    // In a separate tab that is not recorded, say no to the cookie message, so it does not cover the scene (task 28.2).
    try {
      await clearConsent(env.context, scene.real.url);
    } catch (error) {
      lastFailure = error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error);
      out.error(`Scene "${scene.name}" failed: ${lastFailure}`);
      return { path: null, cardEnd: CARD_MS / 1_000, ok: false, moments: [], dull: [], ghost: [], lead: 0 };
    }
  }
  const created = Date.now();
  const page = await env.context.newPage();
  realStandInOn = scene.real !== undefined && !realAnswers && standIn;
  recordedExampleOn = (scene.real !== undefined || scene.showcase === true) && (noKeyRecordedExamples || forceRecordedExample);
  await page.bringToFront();
  currentSlug = slug(index, scene.name);
  currentMoments = [];
  currentDull = [];
  currentVoices = [];
  currentCaptures = [];
  currentStart = created;
  // The caption comes back after each page load in this scene.
  page.on('domcontentloaded', () => void showCaption(page));
  const card = scene.slide === undefined ? await writeCard(`${slug(index, scene.name)}.html`, scene.card ?? scene.name, [scene.line]) : await writeSlide(`${slug(index, scene.name)}.html`, scene.slide);
  let ok = true;
  let cardEnd = CARD_MS / 1_000;
  let lead = 0;
  try {
    // A slide shows only its own text, so the Ghost's host element is taken out of the slide page as soon as it is added.
    // (A page style cannot hide it, because the Ghost's own rules are !important.) This changes only our own slide, never a site.
    if (scene.slide !== undefined) {
      await page.addInitScript(() => {
        const drop = (): void => document.querySelector('html > div[popover]')?.remove();
        new MutationObserver(drop).observe(document, { childList: true, subtree: true });
      });
    }
    await page.setContent(WARM_UP_HTML).catch(() => undefined);
    await pause(page, WARM_UP_MS);
    await page.goto(card);
    // Task 42.1: the first page of a run can stay white for seconds while the browser starts. The clip counts from the moment
    // the page has drawn itself (two animation frames), so no scene opens on a white frame and the slide's fades stay in time.
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))).catch(() => undefined);
    lead = Math.max(0, (Date.now() - created) / 1_000 - 0.05);
    currentStart = created + lead * 1_000;
    if (scene.slide !== undefined) {
      // A slide shows for its budget, with its caption, and its narration starts at the start.
      if (scene.slide.captionId !== undefined) await say(page, scene.slide.captionId);
      else await showCaption(page);
      // Task 41.1: the still is taken at the end, when every part of the slide has faded in.
      const slideMs = (budgetOf(scene.name) ?? 5) * 1_000 + TRIM_S * 1_000;
      await pause(page, Math.max(300, slideMs - 600 - (Date.now() - currentStart)));
      await still(page, 'slide');
      await pause(page, Math.max(0, slideMs - (Date.now() - currentStart)));
      cardEnd = 0;
    } else {
      await pause(page, CARD_MS);
      cardEnd = Math.max(0, (Date.now() - currentStart) / 1_000 - TRIM_S);
      // From here the page is a test page, unless the scene labels it as a real website.
      labels.set(page, scene.real === undefined ? siteLabel(null) : labelForRealPage(hostOf(scene.real.url)));
      await scene.play?.(page, env);
      // Task 32.1: after the key moment the video holds for PAUSE_S at normal speed, before the next scene.
      await pause(page, PAUSE_S * 1_000);
    }
  } catch (error) {
    ok = false;
    lastFailure = error instanceof Error ? (error.message.split('\n')[0] ?? '') : String(error);
    out.error(`Scene "${scene.name}" failed: ${lastFailure}`);
    await page.screenshot({ path: join(DEMO_DIR, `failed-${slug(index, scene.name)}.png`) }).catch(() => undefined);
  }
  const video = page.video();
  await page.close();
  realStandInOn = false;
  recordedExampleOn = false;
  const moments = currentMoments;
  const dull = currentDull;
  // Task 42.1: the Ghost's lines of this scene, matched with the audio that the extension asked for.
  const voiced = placeGhostLines(currentVoices, currentCaptures, ghostAudio, (at) => at, { delay: 0 });
  for (const words of voiced.missing) out.error(`WARNING: the Ghost's line "${words.slice(0, 60)}" in "${scene.name}" has no audio, so the video does not play it.`);
  const ghost = voiced.lines;
  if (video === null) return { path: null, cardEnd, ok: false, moments, dull, ghost, lead };
  if (!ok && !keepFailed) {
    await video.delete().catch(() => undefined);
    return { path: null, cardEnd, ok, moments, dull, ghost, lead };
  }
  const path = join(RAW_DIR, `${slug(index, scene.name)}.webm`);
  await video.saveAs(path);
  await video.delete();
  out.log(`Recorded "${scene.name}" in ${Math.round((Date.now() - created) / 1_000)} s.`);
  return { path, cardEnd, ok, moments, dull, ghost, lead };
}

/** What went wrong in live mode, for the list at the end. */
const retried: { scene: string; tries: number }[] = [];
const stillFailing: string[] = [];
/** The first line of the last scene failure, for the warning about a skipped real-website scene. It holds no page text. */
let lastFailure = '';

/**
 * Records one scene. In live mode a scene that fails its key-moment check is tried again, up to
 * LIVE_RETRIES times, in a fresh page. If it still fails, the last try is kept, with a warning.
 */
async function recordScene(index: number, scene: Scene, env: Env): Promise<Recorded> {
  const real = scene.real !== undefined;
  const goalScene = real || scene.showcase === true;
  const attempts = videoAnswerAttempts({ live, real: goalScene, standIn, story: scene.name === 'The passport form', retries: LIVE_RETRIES });
  let last: Recorded = { path: null, cardEnd: CARD_MS / 1_000, ok: false, moments: [], dull: [], ghost: [], lead: 0 };
  for (const [indexOfAttempt, mode] of attempts.entries()) {
    const attempt = indexOfAttempt + 1;
    forceRecordedExample = mode === 'recorded-example';
    try {
      // The last non-goal live try is kept even when it fails, but a page that shows Margaret's goal only keeps a successful answer.
      last = await record(index, scene, env, live && !goalScene && attempt === attempts.length);
    } finally {
      forceRecordedExample = false;
    }
    if (last.ok) {
      if (attempt > 1) retried.push({ scene: scene.name, tries: attempt });
      return last;
    }
    if (attempt < attempts.length) {
      const next = attempts[attempt];
      out.log(next === 'recorded-example' ? `Live retries for "${scene.name}" did not reach its control. Trying a marked recorded example.` : `Trying "${scene.name}" again in a fresh page (try ${attempt + 1} of ${attempts.length}).`);
    }
  }
  if (goalScene) {
    out.error(skipWarning(scene.name, `It did not load, or its key moment did not show, in ${attempts.length} tries (${lastFailure.slice(0, 160)}).`));
    return { ...last, path: null };
  }
  if (live) {
    retried.push({ scene: scene.name, tries: attempts.length });
    stillFailing.push(scene.name);
    out.error(`WARNING: the scene "${scene.name}" did not pass its key-moment check after ${attempts.length} tries. It is recorded anyway. Look at it before you use the video.`);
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
  moments: Moment[];
  /** Task 35.2: the waiting stretches of a live scene. A file of an older recording has none. */
  dull?: Moment[];
  /** A still slide, which keeps showing a little longer after its narration (task 32.1). */
  slide: boolean;
  /** Task 42.1: the Ghost's lines, at their moments in the footage. A file of an older recording has none. */
  ghost?: PlacedLine[];
  /** Task 42.1: the seconds cut from the start before the page had drawn itself. */
  lead?: number;
  /** Task 42.1: the seconds after the cut that still show nothing drawn, filled with the first drawn frame. Measured when the clips are joined. */
  undrawn?: number;
}

interface Spoken {
  file: string;
  seconds: number;
  /** Where the audio came from. The test tone is a plain tone, so it is not normalised (task 30.2). */
  source: 'gemini' | 'mac' | 'tone' | 'elevenlabs' | 'ghost';
}

/** The voice names in the printed table. */
const SOURCE_LABELS: Record<Spoken['source'], string> = { gemini: 'Gemini', mac: 'mac voice', tone: 'TONE', elevenlabs: 'ElevenLabs', ghost: "the Ghost's voice" };

/** The file name of a scene's audio, without its index, so cutting a scene never makes the kept audio of the others useless. */
const nameSlug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Task 33.1: one part of one scene's narration, and where its audio file goes. */
interface Job {
  clip: Clip;
  part: Part;
  text: string;
  /** The key in the map of spoken audio. */
  key: string;
  /** The file name without its folder and its extension. */
  file: string;
}

/** Every narration part of the scenes that have a narration line. */
const jobsOf = (clips: readonly Clip[]): Job[] =>
  clips.flatMap((clip) =>
    PARTS.flatMap((part) => {
      const text = partText(clip.name, part);
      return text === undefined ? [] : [{ clip, part, text, key: partKey(clip.name, part), file: `${nameSlug(clip.name)}-${part}` }];
    }),
  );

/**
 * Task 30.2: the audio of each scene with --mac-voice. With --narrate, the cached Gemini audio is used where it
 * exists, and Gemini is never asked. The parts without it (all of them, with --mac-voice alone) are read
 * by the macOS `say` command and turned into 24 kHz mono WAV files by ffmpeg, kept in demo/narration-mac/.
 * Task 33.1: each scene has two parts, `before` and `after`, and each is its own file.
 */
async function makeMacNarration(clips: readonly Clip[]): Promise<{ spoken: Map<string, Spoken>; failed: Map<string, string> }> {
  const spoken = new Map<string, Spoken>();
  const failed = new Map<string, string>();
  const jobs = jobsOf(clips);
  if (narrate) {
    const notKept = (): Promise<Buffer> => Promise.reject(new Error('Not in the cache.'));
    for (const job of jobs) {
      try {
        const { wav } = await cachedNarration(NARRATION_DIR, job.file, job.text, notKept, NARRATION_VOICE_KEY);
        const seconds = wavSeconds(wav);
        if (seconds > 0) spoken.set(job.key, { file: join(NARRATION_DIR, `${job.file}.wav`), seconds, source: 'gemini' });
      } catch {
        // Not cached: macOS fills this gap.
      }
    }
  }
  const need = macVoiceScenes(jobs.map((job) => ({ name: job.key, hasLine: true, hasGeminiAudio: spoken.has(job.key) })), narrate);
  if (narrate) out.log(`Cached Gemini audio is used for ${spoken.size} parts. macOS audio fills ${need.length}.`);
  if (need.length === 0) return { spoken, failed };
  const tools = {
    say: (args: string[]) => run('/usr/bin/say', args),
    ffmpeg: (args: string[]) => run(FFMPEG, args),
  };
  let voice: string | null = null;
  try {
    voice = pickMacVoice((await run('/usr/bin/say', ['-v', '?'])).stdout);
  } catch (error) {
    out.error(`Could not list the macOS voices, so the default voice is used. ${error instanceof Error ? error.message : String(error)}`);
  }
  out.log(`macOS voice: ${voice ?? 'the default voice (none of Samantha, Ava, Allison, Serena, or Daniel is installed)'}. It sounds less natural than Gemini's voice. Run again with --narrate to replace it when Gemini's speech is available.`);
  await mkdir(MAC_NARRATION_DIR, { recursive: true });
  for (const key of need) {
    const job = jobs.find((each) => each.key === key) as Job;
    try {
      const { wav, fromCache } = await cachedNarration(
        MAC_NARRATION_DIR,
        job.file,
        job.text,
        (text) => macWav(text, voice, join(MAC_NARRATION_DIR, `${job.file}-tmp`), tools),
        `mac:${voice ?? 'default'}`,
      );
      const seconds = wavSeconds(wav);
      if (seconds <= 0) throw new Error('The audio could not be read.');
      spoken.set(key, { file: join(MAC_NARRATION_DIR, `${job.file}.wav`), seconds, source: 'mac' });
      out.log(`Narration for "${job.clip.name}" (${job.part}): ${seconds.toFixed(1)} s (macOS voice${fromCache ? ', kept from an earlier run' : ''}).`);
    } catch (error) {
      failed.set(key, `the macOS voice failed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  }
  return { spoken, failed };
}

/** The audio of a part that is in the cache of `dir`, or null. Makes no request. */
async function keptPart(dir: string, job: Job, voice: string): Promise<Buffer | null> {
  try {
    return (await cachedNarration(dir, job.file, job.text, () => Promise.reject(new Error('Not in the cache.')), voice)).wav;
  } catch {
    return null;
  }
}

/** The silences of a WAV file, found by ffmpeg's `silencedetect` on a copy in a folder of its own. */
async function silencesOf(wav: Buffer): Promise<Silence[]> {
  const scratch = await mkdtemp(join(tmpdir(), 'kindly-ghost-pair-'));
  try {
    const file = join(scratch, 'pair.wav');
    await writeFile(file, wav);
    const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', SILENCE_FILTER, '-f', 'null', '-']);
    return parseSilences(stderr, wavSeconds(wav));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Test audio for a request (--fake-narration): a pair with a pause cue gets two tones with a silence between them. */
function fakeAsk(text: string): Promise<Buffer> {
  const [before = '', after] = text.split(PAUSE_CUE).map((part) => part.trim());
  return Promise.resolve(after === undefined ? fakeWav(text) : fakePairWav(before, after));
}

/** Task 35.1: MP3 audio from ElevenLabs as a 24 kHz mono WAV file, made by ffmpeg in a folder of its own. Only the MP3 fallback uses it. */
async function mp3ToWav(mp3: Buffer): Promise<Buffer> {
  const scratch = await mkdtemp(join(tmpdir(), 'kindly-ghost-mp3-'));
  try {
    const input = join(scratch, 'speech.mp3');
    const output = join(scratch, 'speech.wav');
    await writeFile(input, mp3);
    await run(FFMPEG, mp3ToWavArgs(input, output));
    return await readFile(output);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Task 35.1: what a request to ElevenLabs uses. Every line it prints goes through `out`, and both keys are removed from the reasons. */
const elevenDeps = (): ElevenLabsDeps => ({
  fetch: (url, init) => fetch(url, init),
  sleep,
  secrets: [apiKey, elevenKey],
  log: (line) => out.log(line),
  mp3ToWav,
});

/**
 * Task 35.1: --check-voice. One small request (CHECK_TEXT) with the voice and the settings of a run. It writes
 * demo/voice-check.wav and says what came back. It records nothing and writes no video.
 */
async function runVoiceCheck(): Promise<void> {
  const chosen = chooseVoiceId(process.env.ELEVENLABS_VOICE_ID);
  const voiceId = 'voiceId' in chosen ? chosen.voiceId : '';
  out.log(`This makes one ElevenLabs speech request with ${CHECK_TEXT.length} characters. Nothing is recorded.`);
  const check = await checkElevenLabsVoice(elevenKey, voiceId, elevenDeps());
  const file = join(DEMO_DIR, VOICE_CHECK_FILE);
  if (check.wav !== null) {
    await mkdir(DEMO_DIR, { recursive: true });
    await writeFile(file, check.wav);
  }
  for (const line of voiceCheckLines(check, voiceId, file)) (check.ok ? out.log : out.error)(line);
  process.exitCode = check.ok ? 0 : 1;
}

/**
 * Task 34.1: the audio of each part with --elevenlabs. One request for each part (the `before` line and the `after` line
 * apart, so no cutting is needed), with the other line of the scene as previous_text or next_text so the two sound like
 * one voice. Each part is kept in demo/narration-elevenlabs/, keyed by its text, the voice, the model, and the voice
 * settings, so a run again makes no request for audio already made. Before any request the run says how many requests and
 * characters it will use. A refused key, a used-up limit, or a voice that cannot be used stops all further requests.
 */
async function makeElevenLabsNarration(clips: readonly Clip[]): Promise<{ spoken: Map<string, Spoken>; failed: Map<string, string> }> {
  const dir = ELEVENLABS_NARRATION_DIR;
  const chosen = chooseVoiceId(process.env.ELEVENLABS_VOICE_ID);
  const voiceId = 'voiceId' in chosen ? chosen.voiceId : '';
  const jobs = jobsOf(clips);
  const contextOf = (job: Job): SpeechContext => {
    const other = jobs.find((each) => each.clip.name === job.clip.name && each.part !== job.part)?.text;
    if (other === undefined) return {};
    return job.part === 'before' ? { nextText: other } : { previousText: other };
  };
  // Task 35.1: what the run learns about refused options (the retry without them), and the cache keys that follow from it.
  const session = newSession();
  const voiceKeyOf = (job: Job): string => elevenLabsVoiceKey(voiceId, contextOf(job), session.dropped);
  /** The audio of a part kept under any key that a request of this voice may have made. */
  const keptOf = async (job: Job): Promise<Buffer | null> => {
    for (const voice of cacheKeyCandidates(voiceId, contextOf(job), session)) {
      const wav = await keptPart(dir, job, voice);
      if (wav !== null) return wav;
    }
    return null;
  };
  const kept = await Promise.all(jobs.map(async (job) => (await keptOf(job)) !== null));
  for (const line of elevenLabsPlan(jobs.map((job, index) => ({ text: job.text, kept: kept[index] === true }))).lines) out.log(line);
  const byKey = new Map(jobs.map((job) => [job.key, job]));
  let stopped: string | null = null;
  const get = async (key: string, offline: boolean): Promise<Spoken> => {
    const job = byKey.get(key) as Job;
    let wav = await keptOf(job);
    const fromCache = wav !== null;
    if (wav === null) {
      if (offline) throw new ElevenLabsStopError(stopped ?? ELEVENLABS_LIMIT_MESSAGE);
      if (elevenKey === '') throw new Error(`no ElevenLabs key is set, and this line is not kept from an earlier run. ${elevenLabsMissingKey().join(' ')}`);
      try {
        // The kept file is keyed by the request that worked, so a retry without an option has its own key (session.used).
        wav = (
          await cachedNarration(
            dir,
            job.file,
            job.text,
            (text) => requestElevenLabs(text, contextOf(job), elevenKey, voiceId, elevenDeps(), { session }),
            voiceKeyOf(job),
            () => elevenLabsVoiceKey(voiceId, contextOf(job), session.used),
          )
        ).wav;
      } catch (error) {
        if (error instanceof ElevenLabsStopError) stopped = error.message;
        throw error;
      }
    }
    const seconds = wavSeconds(wav);
    if (seconds <= 0) throw new Error('The audio could not be read.');
    out.log(`Narration for "${job.clip.name}" (${job.part}): ${seconds.toFixed(1)} s (ElevenLabs${fromCache ? ', kept from an earlier run, no request' : ''}).`);
    return { file: join(dir, `${job.file}.wav`), seconds, source: 'elevenlabs' };
  };
  const { done, failed } = await narrateAll([...byKey.keys()], get, { sleep });
  return { spoken: done, failed };
}

/**
 * The narration audio of each recorded scene, by `<scene>|<part>` (partKey). Task 33.2: with --narrate it comes from
 * Gemini's speech model with one request for each scene whose two parts are not both in the cache: `before`, a long
 * pause, and `after` in one text, cut apart at the longest silence (speakScene). Each part is kept in its own file, so a
 * run again makes no request for audio already made. With --fake-narration it is a test tone, with the same
 * cut and no request. With neither it is empty, and the video has no audio.
 * A scene that fails is tried once more after the others (task 29.1), and `failed` says why its parts
 * have no audio. A failure is not printed here: the end of the run gives one summary.
 */
async function makeNarration(clips: readonly Clip[]): Promise<{ spoken: Map<string, Spoken>; failed: Map<string, string> }> {
  if (elevenLabs) return makeElevenLabsNarration(clips);
  if (macVoice) return makeMacNarration(clips);
  if (!narrate && !fakeNarration) return { spoken: new Map(), failed: new Map() };
  const dir = fakeNarration ? FAKE_NARRATION_DIR : NARRATION_DIR;
  const voice = fakeNarration ? TONE_LABEL : NARRATION_VOICE_KEY;
  const source: Spoken['source'] = fakeNarration ? 'tone' : 'gemini';
  const jobs = jobsOf(clips);
  const scenes = [...new Set(jobs.map((job) => job.clip.name))];
  const partsOf = (name: string): Job[] => jobs.filter((job) => job.clip.name === name);
  if (narrate) {
    const status: { name: string; kept: boolean[] }[] = [];
    for (const name of scenes) status.push({ name, kept: (await Promise.all(partsOf(name).map((job) => keptPart(dir, job, voice)))).map((wav) => wav !== null) });
    for (const line of requestNote(scenesToRequest(status).length)) out.log(line);
  }
  let lastRequest = 0;
  const askGemini = async (text: string): Promise<Buffer> => {
    const wait = lastRequest + REQUEST_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await requestSpeech(text, apiKey, { fetch: (url, init) => fetch(url, init), sleep });
    } finally {
      lastRequest = Date.now();
    }
  };
  type Pair = Record<Part, Spoken>;
  const get = async (name: string, offline: boolean): Promise<Pair> => {
    const parts = partsOf(name);
    const kept = await Promise.all(parts.map((job) => keptPart(dir, job, voice)));
    let requests = 0;
    let made: 'kept' | 'made' = 'kept';
    if (kept.some((wav) => wav === null)) {
      if (offline) throw new DailyLimitError(DAILY_LIMIT_MESSAGE);
      const text = (part: Part): string => parts.find((job) => job.part === part)?.text ?? '';
      const speech = await speakScene(text('before'), text('after'), { ask: fakeNarration ? fakeAsk : askGemini, silences: silencesOf });
      requests = fakeNarration ? 0 : speech.requests;
      made = 'made';
      for (const job of parts) await cachedNarration(dir, job.file, job.text, () => Promise.resolve(speech[job.part]), voice);
    }
    const pair = {} as Pair;
    for (const job of parts) {
      const wav = (await keptPart(dir, job, voice)) as Buffer;
      const seconds = wavSeconds(wav);
      if (seconds <= 0) throw new Error('The audio could not be read.');
      pair[job.part] = { file: join(dir, `${job.file}.wav`), seconds, source };
    }
    const lengths = PARTS.map((part) => `${part} ${pair[part].seconds.toFixed(1)} s`).join(', ');
    out.log(`Narration for "${name}": ${lengths}${made === 'kept' ? ' (kept from an earlier run, no request)' : requests === 0 ? '' : ` (${requests} ${requests === 1 ? 'request' : 'requests'}${requests > 1 ? ': no clear split, so each part was asked for alone' : ''})`}${fakeNarration ? ` (${TONE_LABEL})` : ''}.`);
    return pair;
  };
  const { done, failed } = await narrateAll(scenes, get, { sleep });
  const spoken = new Map<string, Spoken>();
  const failedParts = new Map<string, string>();
  for (const name of scenes) {
    const pair = done.get(name);
    for (const part of PARTS) {
      if (pair !== undefined) spoken.set(partKey(name, part), pair[part]);
      else failedParts.set(partKey(name, part), failed.get(name) ?? 'no audio came back.');
    }
  }
  return { spoken, failed: failedParts };
}

// ---------------------------------------------------------------------------------------------
// Joining.

async function duration(file: string): Promise<number> {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return Number(stdout.trim());
}

/**
 * Turns one clip into H.264 at 30 fps and 1280 by 720. The segments of its fit to the budget are
 * joined, some sped up (tools/demo-budget.ts). It holds the last frame for `hold` seconds when that is above 0.
 * Task 33.1: with `fadeFrom` (a still of the last frame of the scene before), the first OPENING.fade seconds are a soft
 * cross-fade from that still, and the clip keeps its length.
 */
async function encodeClip(clip: Clip, file: string, hold: number, fit: Fit, fadeFrom: string | null = null): Promise<void> {
  const scale = `scale=${SIZE.width}:${SIZE.height}:force_original_aspect_ratio=decrease,pad=${SIZE.width}:${SIZE.height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
  const count = fit.segments.length;
  const cuts = fit.segments.map(
    (each, k) => `[s${k}]trim=start=${each.from.toFixed(3)}:end=${each.to.toFixed(3)},setpts=(PTS-STARTPTS)/${each.speed.toFixed(3)}[v${k}]`,
  );
  // Task 42.1: a start that shows nothing drawn yet is filled with the first drawn frame, so the clip keeps its length and its timing.
  const undrawn = clip.undrawn ?? 0;
  const base = undrawn > 0.05 ? `[0:v]trim=start=${undrawn.toFixed(3)},setpts=PTS-STARTPTS,tpad=start_mode=clone:start_duration=${undrawn.toFixed(3)}[base]` : '[0:v]null[base]';
  const split = count === 1 ? '[base]null[s0]' : `[base]split=${count}${fit.segments.map((_each, k) => `[s${k}]`).join('')}`;
  const last = fadeFrom === null ? 'out' : 'main';
  const join = `${fit.segments.map((_each, k) => `[v${k}]`).join('')}concat=n=${count}:v=1:a=0,fps=30,${scale}${hold > 0 ? `,tpad=stop_mode=clone:stop_duration=${hold.toFixed(3)}` : ''}[${last}]`;
  const fade =
    fadeFrom === null
      ? []
      : [`[1:v]fps=30,${scale},format=yuv420p[from]`, `[main]format=yuv420p[to]`, `[from][to]xfade=transition=fade:duration=${OPENING.fade}:offset=0[out]`];
  await run(FFMPEG, [
    '-y', '-v', 'error', '-ss', (TRIM_S + (clip.lead ?? 0)).toFixed(3), '-i', clip.path,
    ...(fadeFrom === null ? [] : ['-loop', '1', '-framerate', '30', '-t', String(OPENING.fade), '-i', fadeFrom]),
    '-filter_complex', [base, split, ...cuts, join, ...fade].join(';'), '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', file,
  ]);
}

/** Task 42.1: how long a clip shows nothing drawn after its cut, in seconds: the time to its first frame with a dark pixel. */
async function undrawnLead(clip: Clip): Promise<number> {
  try {
    const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-ss', (TRIM_S + (clip.lead ?? 0)).toFixed(3), '-t', '8', '-i', clip.path, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YMIN', '-f', 'null', '-']);
    return parsePaintedAt(stderr);
  } catch {
    return 0;
  }
}

/**
 * Task 30.2: says what the sound is and how loud it is. Measures the mean volume of the final audio with ffmpeg's
 * `volumedetect`, and warns when it is below -30 dB. The measure is of the whole video, so the pauses count.
 */
async function reportSound(sources: readonly Spoken['source'][]): Promise<void> {
  if (sources.length === 0) {
    out.log('The video has no audio.');
    return;
  }
  const tone = sources.every((each) => each === 'tone');
  out.log(`Sound: ${tone ? TONE_LABEL : [...new Set(sources)].map((each) => SOURCE_LABELS[each]).join(' and ')}, ${sources.length} narration parts, ${tone ? 'at about -20 dB' : 'each normalised to about -16 LUFS'}.`);
  const { stderr } = await run(FFMPEG, ['-hide_banner', '-nostats', '-i', OUTPUT, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const mean = parseMeanVolume(stderr);
  if (mean === null) {
    out.error('WARNING: could not measure the volume of the final audio.');
    return;
  }
  out.log(`Mean volume of the final audio: ${mean.toFixed(1)} dB.`);
  const warning = quietWarning(mean);
  if (warning !== null) out.error(warning);
}

/**
 * Joins the clips into the video. Task 33.1: the `before` part of each scene starts 0.5 s into the scene and the `after` part
 * at its first key moment, when the `before` part is done. A scene whose narration would run past its footage holds its
 * last frame, so no sentence is cut. Writes the MP4 (and its audio, when there is any) and the SRT file, and prints the length.
 */
async function assemble(clips: readonly Clip[], spoken: ReadonlyMap<string, Spoken>, failed: ReadonlyMap<string, string>): Promise<RunCheck> {
  const files = clips.map((_clip, position) => join(CLIP_DIR, `${String(position).padStart(2, '0')}.mp4`));
  const footage: number[] = [];
  // Each scene's footage is fitted to its budget: dull stretches are sped up, key moments are not.
  const fits: Fit[] = [];
  const pads: number[] = [];
  const naturals: number[] = [];
  const fades: (string | null)[] = [];
  const secondsOf = (name: string, part: Part): number | null => spoken.get(partKey(name, part))?.seconds ?? null;
  for (const [position, clip] of clips.entries()) {
    const file = files[position] ?? '';
    const raw = Math.max(0.1, (await duration(clip.path)) - TRIM_S - (clip.lead ?? 0));
    clip.undrawn = await undrawnLead(clip);
    if (clip.undrawn > 0.2) out.log(`"${clip.name}" shows nothing drawn for its first ${clip.undrawn.toFixed(1)} s, so its first drawn frame fills that time.`);
    const fit = fitToBudget({ footage: raw, cardEnd: clip.cardEnd, moments: clip.moments, budget: budgetOf(clip.name) ?? raw, tail: clip.slide ? 0 : PAUSE_S, dull: clip.dull ?? [] });
    if (fit.over > 0.05) out.error(`WARNING: "${clip.name}" is ${fit.over.toFixed(1)} s over its budget of ${budgetOf(clip.name)} s, even sped up as far as allowed.`);
    fits.push(fit);
    naturals.push(raw);
    // Task 33.1: "Meet Margaret" begins with a soft cross-fade from the last frame of the slide before it.
    let fadeFrom: string | null = null;
    if (FADE_IN_SLIDES.includes(clip.name) && position > 0) {
      fadeFrom = join(CLIP_DIR, `fade-${position}.png`);
      await run(FFMPEG, ['-y', '-v', 'error', '-sseof', '-0.2', '-i', files[position - 1] ?? '', '-update', '1', '-frames:v', '1', fadeFrom]);
    }
    fades.push(fadeFrom);
    await encodeClip(clip, file, 0, fit, fadeFrom);
    let length = await duration(file);
    // A slide never changes, so the recording may hold only its first frames. With no narration its last frame
    // is held up to the budget. With narration it is held only as long as the sentences need (slidePad).
    const pad = clip.slide ? slidePad(length, budgetOf(clip.name) ?? 0, secondsOf(clip.name, 'before') ?? secondsOf(clip.name, 'after')) : 0;
    if (pad > 0.05) {
      await encodeClip(clip, file, pad, fit, fadeFrom);
      length = await duration(file);
    }
    pads.push(pad > 0.05 ? pad : 0);
    footage.push(length);
  }
  // Task 33.1: the `after` part of a scene starts when its first key moment shows (in fitted time).
  // Task 35.2: in a live scene it is the moment the answer shows, so the words never talk over the spinner.
  const firstKey = clips.map((clip, position) => {
    const moment = clip.slide ? undefined : answerStart(clip.moments, clip.dull ?? []);
    return moment === undefined ? undefined : fittedTime(fits[position] as Fit, moment);
  });
  // Task 42.1: the Ghost's own lines, where they play in each scene after fitting.
  const ghostLines = clips.map((clip, position) => fitGhostLines(clip.ghost ?? [], (at) => fittedTime(fits[position] as Fit, at), GHOST_VOICE_DELAY_S));
  const plan = planScenes(
    clips.map((clip, position) => ({
      name: clip.name,
      footage: footage[position] ?? 0,
      cardEnd: clip.cardEnd,
      before: secondsOf(clip.name, 'before'),
      after: secondsOf(clip.name, 'after'),
      slide: clip.slide,
      keyStart: firstKey[position],
      voices: (ghostLines[position] ?? []).map(({ start, end, text }) => ({ start, end, text })),
      ...(SLIDE_TIMING[clip.name] ?? {}),
      ...(AFTER_AT[clip.name] === undefined ? {} : { afterAt: AFTER_AT[clip.name] }),
    })),
  );
  for (const [position, scene] of plan.entries()) {
    if (scene.hold > 0.01) await encodeClip(clips[position] as Clip, files[position] ?? '', scene.hold + (pads[position] ?? 0), fits[position] as Fit, fades[position] ?? null);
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
    const movedSpan = (span: Span | null): Span | null => (span === null ? null : { start: span.start + shift, end: span.end + shift });
    const voices = scene.voices.map((voice) => ({ ...voice, start: voice.start + shift, end: voice.end + shift }));
    return { ...scene, start: scene.start + shift, duration: length, speechStart: scene.speechStart + shift, before: movedSpan(scene.before), after: movedSpan(scene.after), narrationStart: moved(scene.narrationStart), narrationEnd: moved(scene.narrationEnd), voices };
  });
  const total = at;

  // The report comes before the video is written, so a run that stops still shows where the audio is missing.
  const seconds1 = (value: number): string => value.toFixed(1);
  const spanText = (span: Span | null): string => (span === null ? 'none' : `${seconds1(span.start)}-${seconds1(span.end)} s`);
  for (const [position, scene] of final.entries()) {
    if (scene.narrationEnd === null) continue;
    const end = scene.start + scene.duration;
    const key = firstKey[position];
    const held = scene.hold > 0.01 ? `, last frame held ${seconds1(scene.hold)} s` : '';
    const outside = [scene.before, scene.after].some((span) => span !== null && (span.start < scene.start || span.end > end));
    const voices = scene.voices.length === 0 ? '' : `, the Ghost says ${scene.voices.map((voice) => spanText(voice)).join(' and ')}`;
    out.log(`  "${scene.name}": before ${spanText(scene.before)}, after ${spanText(scene.after)}${key === undefined ? '' : `, key moment at ${seconds1(scene.start + key)} s`}${voices}, scene ${seconds1(scene.start)}-${seconds1(end)} s${held}${outside ? ' (CUT)' : ''}`);
  }
  const spans = final.flatMap((scene) => [scene.before, scene.after, ...scene.voices]).filter((span): span is Span => span !== null);
  const quiet = longestSilence(spans, total);
  out.log(`Longest stretch with no narration: ${seconds1(quiet.end - quiet.start)} s, from ${spanText(quiet)}. (The planned silence in the opening is the first 1 s.)`);
  const report = lengthReport(final);
  out.log('Final lengths (scene, starts at, audio, raw footage, final length, budget, fastest stretch):');
  for (const [position, scene] of final.entries()) {
    const budget = budgetOf(scene.name);
    const footageLength = scene.duration - scene.hold;
    const heard = PARTS.map((part) => spoken.get(partKey(scene.name, part)));
    const audio = heard.every((each) => each !== undefined) ? SOURCE_LABELS[heard[0]?.source ?? 'mac'] : NARRATION.some((each) => each.scene === scene.name) ? 'NO AUDIO' : 'no line';
    const fit = fits[position] as Fit;
    out.log(
      `  ${scene.name.padEnd(34)} ${scene.duration.toFixed(1).padStart(5)} s  at ${scene.start.toFixed(1).padStart(5)} s  ${audio.padEnd(10)}  (raw ${(naturals[position] ?? 0).toFixed(1)} s, final ${scene.duration.toFixed(1)} s (${footageLength.toFixed(1)} s of footage), budget ${budget ?? '?'} s, fastest ${maxSpeed(fit).toFixed(2)}x${maxSpeed(fit) > maxPlainSpeed(fit) ? ` in the wait, ${maxPlainSpeed(fit).toFixed(2)}x elsewhere` : ''}${scene.hold > 0.01 ? `, held ${scene.hold.toFixed(1)} s for the narration` : ''})`,
    );
  }
  // Task 32.1: the fastest played stretch of each scene, and of the whole video. It must be at most MAX_SPEEDUP.
  // Task 35.2: with --live, a waiting stretch may play at up to DULL_SPEEDUP. Every other stretch stays at MAX_SPEEDUP or slower.
  const fastest = fits.reduce((most, fit) => Math.max(most, maxSpeed(fit)), 1);
  const fastestPlain = fits.reduce((most, fit) => Math.max(most, maxPlainSpeed(fit)), 1);
  out.log(`Maximum speed-up per scene: ${final.map((scene, position) => `${scene.name} ${maxSpeed(fits[position] as Fit).toFixed(2)}x`).join(', ')}. The fastest stretch of the video is ${fastest.toFixed(2)}x${fastest > fastestPlain ? `, a waiting stretch (the most allowed is ${DULL_SPEEDUP}x). Every other stretch is at most ${fastestPlain.toFixed(2)}x` : ''}.`);
  // The real-website scenes are counted apart, for the note about the length.
  const realNames = realSitesFor(true).map((site) => site.scene);
  const realLength = final.filter((scene) => realNames.includes(scene.name)).reduce((sum, scene) => sum + scene.duration, 0);
  out.log(`The video is ${report.total.toFixed(1)} s long${realLength > 0 ? `, ${(report.total - realLength).toFixed(1)} s of it the tour and ${realLength.toFixed(1)} s the real websites` : ''}. The limit is ${MAX_VIDEO_S} s.`);
  if (demo.full) out.log(`This is a ${FULL_NOTE}.`);
  if (report.total > MAX_VIDEO_S && !live) out.log(`The longest scenes are: ${report.longest.map((each) => `"${each.name}" (${each.duration.toFixed(1)} s)`).join(', ')}.`);
  const reasonOf = (name: string): string | undefined => PARTS.map((part) => failed.get(partKey(name, part))).find((reason) => reason !== undefined);
  const check = checkRun({
    scenes: clips.map((clip) => ({ name: clip.name, hasLine: NARRATION.some((each) => each.scene === clip.name), hasAudio: PARTS.every((part) => spoken.has(partKey(clip.name, part))), reason: reasonOf(clip.name) })),
    total: report.total,
    narrate: voiced,
    allowSilent,
    allowLong,
    full: demo.full || demo.opening,
    live,
    longest: report.longest,
    ...(elevenLabs ? { voice: 'ElevenLabs speech', limitMessage: ELEVENLABS_LIMIT_MESSAGE } : {}),
  });
  if (check.stop) return check;

  const list = join(CLIP_DIR, 'list.txt');
  await writeFile(list, files.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join('\n') + '\n');
  const narrated = final.flatMap((scene, position) =>
    PARTS.flatMap((part) => {
      const found = spoken.get(partKey(clips[position]?.name ?? '', part));
      const span = scene[part];
      return found === undefined || span === null ? [] : [{ file: found.file, start: span.start, name: `${scene.name} (${part})`, source: found.source }];
    }),
  );
  // Task 42.1: the Ghost's own voice, in the same mix, where the plan put it.
  for (const [position, scene] of final.entries()) {
    for (const [k, voice] of scene.voices.entries()) {
      const placed = ghostLines[position]?.[k];
      if (placed !== undefined) narrated.push({ file: placed.file, start: voice.start, name: `${scene.name} (the Ghost)`, source: 'ghost' as Spoken['source'] });
    }
  }
  if (narrated.length === 0) {
    await run(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-an', '-c', 'copy', '-movflags', '+faststart', OUTPUT]);
  } else {
    const silent = join(CLIP_DIR, 'all.mp4');
    await run(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-an', '-c', 'copy', silent]);
    const seconds = total.toFixed(3);
    // Every voice is normalised to about -16 LUFS first. The test tone is not: it is made at its own level.
    for (const [k, each] of narrated.entries()) {
      if (each.source === 'tone') continue;
      const loud = join(CLIP_DIR, `voice-${k}.wav`);
      await run(FFMPEG, normaliseArgs(each.file, loud));
      each.file = loud;
    }
    const voices = narrated.map((each, k) => voiceFilter(k + 1, `a${k}`, each.start * 1_000));
    const filter = `${voices.join(';')};${narrated.map((_each, k) => `[a${k}]`).join('')}amix=inputs=${narrated.length}:duration=longest:normalize=0,apad=whole_dur=${seconds}[mix]`;
    await run(FFMPEG, [
      '-y', '-v', 'error', '-i', silent, ...narrated.flatMap((each) => ['-i', each.file]),
      '-filter_complex', filter, '-map', '0:v', '-map', '[mix]',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '1', '-t', seconds, '-movflags', '+faststart', OUTPUT,
    ]);
  }
  // Task 41.1: the poster is a frame of the title slide once the fact and the Ghost's offer have faded in (POSTER_AT_S).
  await run(FFMPEG, ['-y', '-v', 'error', '-ss', POSTER_AT_S.toFixed(2), '-i', OUTPUT, '-frames:v', '1', POSTER]);
  await reportSound(narrated.map((each) => each.source));
  await writeFile(SUBTITLES, srtOf(cuesOf(final, NARRATION)));
  return check;
}

/** Records every scene of the plan in a browser, and gives the clips. The clips are saved in CLIPS_FILE for --reassemble (task 33.1). */
async function recordAll(): Promise<{ clips: Clip[]; dropped: string[] }> {
  await build({ configFile: fromRoot('vite.config.ts'), mode: OPEN_SHADOW_BUILD_MODE, logLevel: 'warn', build: { outDir: EXTENSION_DIR } });
  for (const dir of [RAW_DIR, CLIP_DIR, CARD_DIR, FRAME_DIR]) {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
  }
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
    // Task 42.1: with --live, the Ghost's real voice is kept for the video as it goes by.
    else await context.route(`${GEMINI_ORIGIN}/**`, captureGhostVoice);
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
      else clips.push({ index, name: scene.name, path: recorded.path, cardEnd: recorded.cardEnd, moments: recorded.moments, dull: recorded.dull, slide: scene.slide !== undefined, ghost: recorded.ghost, lead: recorded.lead });
    }
    // Closing the context deletes the temporary profile, and the key in its settings with it.
    await context.close();
    context = null;
    await writeFile(CLIPS_FILE, `${JSON.stringify(clips, null, 2)}\n`);
    return { clips, dropped };
  } finally {
    await context?.close().catch(() => undefined);
    await Promise.all(servers.map((server) => server.close()));
  }
}

/** Task 33.1: the clips of the last recording, for the scenes of this plan. A scene of the plan with no clip is dropped. */
async function loadClips(): Promise<{ clips: Clip[]; dropped: string[] }> {
  const saved = JSON.parse(await readFile(CLIPS_FILE, 'utf8')) as Clip[];
  const clips = saved.filter((clip) => demo.scenes.includes(clip.name));
  const dropped = demo.scenes.filter((name) => !clips.some((clip) => clip.name === name));
  await rm(CLIP_DIR, { recursive: true, force: true });
  await mkdir(CLIP_DIR, { recursive: true });
  out.log(`Joining the ${clips.length} clips of the last recording again, with no new recording.${dropped.length === 0 ? '' : ` No clip for: ${dropped.join(', ')}.`}`);
  return { clips, dropped };
}

async function main(): Promise<void> {
  checkFlags();
  if (checkVoice) {
    await runVoiceCheck();
    return;
  }
  for (const line of budgetLines(demo)) out.log(line);
  if (demo.full) out.log(`This is a ${FULL_NOTE}: every scene and all six real websites, with no length limit. It is written to ${OUTPUT}, so the submission video is not changed.`);
  if (demo.opening) out.log('This records only the opening slides, to check their timing. It is not a video to hand in.');
  const missing = SCENES.filter((scene) => budgetOf(scene.name) === undefined).map((scene) => scene.name);
  if (missing.length > 0) throw new Error(`No time budget for: ${missing.join(', ')}.`);
  await mkdir(WORK_DIR, { recursive: true });
  // The narration script (tools/demo-narration.ts), with each scene's captions.
  await writeFile(NARRATION_FILE, `${JSON.stringify(NARRATION, null, 2)}\n`);
  const { clips, dropped } = demo.reassemble ? await loadClips() : await recordAll();
  const { spoken, failed } = await makeNarration(clips);
  const check = await assemble(clips, spoken, failed);
  if (check.stop) {
    for (const line of check.lines) out.error(line);
    process.exitCode = 1;
    return;
  }
  const { size } = await stat(OUTPUT);
  out.log(`Wrote ${OUTPUT} (${(size / 1_048_576).toFixed(1)} MB) with ${clips.length} scenes${dropped.length === 0 ? '' : `. Dropped: ${dropped.join(', ')}`}.`);
  out.log(`Wrote ${SUBTITLES}. ${spoken.size === 0 ? 'The video has no audio.' : `The video has narration for ${spoken.size} parts.`}`);
  const stills = (await readdir(FRAME_DIR)).filter((file) => file.endsWith('.png')).sort();
  out.log(`Stills of the key moments (${stills.length}) are in ${FRAME_DIR}: ${stills.join(', ')}.`);
  if (realSites) {
    const names = realSitesFor(demo.moreSites).map((site) => site.scene);
    const skipped = skippedScenes(names, clips.map((clip) => clip.name));
    const answerKind = realAnswers ? "The answers are Gemini's own." : noKeyRecordedExamples ? 'The answers are recorded examples grounded in the page, so the no-key review shows the successful story. Run with --live for Gemini\'s own answers.' : 'The answers are the deliberate stand-in\'s ("I can\'t find that on this page."), so these scenes are marked "stand-in answers".';
    out.log(`Real-website scenes: ${names.length - skipped.length} of ${names.length} recorded${skipped.length === 0 ? '' : `. Skipped: ${skipped.join(', ')}`}. ${answerKind}`);
  }
  if (!demo.reassemble && (live || realSites)) {
    out.log(retried.length === 0 ? 'No scene needed a retry.' : `Scenes that needed retries: ${retried.map((each) => `"${each.scene}" (${each.tries} tries)`).join(', ')}.`);
    if (stillFailing.length > 0) out.error(`WARNING: these scenes did not pass their check, so look at them: ${stillFailing.join(', ')}.`);
  }
  // Task 29.1: any warning about missing audio or length comes last, so it is the last thing on the screen.
  for (const line of check.lines) out.error(line);
}

await main().catch((error: unknown) => {
  out.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
