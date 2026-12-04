// The slides of the demo video (tasks 28.1, 33.1, and 41.1). tools/record-demo.ts plays each one as a local HTML page in
// the calm dark-blue style of the title cards, with the committed Ghost sprites (src/ui/sprites/) and large plain text.
// Task 41.1: the slides follow demo/storyboard-v2.html. Task 42.1: they tell a story instead of listing points: who Kindly
// Ghost is for, the old idea it brings back, Margaret's wedding, everything it does, the tech under the hood, how Kiro built
// it, and the end of her story. Each slide is a drawing whose parts fade in as the narration reaches them. A slide has no script, and its only motion is a slow fade. Nothing here runs at import, so the
// unit tests can load it.
import { GHOST_SPRITES, type GhostState } from '../src/ui/sprites/index.ts';
import type { SpriteNode } from '../src/ui/ghost-sprite.ts';
import { DISMISS_COOLDOWN_MS } from '../src/shared/constants.ts';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { BUTTON_LABELS, OFFER_MESSAGE } from '../src/ui/text.ts';
import { NARRATION, NARRATION_DELAY_S, SLIDE_GAP_S, type Part } from './demo-narration.ts';

/** The drawing of a slide. Each has its own markup below (LAYOUTS). */
export type SlideLayout = 'title' | 'then-now' | 'margaret' | 'features' | 'tech' | 'kiro' | 'closing';

export interface Slide {
  /** The name of the scene, as in tools/demo-budget.ts and demo/narration.json. */
  readonly scene: string;
  /** The id of a caption in tools/demo-captions.ts. Task 41.1: the story slides have none, because their own words are on screen. */
  readonly captionId?: string;
  /** The page title of the slide, and its heading where the drawing has one. */
  readonly title: string;
  readonly layout: SlideLayout;
  /** The words of the parts that fade in, in the order they show. The checks read them. */
  readonly lines: readonly string[];
  /** When each line fades in, in seconds from the start of the slide (cueTimes). */
  readonly lineAt: readonly number[];
  /** Task 42.1: the items under each line, for the slides that group things ("Everything it does", "Under the hood"). */
  readonly items?: readonly (readonly string[])[];
}

/**
 * Task 41.1: the opening of the video. The title slide starts with 1 s of calm before its first words, and the next slides
 * begin with a soft cross-fade of `fade` seconds from the last frame of the scene before.
 */
export const OPENING = {
  titleSpeechAt: 1,
  fade: 0.8,
} as const;

/** The timing of a slide's narration (task 33.1), in seconds from the start of the slide. See planScenes() in tools/demo-narration.ts. */
export interface SlideTiming {
  readonly beforeAt: number;
  readonly afterAt?: number;
  readonly gap?: number;
  readonly minDuration?: number;
  readonly tail?: number;
}

/** The slides with their own timing. The others start their narration 0.5 s in, and say their second part 0.8 s after the first. */
export const SLIDE_TIMING: Readonly<Record<string, SlideTiming>> = {
  Title: { beforeAt: OPENING.titleSpeechAt },
};

/** The slides that begin with a soft cross-fade from the last frame of the scene before. */
export const FADE_IN_SLIDES: readonly string[] = ['Then and now', 'Meet Margaret', 'Everything it does', 'Under the hood', 'Built with Kiro', 'Closing'];

/** About how long a calm voice needs for one word on a slide, in seconds. It is a little slower than the budget's 0.3 (tools/demo-budget.ts), so a line shows a moment before its words, never long after. */
export const SLIDE_WORD_S = 0.35;
/** A line of a slide fades in when this part of the narration reaches this place: 0 is its first word, and 1 is its end. */
export type LineCue = readonly [part: Part, at: number];

/**
 * Task 33.2: when each line of a slide fades in, in seconds from the start of the slide, so the lines come in step with the
 * narration. The times are an estimate from the number of words (SLIDE_WORD_S), because the slide is recorded before the voice
 * is made. The `before` part starts at the slide's `beforeAt` (NARRATION_DELAY_S unless SLIDE_TIMING says), and the `after` part
 * SLIDE_GAP_S after it.
 */
