// The time budget of the demo video (task 28.1). tools/record-demo.ts prints this table at the
// start, cuts or speeds up each scene's footage to its budget, and prints the final lengths at the
// end. The budget is its own module so the unit tests can load it. Nothing here runs at import.
import { FULL_NOTE, MAX_VIDEO_S, NARRATION, NARRATION_DELAY_S, PART_GAP_S, SCENE_PAUSE_S, SLIDE_GAP_S } from './demo-narration.ts';
import { SLIDE_TIMING, SLIDES, slideSettled } from './demo-slides.ts';

export interface SceneBudget {
  /** The name of the scene, as in record-demo.ts. */
  readonly scene: string;
  /** The most footage the scene may have, in seconds. */
  readonly seconds: number;
  /** A scene used only by `--submission`, whose no-brand video uses original local pages. */
  readonly submission?: boolean;
  /** A real-website scene (task 28.2), recorded only with --real-sites. */
  readonly real?: boolean;
  /** A real-website scene that is only in the video with --more-sites (task 32.1). */
  readonly extra?: boolean;
  /** A scene that was cut from the submission video to fit 175 s. It is only recorded with --full (task 32.1). */
  readonly cut?: boolean;
}

/** The seconds that stay free for the real-website scenes: task 42.1 has two scenes of about 14 s. */
export const REAL_SITES_S = 28;
/** The narrated video, without the real-website scenes, stays at or under this many seconds. */
export const TOUR_LIMIT_S = MAX_VIDEO_S - REAL_SITES_S;
/** A key moment stays on screen at least this long, at normal speed. */
export const MIN_KEY_MOMENT_S = 3;
/** Task 32.1: no stretch of footage plays faster than this. It was 20, which made waits and typing look like 1.5x speed. */
export const MAX_SPEEDUP = 2;
/** Task 35.2: with --live, a dull stretch (the wait for a real Gemini answer, with the spinner text on show) plays at this speed. Only that stretch: every other stretch stays at MAX_SPEEDUP or slower. */
export const DULL_SPEEDUP = 8;
/** Task 35.2: a waiting stretch shorter than this, in seconds, is not worth speeding up and plays as it is. */
export const MIN_DULL_S = 1;
/** Task 35.2: the answer shows a little before a wait is noticed (the Spotlight is looked for every 0.25 s), so a waiting stretch ends this much sooner, in seconds. The answer then plays at normal speed. */
export const DULL_END_MARGIN_S = 0.3;
/** Task 32.1: after the key moment of every scene, the video holds this long before the next scene (the last frame, or live footage at normal speed). */
export const PAUSE_S = SCENE_PAUSE_S;
/** A title card shows for 1 s, and a narration starts 0.5 s after it (NARRATION_DELAY_S), so a test-page scene has this much before its footage counts. */
export const CARD_INTRO_S = 1.5;
/** A slide has no card, and its narration starts after 0.5 s. */
export const SLIDE_INTRO_S = 0.5;
/** About how long Gemini's voice or the Mac voice needs for one word, in seconds. The Mac voice measured 0.28 to 0.37 (task 33.1), so this is near its low middle for the budget. A slower voice holds the last frame of a scene instead. */
export const SECONDS_PER_WORD = 0.3;

/** About how long the narration of a text is, in seconds. The real length comes from the audio. */
export const narrationEstimate = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length * SECONDS_PER_WORD;

/**
 * The budget of one scene, in seconds (task 32.1): the intro or title time, plus the time to the key moment (as played,
 * which is at most MAX_SPEEDUP times faster than it happened), plus the narration, plus the pause after the key moment.
 */
export const sceneBudget = ({ intro, toKey, narration, pause = PAUSE_S }: { intro: number; toKey: number; narration: number; pause?: number }): number => intro + toKey + narration + pause;

/**
 * One row of the table, before its seconds are worked out. `toKey` is the played seconds from the end of the scene's intro
 * (the title card, or the first 0.5 s of a slide) to its first key moment, where the `after` part starts. The values come from
 * the recording of task 33.1 (the first key moment, as played, minus the intro). `fixed` is a scene whose length is set by the storyboard (the opening).
 */
interface Row {
  readonly scene: string;
  readonly slide?: boolean;
  readonly toKey?: number;
  readonly fixed?: number;
  /** The least the footage can be played in, with no stretch faster than MAX_SPEEDUP, as seen in the recording of task 33.1. */
  readonly atLeast?: number;
  readonly submission?: boolean;
  readonly real?: boolean;
  readonly extra?: boolean;
  readonly cut?: boolean;
}

/** The estimate of the two narration parts of a scene, in seconds. */
const partEstimates = (scene: string): { before: number; after: number } => {
  const line = NARRATION.find((each) => each.scene === scene);
  return { before: narrationEstimate(line?.before ?? ''), after: narrationEstimate(line?.after ?? '') };
};

/**
 * When the `after` part of a scene starts, in seconds from the start of the scene (task 33.1): at the key moment,
 * but not before the `before` part (which starts 0.5 s in) has ended and its gap has passed.
 */
export const afterStartEstimate = (scene: string, slide: boolean, toKey: number): number => {
  const intro = slide ? SLIDE_INTRO_S : CARD_INTRO_S;
  const beforeAt = (slide ? SLIDE_TIMING[scene]?.beforeAt : undefined) ?? NARRATION_DELAY_S;
  return Math.max(beforeAt + partEstimates(scene).before + (slide ? SLIDE_GAP_S : PART_GAP_S), intro + toKey);
};

/** Task 41.1: a slide is recorded until all of its parts have faded in, and half a second more. */
const slideFloor = (scene: string): number => {
  const slide = SLIDES.find((each) => each.scene === scene);
  return slide === undefined ? 0 : slideSettled(slide) + 0.5;
};

const rowOf = (row: Row): SceneBudget => {
  const slide = row.slide === true;
  const intro = slide ? SLIDE_INTRO_S : CARD_INTRO_S;
  const exact =
    row.fixed ??
    Math.max(row.atLeast ?? 0, slide ? slideFloor(row.scene) : 0, sceneBudget({ intro, toKey: afterStartEstimate(row.scene, slide, row.toKey ?? 0) - intro, narration: partEstimates(row.scene).after }));
  // Rounded up to a tenth of a second, so the table stays easy to read.
  return { scene: row.scene, seconds: Math.ceil(exact * 10 - 1e-9) / 10, ...(row.submission === true ? { submission: true } : {}), ...(row.real === true ? { real: true } : {}), ...(row.extra === true ? { extra: true } : {}), ...(row.cut === true ? { cut: true } : {}) };
};

/**
 * Seconds of footage for each scene, in the order of the scenes. Narration may hold a last frame beyond it.
 * Task 41.1: the order is the story of demo/storyboard-v2.html: three slides, Margaret's four jobs (three real websites and one
 * form on our own copy), the fake page, and three closing slides. The other feature scenes are `cut`: only --full records them.
 * The real websites of the story are three, with three more (`extra`) that only --more-sites and --full record.
 * Task 32.1: no stretch plays faster than 2x, so a scene whose footage is long keeps its length (`atLeast`).
 */
export const SCENE_BUDGET: readonly SceneBudget[] = (
  [
    { scene: 'Title', slide: true },
    { scene: 'Then and now', slide: true },
    { scene: 'Meet Margaret', slide: true },
    { scene: 'Real website: gov.uk', toKey: 7.7, real: true },
    { scene: 'The passport form', toKey: 5.2, atLeast: 17.5 },
    { scene: 'Real website: amazon.co.uk', toKey: 4.7, real: true },
    { scene: 'A fake PayPal', toKey: 4 },
    { scene: 'Stuck on a form', toKey: 5.7, atLeast: 17.5, cut: true },
    { scene: 'Always there', toKey: 1.5, cut: true },
    { scene: 'A page error', toKey: 3.3, cut: true },
    { scene: 'Ask the Ghost', toKey: 3.4, cut: true },
    { scene: 'My details', toKey: 3.9, cut: true },
    { scene: 'Ask the Ghost about this', toKey: 2, cut: true },
    { scene: 'Careful with passwords and cards', toKey: 1.6, atLeast: 18.1, cut: true },
    { scene: 'No nagging', toKey: 5, cut: true },
    { scene: 'Warnings', toKey: 0, atLeast: 8.7, cut: true },
    { scene: 'Is this safe?', toKey: 0.4, atLeast: 10.1, cut: true },
    { scene: 'Settings', cut: true },
    { scene: 'Real website: nhs.uk', toKey: 4, real: true, extra: true },
    { scene: 'Real website: bbc.co.uk', toKey: 2.9, real: true, extra: true },
    { scene: 'Real website: ageuk.org.uk', toKey: 3, real: true, extra: true },
    { scene: 'Real website: nationwide.co.uk', toKey: 3, real: true, extra: true },
    { scene: 'Everything it does', slide: true },
    { scene: 'Under the hood', slide: true },
    { scene: 'Built with Kiro', slide: true },
    { scene: 'Closing', slide: true },
    // Task 43.1: original local pages for the no-brand public submission video.
    { scene: 'Government passport service', toKey: 7.7, submission: true },
    { scene: 'Gift shop', toKey: 4.7, submission: true },
    { scene: 'A suspicious message', toKey: 4.2, atLeast: 15, submission: true },
  ] satisfies Row[]
).map(rowOf);