export function cueTimes(scene: string, cues: readonly LineCue[]): number[] {
  const line = NARRATION.find((each) => each.scene === scene);
  const length = (text: string | undefined): number => (text ?? '').trim().split(/\s+/).filter(Boolean).length * SLIDE_WORD_S;
  const beforeAt = SLIDE_TIMING[scene]?.beforeAt ?? NARRATION_DELAY_S;
  const beforeLength = length(line?.before);
  const afterAt = beforeAt + beforeLength + SLIDE_GAP_S;
  return cues.map(([part, at]) => Math.round((part === 'before' ? beforeAt + at * beforeLength : afterAt + at * length(line?.after)) * 10) / 10);
}

/** Task 41.1: the fact on the title slide, and where it comes from (World Health Organization, "Disability" fact sheet: an estimated 1.3 billion people, 16%). */
export const WHO_FACT = '1 in 6 people in the world live with a disability.';
export const WHO_SOURCE = 'Source: public health data';
/** What the old helper kept saying, on the "Then" side. */
export const NEED_HELP = 'Need help?';
/** Task 42.1: the invitation that starts Margaret's story. */
export const INVITATION: readonly string[] = ["You're invited", 'Sofia and Tom are getting married', 'Seville, Spain'];
/**
 * Task 42.1: everything Kindly Ghost does, in four groups, from the README and the settings. Each claim is a feature of the
 * extension today. The numbers come from its own settings and limits.
 */
export const FEATURE_GROUPS: readonly { readonly name: string; readonly items: readonly string[] }[] = [
  {
    name: "Help when you're stuck",
    items: [
      'Offers help after a long pause, 3 quick clicks, the same error twice, or a form left half done',
      'Shows each step with a spotlight',
      "Says what a page's error means",
      'Adds a safety note near password and card boxes',
    ],
  },
  {
    name: 'Ask, talk, and listen',
    items: ['Ask the Ghost by typing', 'Talk to the Ghost out loud', 'Reads its words out loud', 'Explains words you select', 'Shows saved details for you to copy'],
  },
  {
    name: 'Stay safe',
    items: [
      'Warns about fake addresses and fake sign-in pages',
      'Spots fake computer alerts and rushed payment requests',
      '"Is this safe?" checks a page or an email',
      'Ask someone you trust by text or email',
    ],
  },
  {
    name: 'You stay in charge',
    items: [
      'Never clicks or types for you',
      `At most ${DEFAULT_SETTINGS.offerBudget} offers an hour, never while you type`,
      `Quiet for ${Math.round(DISMISS_COOLDOWN_MS / 60_000)} minutes after "${BUTTON_LABELS.dismiss}", or with Quiet mode`,
      'Ask with the corner button, toolbar, or Alt+Shift+H',
      'Family set-up for text size, voice, and trusted websites',
      'Its helper runs on your computer by default',
    ],
  },
];
/** Task 43.3: the one technical architecture diagram in the video. It shows the trigger, prompt, model call, validation, and the UI output. */
export const TECH_PARTS: readonly { readonly name: string; readonly items: readonly string[] }[] = [
  { name: '1. Manifest V3 extension', items: ['Content script in the tab', 'Signals: pause, clicks, errors, form left half done', 'Builds a redacted Page Outline', 'Never reads what you type'] },
  { name: '2. Service worker + Governor', items: ['Quiet mode and hourly limit', 'No offer while you type', 'Cooldown after No, thanks', 'Decides whether to interrupt'] },
  { name: '3. Prompt + LLM call', items: ['Fixed safety rules', 'Page Outline JSON and question', 'Structured JSON answer schema', 'On-device model or chosen online LLM'] },
  { name: '4. Validate + ground', items: ['Schema and plain-word checks', 'Quote must be on the page', 'Selector must match one control', 'Otherwise use a safe fallback'] },
  { name: '5. Ghost UI', items: ['Protected bubble and Spotlight', 'Plain words and read aloud', 'Scam warning or text to someone trusted', 'Never clicks or types for you'] },
  { name: '6. Tests', items: ['Property tests for the limits', 'Browser and accessibility tests', 'Recorded stuck sessions replayed'] },
];
export const TECH_STACK: readonly string[] = [
  'Manifest V3',
  'Content script',
  'Service worker',
  'Offscreen page',
  'Typed code',
  'LLM API',
  'Property tests',
  'Accessibility tests',
];
/**
 * Task 41.1: the numbers on the slide "Built with Kiro". tests/unit/demo-budget.test.ts counts them again in
 * .kiro/specs/kindly-ghost/, .kiro/hooks/, and tests/property/, so the slide fails a test when they change.
 */