/**
 * Task 33.2: scenes whose `after` part starts a little later than its first key moment, in seconds from the start of the scene.
 * "Careful with passwords and cards" cannot be played faster than 2x, so it lasts 18.5 s, and its `after` part (which tells the
 * whole sequence of the cookie message, the password, and the card) would end with a 4 s silence before the next scene.
 * Starting it 0.7 s later spreads that quiet. It never starts before the `before` part ends, so a slower voice is not changed.
 */
export const AFTER_AT: Readonly<Record<string, number>> = { 'Careful with passwords and cards': 6.4 };

/** Task 33.1: the scenes of the opening, which --opening records alone. Task 41.1: the three slides before Margaret's first job. */
export const OPENING_SCENES: readonly string[] = ['Title', 'Then and now', 'Meet Margaret'];
/** The scenes that must stay in the submission video, whatever else is cut (tasks 32.1 and 41.1). */
export const NEVER_CUT: readonly string[] = ['Title', 'Then and now', 'Meet Margaret', 'The passport form', 'A fake PayPal', 'Everything it does', 'Under the hood', 'Built with Kiro', 'Closing'];
/**
 * The order in which scenes were cut to fit the plan, first to go first (tasks 32.1, 36.1, and 41.1). If a live run of the story
 * was too long, "Real website: nhs.uk" went next (the user agreed on 2026-11-28; task 42.1 moved it to the extra sites).
 */
export const CUT_ORDER: readonly string[] = ['Always there', 'Settings', 'No nagging', 'Ask the Ghost about this', 'My details', 'A page error', 'Ask the Ghost', 'Careful with passwords and cards', 'Warnings', 'Is this safe?', 'Stuck on a form'];
/** The budget table may add up to this many seconds. The limit for the narrated video is MAX_VIDEO_S, and the rest is for narration that runs past its footage. */
export const BUDGET_LIMIT_S = 170;
/** The budget of a scene, or undefined when the table has no row for it. */
export const budgetOf = (scene: string): number | undefined => SCENE_BUDGET.find((each) => each.scene === scene)?.seconds;

/** Task 43.1: the no-brand public-submission cut. Every website in this list is an original local fixture. */
export const SUBMISSION_SCENES: readonly string[] = [
  'Title',
  'Then and now',
  'Meet Margaret',
  'Government passport service',
  'The passport form',
  'Gift shop',
  'A suspicious message',
  'Everything it does',
  'Under the hood',
  'Built with Kiro',
  'Closing',
];

/** What a run records and where it writes (task 32.1). */
export interface DemoPlan {
  /** Task 43.1: an original-pages, no-brand cut for the public hackathon video. */
  readonly submission: boolean;
  /** --full: every scene and all six real websites, with no length limit, written to its own file. */
  readonly full: boolean;
  /** Whether the real-website scenes are recorded. */
  readonly realSites: boolean;
  /** Whether the two extra real websites are recorded. */
  readonly moreSites: boolean;
  /** The names of the scenes of this run, in order. */
  readonly scenes: readonly string[];
  /** Task 33.1: --opening records only the opening slides, to check their timing. It is no video to hand in. */
  readonly opening: boolean;
  /** Task 33.1: --reassemble joins the clips of the last recording again, with no new recording. */
  readonly reassemble: boolean;
  /** The length stop of `checkRun` applies. It does not for a full tour, or for the opening alone. */
  readonly lengthStop: boolean;
  readonly video: string;
  readonly subtitles: string;
  readonly poster: string;
}