export const KIRO_NUMBERS = { requirements: 16, criteria: 206, properties: 18, tasks: 43, hooks: 3, testedProperties: 13 } as const;

export const SLIDES: readonly Slide[] = [
  // The first slide, the first frame, and the poster: the name, the Ghost pointing at a button on a page from the first frame,
  // the fact as "disability" is said, and the Ghost's own offer as the Ghost is named.
  {
    scene: 'Title',
    title: 'Kindly Ghost',
    layout: 'title',
    lines: [WHO_FACT, OFFER_MESSAGE],
    lineAt: cueTimes('Title', [['before', 0.35], ['after', 0]]),
  },
  // The old helper's bubbles pile up while it is named. Then one calm offer shows on the "Now" side, as "it waits" is said.
  {
    scene: 'Then and now',
    title: 'Then and now',
    layout: 'then-now',
    lines: [NEED_HELP, NEED_HELP, NEED_HELP, NEED_HELP, NEED_HELP, 'It popped up all the time.', OFFER_MESSAGE, 'It waits until you need it.'],
    lineAt: cueTimes('Then and now', [['before', 0.4], ['before', 0.55], ['before', 0.7], ['before', 0.85], ['before', 1], ['after', 0], ['after', 0.6], ['after', 0.8]]),
  },
  // The invitation as the wedding in Spain is told, then the passport and the present as she needs them, then Anna.
  {
    scene: 'Meet Margaret',
    title: 'Meet Margaret',
    layout: 'margaret',
    lines: [...INVITATION, 'Passport', 'Present', 'Set up by her daughter, Anna'],
    lineAt: cueTimes('Meet Margaret', [['before', 0.3], ['before', 0.55], ['before', 0.8], ['after', 0.15], ['after', 0.35], ['after', 0.75]]),
  },
  // Task 42.3: this is a moving feature montage, not a static list. One large panel appears every few seconds while the narrator names it.
  {
    scene: 'Everything it does',
    title: 'More ways the Ghost can help',
    layout: 'features',
    lines: FEATURE_GROUPS.map((group) => group.name),
    items: FEATURE_GROUPS.map((group) => group.items),
    lineAt: [0.5, 2.7, 5.4, 8.1],
  },
  // Task 43.3: the full technical architecture: page signals, governor, prompt and LLM call, validation, Ghost UI, and tests.
  {
    scene: 'Under the hood',
    title: 'From page signal to safe help',
    layout: 'tech',
    lines: [...TECH_PARTS.map((part) => part.name), 'Built with'],
    items: [...TECH_PARTS.map((part) => part.items), TECH_STACK],
    lineAt: cueTimes('Under the hood', [['before', 0.05], ['before', 0.45], ['after', 0.05], ['after', 0.3], ['after', 0.55], ['after', 0.75], ['after', 0.95]]),
  },
  // For the judges: the Kiro words and numbers. The note about the made-up answer comes in as it is told.
  {
    scene: 'Built with Kiro',
    title: 'Built with Kiro',
    layout: 'kiro',
    lines: [
      `Spec: ${KIRO_NUMBERS.requirements} requirements, ${KIRO_NUMBERS.criteria} acceptance criteria, ${KIRO_NUMBERS.properties} correctness properties, and ${KIRO_NUMBERS.tasks} tasks`,
      'Steering: plain language, always on, and an accessibility checklist',
      `Hooks: ${KIRO_NUMBERS.hooks} of them, for tests when we save, an accessibility scan, and a sprite rebuild`,
      'MCP: browser replay of recorded stuck sessions',
      `Tests: over 2,000, with property tests for ${KIRO_NUMBERS.testedProperties} properties`,
      'From real use: an online AI made up an answer on a passport page. Now every answer must quote the page.',
    ],
    lineAt: cueTimes('Built with Kiro', [['before', 0.3], ['after', 0], ['after', 0.25], ['after', 0.38], ['after', 0.46], ['after', 0.55]]),
  },
  // The end of her story: the passport and the present ready by the invitation, then the name and the line.
  {
    scene: 'Closing',
    title: 'Kindly Ghost',
    layout: 'closing',
    lines: ['Ready for the wedding', 'Help that waits until you need it.', 'Open source. Built with Kiro.'],
    lineAt: cueTimes('Closing', [['before', 0.2], ['after', 0], ['after', 0.7]]),
  },
];

/** Task 41.1: the poster is a frame of the title slide once everything on it has faded in. */
export const POSTER_AT_S = Math.max(...(SLIDES[0]?.lineAt ?? [3])) + 1.2;

/** The moment the last part of a slide has fully faded in, in seconds from its start. */
export const slideSettled = (slide: Slide): number => Math.max(0, ...slide.lineAt) + 1;

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char);

/** Turns one sprite node into SVG markup. Sprites hold only shapes and plain colors, no text. */
function markup([tag, attributes, children = []]: SpriteNode): string {
  const attrs = Object.entries(attributes).map(([name, value]) => ` ${name}="${escapeHtml(value)}"`).join('');
  return children.length === 0 ? `<${tag}${attrs}/>` : `<${tag}${attrs}>${children.map(markup).join('')}</${tag}>`;
}

/** The still frame of a Ghost state, from the committed sprite data, at `size` pixels. */
export function ghostMarkup(state: GhostState = 'idle', size = 300): string {
  return markup(GHOST_SPRITES[state].still).replace('width="160" height="160"', `width="${size}" height="${size}"`);
}

/** A line such as "Watcher: notices ..." as its name and the rest, with a capital letter. */
function named(line: string): { name: string; rest: string } {
  const at = line.indexOf(': ');
  const rest = at < 0 ? line : line.slice(at + 2);
  return { name: at < 0 ? '' : line.slice(0, at), rest: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

type LineParts = { cls: (index: number, name?: string) => string; text: (index: number) => string };

/** A list of items, each in its own <li>. */
const listOf = (items: readonly string[] | undefined): string => (items ?? []).map((item) => `<li>${escapeHtml(item)}</li>`).join('');

/** The markup of each drawing. `cls(i)` gives line i its fade, and `text(i)` its words. */
const LAYOUTS: Readonly<Record<SlideLayout, (slide: Slide, part: LineParts) => string>> = {
  title: (slide, { cls, text }) => `
<h1 class="brand">${escapeHtml(slide.title)}</h1>
<p ${cls(0, 'fact')}>${text(0)}<span class="source">${escapeHtml(WHO_SOURCE)}</span></p>
<div class="page" aria-hidden="true">
  <span class="bar"></span><span class="ln l1"></span><span class="ln l2"></span><span class="ln l3"></span>
  <span class="label">Full name</span><span class="field"></span>
  <span class="button">Continue</span>
  <span ${cls(1, 'ring')}></span>
</div>
<p ${cls(1, 'bubble')}>${text(1)}</p>
<div class="ghost" aria-hidden="true">${ghostMarkup('point-left', 230)}</div>`,
  // Task 42.1: no list on the "Now" side. A calm page, the small Ghost in its corner, and one offer.
  'then-now': (_slide, { cls, text }) => `
<section class="col then"><h2>Then</h2>
  <div class="desk">${[0, 1, 2, 3, 4].map((index) => `<p ${cls(index, `nag n${index}`)}>${text(index)}</p>`).join('')}</div>
  <p ${cls(5, 'foot')}>${text(5)}</p>
</section>
<section class="col now"><h2>Now</h2>
  <div class="calm"><span class="bar"></span><span class="ln l1"></span><span class="ln l2"></span><span class="ln l3"></span>
    <p ${cls(6, 'offer')}>${text(6)}</p>
    <div class="ghost" aria-hidden="true">${ghostMarkup('idle', 96)}</div>
  </div>
  <p ${cls(7, 'foot')}>${text(7)}</p>
</section>`,
  // Task 42.1: her story as pictures: the invitation, the passport, and the present.
  margaret: (_slide, { cls, text }) => `
<div class="invite">
  <p ${cls(0, 'invited')}>${text(0)}</p>
  <p ${cls(1, 'couple')}>${text(1)}</p>
  <p ${cls(2, 'place')}>${text(2)}</p>
</div>
<div ${cls(3, 'passport')}><span class="crest"></span><span class="word">${text(3)}</span></div>
<div ${cls(4, 'present')}><span class="lid"></span><span class="box"></span><span class="ribbon"></span><span class="tag">${text(4)}</span></div>
<div class="ghost" aria-hidden="true">${ghostMarkup('wave', 200)}</div>
<p ${cls(5, 'anna')}>${text(5)}</p>`,
  features: (slide, { cls, text }) => `
<h1 class="title">${escapeHtml(slide.title)}</h1>
<div class="groups">${slide.lines.map((_line, index) => `<section ${cls(index, 'group')}><h2>${text(index)}</h2><ul>${listOf(slide.items?.[index])}</ul></section>`).join('')}</div>`,
  tech: (slide, { cls, text }) => `
<h1 class="title">${escapeHtml(slide.title)}</h1>
<div class="tech-flow">${[0, 1, 2, 3, 4, 5].map((index) => `<section ${cls(index, 'tech-node')}><h2>${text(index)}</h2><ul>${listOf(slide.items?.[index])}</ul></section>`).join('')}</div>
<section ${cls(6, 'tech-stack')}><h2>${text(6)}</h2><ul>${listOf(slide.items?.[6])}</ul></section>`,
  kiro: (slide, { cls }) => {
    const tiles = [0, 1, 2, 3, 4].map((index) => {
      const { name, rest } = named(slide.lines[index] ?? '');
      return `<li ${cls(index)}><b>${escapeHtml(name)}</b><span>${escapeHtml(rest)}</span></li>`;
    });
    const real = named(slide.lines[5] ?? '');
    return `
<h1 class="title">${escapeHtml(slide.title)}</h1>
<ul class="tiles">${tiles.join('')}</ul>
<p ${cls(5, 'real')}><b>${escapeHtml(real.name)}</b> ${escapeHtml(real.rest)}</p>`;
  },
  // Task 42.1: the end of her story, with no list: the passport and the present are ready by the invitation.
  closing: (slide, { cls, text }) => `
<div class="invite small-invite">
  <p class="invited">${escapeHtml(INVITATION[0] ?? '')}</p>
  <p class="couple">${escapeHtml(INVITATION[1] ?? '')}</p>
  <p class="place">${escapeHtml(INVITATION[2] ?? '')}</p>
</div>
<div class="passport done"><span class="crest"></span><span class="word">Passport</span></div>
<div class="present done"><span class="lid"></span><span class="box"></span><span class="ribbon"></span></div>
<p ${cls(0, 'ready')}>${text(0)}</p>
<div class="end">
  <div class="ghost" aria-hidden="true">${ghostMarkup('wave', 200)}</div>
  <h1>${escapeHtml(slide.title)}</h1>
  <p ${cls(1, 'line')}>${text(1)}</p>
  <p ${cls(2, 'small')}>${text(2)}</p>
</div>`,
};

/** The invitation, the passport, and the present, on Margaret's slide and on the last one. */
const STORY_STYLE = `
  .invite { position: absolute; left: 90px; top: 90px; width: 560px; height: 520px; box-sizing: border-box; padding: 64px 40px; border: 6px double #c9a227; border-radius: 10px;
    background: #fffdf3; color: #2a2a2a; text-align: center; box-shadow: 0 16px 40px rgb(0 0 0 / 0.35); }
  .invited { margin: 0 0 44px; font-family: "Snell Roundhand", "Apple Chancery", "Bradley Hand", cursive; font-size: 66px; color: #8a6d12; }
  .couple { margin: 0 0 30px; font-family: Georgia, "Times New Roman", serif; font-size: 38px; line-height: 1.3; }
  .place { margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 34px; color: #5a4a1a; }
  .passport { position: absolute; left: 720px; top: 100px; width: 170px; height: 230px; border-radius: 12px; background: #5b1a2e; color: #e8d9a8; }
  .passport .crest { position: absolute; left: 51px; top: 46px; width: 60px; height: 60px; border: 4px solid #e8d9a8; border-radius: 50%; }
  .passport .word { position: absolute; left: 0; right: 0; top: 150px; font-size: 26px; font-weight: bold; text-align: center; }
  .present { position: absolute; left: 950px; top: 120px; width: 200px; height: 230px; }
  .present .box { position: absolute; left: 10px; top: 60px; width: 180px; height: 130px; border-radius: 8px; background: #2f8f6b; }
  .present .lid { position: absolute; left: 0; top: 34px; width: 200px; height: 36px; border-radius: 8px; background: #3aa57c; z-index: 1; }
  .present .ribbon { position: absolute; left: 88px; top: 34px; width: 24px; height: 156px; background: #f4c84a; z-index: 2; }
  .present .tag { position: absolute; left: 0; right: 0; top: 200px; font-size: 26px; font-weight: bold; text-align: center; }`;

/** The style of each drawing, at the video's size of 1280 by 720 pixels. No rule turns, grows, shakes, or flashes anything. */
const LAYOUT_STYLES: Readonly<Record<SlideLayout, string>> = {
  title: `
  .brand { position: absolute; left: 90px; top: 100px; width: 470px; margin: 0; font-size: 96px; font-weight: bold; line-height: 1.05; }
  .fact { position: absolute; left: 90px; top: 350px; width: 470px; margin: 0; font-size: 36px; line-height: 1.3; }
  .source { display: block; margin-top: 14px; font-size: 22px; color: #d5d9ea; }
  .page { position: absolute; left: 600px; top: 110px; width: 330px; height: 460px; border-radius: 18px; background: #fff; }
  .page span { position: absolute; display: block; }
  .bar { left: 0; top: 0; width: 100%; height: 54px; border-radius: 18px 18px 0 0; background: #d5d9ea; }
  .ln { left: 30px; height: 14px; border-radius: 7px; background: #e3e6f0; }
  .l1 { top: 86px; width: 270px; } .l2 { top: 116px; width: 200px; } .l3 { top: 146px; width: 236px; }
  .label { left: 30px; top: 200px; color: #17213d; font-size: 24px; font-weight: bold; }
  .field { left: 30px; top: 240px; width: 264px; height: 50px; box-sizing: border-box; border: 3px solid #6b7285; border-radius: 6px; }
  .button { left: 30px; top: 340px; width: 170px; height: 56px; border-radius: 6px; background: #00703c; color: #fff; font-size: 26px; font-weight: bold; line-height: 56px; text-align: center; }
  .ring { left: 16px; top: 326px; width: 198px; height: 84px; box-sizing: border-box; border: 5px solid #2f6bff; border-radius: 14px; box-shadow: 0 0 24px 6px rgb(47 107 255 / 0.55); }
  .bubble { position: absolute; left: 950px; top: 96px; width: 280px; margin: 0; padding: 18px 20px; box-sizing: border-box; border: 3px solid #3f4466; border-radius: 18px;
    background: #fff; color: #17213d; font-size: 26px; line-height: 1.35; }
  .ghost { position: absolute; left: 975px; top: 340px; }`,
  'then-now': `
  .col { position: absolute; top: 50px; width: 560px; height: 620px; box-sizing: border-box; padding: 28px 32px; border-radius: 22px; }
  .then { left: 60px; background: #2a3554; }
  .now { left: 660px; background: #1c3f86; }
  h2 { margin: 0; font-size: 52px; }
  .desk, .calm { position: absolute; left: 32px; top: 120px; width: 496px; height: 340px; border-radius: 14px; }
  .desk { background: #c9cdd8; }
  .nag { position: absolute; margin: 0; padding: 12px 20px; border: 3px solid #6b7285; border-radius: 16px; background: #eef0f4; color: #3a3f4f; font-size: 26px; }
  .n0 { left: 24px; top: 22px; } .n1 { left: 230px; top: 70px; } .n2 { left: 60px; top: 140px; } .n3 { left: 270px; top: 190px; } .n4 { left: 120px; top: 255px; }
  .calm { background: #fff; }
  .calm span { position: absolute; display: block; }
  .calm .bar { left: 0; top: 0; width: 100%; height: 40px; border-radius: 14px 14px 0 0; background: #d5d9ea; }
  .calm .ln { left: 28px; height: 14px; border-radius: 7px; background: #e3e6f0; }
  .calm .l1 { top: 70px; width: 300px; } .calm .l2 { top: 100px; width: 230px; } .calm .l3 { top: 130px; width: 270px; }
  .offer { position: absolute; left: 130px; top: 160px; width: 250px; margin: 0; padding: 12px 14px; box-sizing: border-box; border: 3px solid #3f4466; border-radius: 14px;
    background: #fff; color: #17213d; font-size: 21px; line-height: 1.3; }
  .calm .ghost { position: absolute; right: 10px; bottom: 4px; }
  .foot { position: absolute; left: 32px; bottom: 50px; margin: 0; font-size: 32px; color: #e3e6f0; }`,
  margaret: `${STORY_STYLE}
  .ghost { position: absolute; left: 760px; top: 400px; }
  .anna { position: absolute; left: 960px; top: 450px; width: 270px; margin: 0; font-size: 30px; line-height: 1.3; color: #e3e6f0; }`,
  features: `
  .title { position: absolute; left: 60px; top: 26px; margin: 0; font-size: 52px; }
  .groups { position: absolute; left: 60px; top: 108px; width: 1160px; height: 560px; display: grid; grid-template-columns: repeat(2, 1fr); grid-template-rows: repeat(2, 1fr); gap: 18px; }
  .group { position: relative; box-sizing: border-box; padding: 18px 22px 16px 36px; border-radius: 16px; border-left: 12px solid #c3cbf6; background: #fff; color: #17213d; }
  .group:nth-child(2) { border-left-color: #5c92e7; } .group:nth-child(3) { border-left-color: #2f8f6b; } .group:nth-child(4) { border-left-color: #c9a227; }
  .group h2 { margin: 0 0 10px; font-size: 29px; line-height: 1.15; color: #14306b; }
  .group ul { margin: 0; padding-left: 21px; }
  .group li { margin: 0 0 7px; font-size: 18px; line-height: 1.25; }`,
  tech: `
  .title { position: absolute; left: 60px; top: 30px; margin: 0; font-size: 52px; }
  .tech-flow { position: absolute; left: 60px; top: 122px; width: 1160px; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 20px; }
  .tech-node { position: relative; box-sizing: border-box; min-height: 302px; padding: 14px 12px; border-top: 9px solid #c3cbf6; border-radius: 14px; background: #fff; color: #17213d; }
  .tech-node:nth-child(2) { border-top-color: #5c92e7; } .tech-node:nth-child(3) { border-top-color: #c9a227; } .tech-node:nth-child(4) { border-top-color: #2f8f6b; } .tech-node:nth-child(5) { border-top-color: #8b5bb3; } .tech-node:nth-child(6) { border-top-color: #d96565; }
  .tech-node:not(:last-child)::after { content: ""; position: absolute; right: -17px; top: 132px; border-top: 9px solid transparent; border-bottom: 9px solid transparent; border-left: 13px solid #c3cbf6; }
  .tech-node h2 { margin: 0 0 9px; font-size: 19px; line-height: 1.12; color: #14306b; }
  .tech-node ul { margin: 0; padding-left: 16px; }
  .tech-node li { margin: 0 0 7px; font-size: 14px; line-height: 1.22; }
  .tech-stack { position: absolute; left: 60px; top: 482px; width: 1160px; box-sizing: border-box; padding: 14px 18px; border-radius: 16px; background: #fff3c4; color: #17213d; }
  .tech-stack h2 { margin: 0 0 9px; font-size: 23px; }
  .tech-stack ul { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 7px; }
  .tech-stack li { padding: 5px 10px; border: 2px solid #c9a227; border-radius: 999px; background: #fff; font-size: 16px; }`,
  kiro: `
  .title { position: absolute; left: 60px; top: 36px; margin: 0; font-size: 64px; }
  .tiles { position: absolute; left: 60px; top: 150px; width: 1160px; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(5, 1fr); gap: 26px; }
  .tiles li { min-height: 280px; box-sizing: border-box; padding: 20px 18px; border-radius: 16px; background: #fff; color: #17213d; }
  .tiles b { display: block; margin-bottom: 10px; font-size: 32px; }
  .tiles span { display: block; font-size: 23px; line-height: 1.35; }
  .real { position: absolute; left: 60px; top: 480px; width: 1160px; margin: 0; box-sizing: border-box; padding: 22px 26px; border-radius: 16px; background: #fff3c4; color: #17213d;
    font-size: 28px; line-height: 1.4; }
  .real b { margin-right: 10px; }`,
  closing: `${STORY_STYLE}
  .small-invite { left: 80px; top: 120px; width: 430px; height: 400px; padding: 44px 30px; }
  .small-invite .invited { margin-bottom: 30px; font-size: 50px; }
  .small-invite .couple { font-size: 29px; }
  .small-invite .place { font-size: 27px; }
  .passport.done { left: 540px; top: 130px; }
  .present.done { left: 530px; top: 370px; }
  .ready { position: absolute; left: 80px; top: 560px; width: 650px; margin: 0; font-size: 36px; font-weight: bold; text-align: center; color: #f4c84a; }
  .end { position: absolute; left: 800px; top: 80px; width: 420px; text-align: center; }
  .end .ghost svg { display: block; margin: 0 auto; }
  .end h1 { margin: 14px 0 0; font-size: 64px; }
  .line { margin: 12px 0 0; font-size: 32px; line-height: 1.3; }
  .small { margin: 20px 0 0; font-size: 24px; color: #d5d9ea; }`,
};

/** The page of one slide. It has no scripts, and its only motion is a slow fade of each part at its time. */
export function slideHtml(slide: Slide): string {
  const part: LineParts = {
    cls: (index, name = '') => {
      const at = slide.lineAt[index];
      const names = `${name === '' ? '' : `${name} `}late`;
      return at === undefined ? `class="${name}"` : `class="${names}" style="animation-delay: ${at}s"`;
    },
    text: (index) => escapeHtml(slide.lines[index] ?? ''),
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(slide.title)}</title>
<style>
  html, body { margin: 0; width: 1280px; height: 720px; overflow: hidden; }
  body { position: relative; background: #14306b; color: #fff; font-family: "Helvetica Neue", Arial, sans-serif; }
  /* Slow fades only, never flashing or shaking (tasks 33.1 and 41.1). */
  .late { opacity: 0; animation: fade-in 1s ease-in-out forwards; }
  @keyframes fade-in { to { opacity: 1; } }${LAYOUT_STYLES[slide.layout]}
</style></head>
<body>${LAYOUTS[slide.layout](slide, part)}
</body></html>
`;
}