/**
 * Works out what a run records from its flags. --full includes --real-sites and --more-sites, and --more-sites
 * includes --real-sites, since an extra website needs the real-website scenes. --live turns the real websites on too.
 */
export function demoPlan(flags: ReadonlySet<string>): DemoPlan {
  const submission = flags.has('--submission');
  const full = flags.has('--full');
  const opening = flags.has('--opening');
  const moreSites = !submission && (full || flags.has('--more-sites'));
  const requestedRealSites = moreSites || flags.has('--real-sites') || flags.has('--live');
  const realSites = !submission && requestedRealSites;
  const scenes = submission
    ? SUBMISSION_SCENES
    : SCENE_BUDGET.filter((each) => each.submission !== true && (each.cut !== true || full) && (each.real !== true || realSites) && (each.extra !== true || moreSites))
      .map((each) => each.scene)
      .filter((name) => !opening || OPENING_SCENES.includes(name));
  const stem = opening ? 'kindly-ghost-demo-opening' : submission ? 'kindly-ghost-submission' : full ? 'kindly-ghost-demo-full' : 'kindly-ghost-demo';
  return { submission, full, realSites: realSites && !opening, moreSites: moreSites && !opening, scenes, opening, reassemble: flags.has('--reassemble'), lengthStop: !full && !opening, video: `${stem}.mp4`, subtitles: `${stem}.srt`, poster: `${stem}-poster.png` };
}

/** The seconds of the rows of a plan, or of the default plan with or without the real websites. */
export const budgetTotal = (withReal: boolean, options: ReadonlySet<string> = new Set(withReal ? ['--real-sites'] : [])): number => {
  const names = demoPlan(options).scenes;
  return SCENE_BUDGET.reduce((sum, each) => sum + (names.includes(each.scene) ? each.seconds : 0), 0);
};

/** The seconds of the scenes that are in the video. A scene that was skipped has no clip, so it adds nothing. */
export const budgetOfScenes = (recorded: readonly string[]): number => SCENE_BUDGET.reduce((sum, each) => sum + (recorded.includes(each.scene) ? each.seconds : 0), 0);

/** The table as lines of text, for the start of a run. */
export function budgetLines(plan: DemoPlan = demoPlan(new Set(['--real-sites']))): string[] {
  const width = Math.max(...SCENE_BUDGET.map((each) => each.scene.length));
  const row = (scene: string, seconds: number, note = ''): string => `  ${scene.padEnd(width)}  ${String(seconds).padStart(4)} s${note}`;
  const note = (each: SceneBudget): string => {
    if (!plan.scenes.includes(each.scene)) return `  (not in this run${each.submission === true ? ': only with --submission' : each.cut === true ? ': cut, only with --full' : each.extra === true ? ': only with --more-sites or --full' : ': only with --real-sites'})`;
    return each.submission === true ? '  (only with --submission)' : each.extra === true ? '  (only with --more-sites or --full)' : each.real === true ? '  (only with --real-sites)' : '';
  };
  return [
    'Time budget (seconds of footage for each scene):',
    ...SCENE_BUDGET.map((each) => row(each.scene, each.seconds, note(each))),
    row('Total', SCENE_BUDGET.reduce((sum, each) => sum + (plan.scenes.includes(each.scene) ? each.seconds : 0), 0), '  (this run)'),
    plan.full
      ? `  This is a ${FULL_NOTE}: every scene, all six real websites, and no length limit.`
      : `  The narrated video may be ${MAX_VIDEO_S} s long. No stretch plays faster than ${MAX_SPEEDUP}x. A scene that is skipped adds nothing.`,
  ];
}

// ---------------------------------------------------------------------------------------------
// The labels.

/** The label of a page on this computer: a fixture, a scam page, a slide-less test page. Task 41.1: it says what the page is. */
export const TEST_PAGE_LABEL = 'Our demo page';

/** The label in the caption area: "Our demo page" for local pages, and "Real website: <host>" for a real site. */
export const siteLabel = (realHost: string | null): string => (realHost === null ? TEST_PAGE_LABEL : `Real website: ${realHost}`);

// ---------------------------------------------------------------------------------------------
// Fitting footage to a budget.

export interface Moment {
  /** In seconds of the footage. */
  readonly from: number;
  readonly to: number;
}

export interface Segment {
  readonly from: number;
  readonly to: number;
  /** 1 plays at normal speed. */
  readonly speed: number;
  /** Task 35.2: a waiting stretch of a live scene, which plays at DULL_SPEEDUP. */
  readonly dull?: true;
}

export interface FitInput {
  /** The length of the footage, in seconds. */
  footage: number;
  /** When the title card ends in the footage. The card plays at normal speed. */
  cardEnd: number;
  /** The key moments, in seconds of the footage. */
  moments: readonly Moment[];
  /** The scene's budget, in seconds. */
  budget: number;
  /** The seconds at the end of the footage that always play at normal speed: the pause after the key moment (task 32.1). Default 0. */
  tail?: number;
  /**
   * Task 35.2: the waiting stretches of a live scene, in seconds of the footage (the spinner text "I'm reading this page").
   * They play at DULL_SPEEDUP, whatever the budget. A key moment and the tail are never part of one. Empty, or missing,
   * for a stand-in run, so no stretch there plays faster than MAX_SPEEDUP.
   */
  dull?: readonly Moment[];
}

export interface Fit {
  segments: Segment[];
  /** The length of the footage after fitting. */
  length: number;
  /** How many seconds are still over the budget, 0 when it fits. */
  over: number;
}

const total = (segments: readonly Segment[]): number => segments.reduce((sum, each) => sum + (each.to - each.from) / each.speed, 0);

/** When a moment of the footage shows after fitting, in seconds of the fitted scene. A moment in a cut part counts as where the cut is. */
export function fittedTime(fit: Fit, at: number): number {
  let played = 0;
  for (const each of fit.segments) {
    if (at <= each.from) break;
    played += (Math.min(at, each.to) - each.from) / each.speed;
  }
  return played;
}

/** The fastest that any stretch of a fit plays, 1 when it all plays at normal speed. */
export const maxSpeed = (fit: Fit): number => fit.segments.reduce((most, each) => Math.max(most, each.speed), 1);

/** Task 35.2: the fastest stretch of a fit that is not a waiting stretch of a live scene. It is at most MAX_SPEEDUP. */
export const maxPlainSpeed = (fit: Fit): number => fit.segments.reduce((most, each) => (each.dull === true ? most : Math.max(most, each.speed)), 1);

/** Task 35.2: waiting stretches joined where they touch, in order, with those shorter than MIN_DULL_S left out. */
export function cleanDull(dull: readonly Moment[]): Moment[] {
  const joined: Moment[] = [];
  for (const each of [...dull].sort((a, b) => a.from - b.from)) {
    const last = joined[joined.length - 1];
    if (last !== undefined && each.from <= last.to) joined[joined.length - 1] = { from: last.from, to: Math.max(last.to, each.to) };
    else joined.push({ from: each.from, to: each.to });
  }
  return joined.filter((each) => each.to - each.from >= MIN_DULL_S);
}

/**
 * Task 35.2: when the answer of a live scene shows, in seconds of the footage. It is the start of the first key moment that is
 * at or after the end of the first waiting stretch, because the narration of the scene starts there, never over the spinner.
 * Without a waiting stretch it is the first key moment. Undefined when there is no key moment.
 */
export function answerStart(moments: readonly Moment[], dull: readonly Moment[]): number | undefined {
  const sorted = [...moments].sort((a, b) => a.from - b.from);
  const wait = cleanDull(dull)[0];
  const after = wait === undefined ? sorted[0] : (sorted.find((each) => each.from >= wait.to - 0.001) ?? sorted[0]);
  return after?.from;
}

/**
 * Fits footage to its budget. Footage inside the budget stays as it is. Otherwise the dull
 * stretches between key moments are sped up (at most MAX_SPEEDUP times, which is 2), then key moments longer
 * than MIN_KEY_MOMENT_S are cut down to it, and a scene with no key moments is cut at the budget.
 * A key moment never plays for less than MIN_KEY_MOMENT_S, or for less than its own length if that is shorter.
 * The last `tail` seconds (the pause after the key moment) always play at normal speed. When the scene cannot
 * fit even then, it stays over its budget (`over`) instead of playing faster than MAX_SPEEDUP.
 * Task 35.2: the waiting stretches in `dull` (a live scene only) play at DULL_SPEEDUP, with or without a need for it, and the
 * rest of the scene is fitted around them with the same 2x cap. With no waiting stretch nothing here changes.
 */
export function fitToBudget({ footage, cardEnd, moments, budget, tail = 0, dull = [] }: FitInput): Fit {
  const waits = cleanDull(dull);
  if (footage <= budget && waits.length === 0) return { segments: [{ from: 0, to: footage, speed: 1 }], length: footage, over: 0 };
  const tailFrom = Math.max(cardEnd, footage - tail);
  const keys: Moment[] = [];
  for (const moment of [...moments].sort((a, b) => a.from - b.from)) {
    const from = Math.max(moment.from, cardEnd);
    const to = Math.min(moment.to, tailFrom);
    if (to <= from) continue;
    const last = keys[keys.length - 1];
    if (last !== undefined && from <= last.to) keys[keys.length - 1] = { from: last.from, to: Math.max(last.to, to) };
    else keys.push({ from, to });
  }
  if (keys.length === 0 && tail === 0 && waits.length === 0) return { segments: [{ from: 0, to: budget, speed: 1 }], length: budget, over: 0 };

  // `speed` is Infinity while the speed of the plain stretches is still to be worked out. A waiting stretch always has DULL_SPEEDUP.
  const build = (keyLimit: number, speed: number): Segment[] => {
    const segments: Segment[] = [];
    let at = 0;
    const gap = (to: number): void => {
      if (at < cardEnd) {
        // The title card plays at normal speed.
        const end = Math.min(to, cardEnd);
        if (end - at > 0.04) segments.push({ from: at, to: end, speed: 1 });
        at = end;
      }
      // A waiting stretch inside this gap plays at DULL_SPEEDUP. The rest of the gap plays at `speed`.
      let cursor = at;
      for (const wait of waits) {
        const from = Math.max(wait.from, cursor);
        const end = Math.min(wait.to, to, tailFrom);
        if (end - from <= 0.04) continue;
        if (from - cursor > 0.04) segments.push({ from: cursor, to: from, speed });
        segments.push({ from, to: end, speed: DULL_SPEEDUP, dull: true });
        cursor = end;
      }
      if (to - cursor > 0.04) segments.push({ from: cursor, to, speed });
    };
    for (const key of keys) {
      gap(key.from);
      const end = Math.min(key.to, key.from + keyLimit);
      segments.push({ from: key.from, to: end, speed: 1 });
      at = key.to;
    }
    gap(tailFrom);
    if (footage - tailFrom > 0.04) segments.push({ from: tailFrom, to: footage, speed: 1 });
    at = footage;
    return segments;
  };
  // First try: keep every key moment whole, and speed up what is between.
  for (const keyLimit of [Number.POSITIVE_INFINITY, MIN_KEY_MOMENT_S]) {
    const parts = build(keyLimit, Number.POSITIVE_INFINITY);
    // Key moments, the card, the tail, and the waiting stretches have their speed already. The plain stretches share what is left.
    const fixed = total(parts.filter((each) => each.speed !== Number.POSITIVE_INFINITY));
    const plain = parts.filter((each) => each.speed === Number.POSITIVE_INFINITY).reduce((sum, each) => sum + each.to - each.from, 0);
    const room = budget - fixed;
    const speed = room > 0 ? Math.max(1, plain / room) : Number.POSITIVE_INFINITY;
    if (speed <= MAX_SPEEDUP) {
      const segments = build(keyLimit, speed);
      return { segments, length: total(segments), over: Math.max(0, total(segments) - budget - 0.05) };
    }
  }
  const segments = build(MIN_KEY_MOMENT_S, MAX_SPEEDUP);
  return { segments, length: total(segments), over: Math.max(0, total(segments) - budget) };
}
