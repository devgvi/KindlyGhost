// The real-website scenes of the demo video (task 28.2): which sites, the recorded example answers for no-key review,
// the deliberate empty stand-in for an explicit `--stand-in` test, the consent-banner helper, and the plain messages about
// a skipped scene. tools/record-demo.ts plays the scenes. Nothing here runs at import, so the unit tests can load it.
//
// The scenes never click a site's own links or buttons, never type into a site's forms, and never
// sign in. The only clicks on a site are the ones a person makes to say no to a cookie message, and
// they happen in a separate tab that is closed before the scene is recorded.
import { CANT_FIND } from '../src/helper/text.ts';
import type { PageOutline } from '../src/shared/types.ts';
import { stubAnswer } from './demo-answers.ts';

export interface RealSite {
  /** The name of the scene, as in tools/demo-budget.ts and tools/demo-narration.ts. */
  readonly scene: string;
  /** The page to open. */
  readonly url: string;
  /** The id of the scene's caption in tools/demo-captions.ts. */
  readonly captionId: string;
  /** Task 41.1: the id of the caption that shows when the answer does. Without it the first caption stays. */
  readonly answerCaptionId?: string;
  /** Task 42.4: the caption for a recorded, page-grounded example answer used only by the demo recorder when no live answer is available. */
  readonly exampleCaptionId?: string;
  /** Task 42.4: the known control and words of a recorded, page-grounded example answer. */
  readonly recordedExample?: { readonly control: RegExp; readonly answer: (label: string) => string };
  /** Task 41.1: the title of the scene's card in the story, such as "Job 1: her passport". Without it the card shows the scene's name. */
  readonly card?: string;
  /** Task 41.1: the person scrolls down the long page and back up before she asks, with the mouse wheel only. */
  readonly scroll?: boolean;
  /** Task 42.1: a soft ring shows the small Ghost in the corner before she clicks it, the first time it is used. */
  readonly ring?: boolean;
  /** Task 42.1: "Read my words out loud" is on, and the video plays the Ghost reading its answer. */
  readonly speaks?: boolean;
  /** The first question that the person types into the Ghost's own box. */
  readonly question: string;
  /** Selectors for the element that the Spotlight must reach, as Playwright reads them. The Spotlight on any one of them counts. */
  readonly targets: readonly string[];
  /** Task 32.1: a site that is only recorded with --more-sites or --full. Task 42.1: the submission video has the first two. */
  readonly extra?: boolean;
}

/** The host of an address without "www.", the way the label shows it. */
export const hostOf = (url: string): string => new URL(url).hostname.replace(/^www\./, '');

// A real website may change at any time. A page can move to a new address, change its words, or put up a
// bot check, so a scene may need a new address or a new target later. Run
// `npm run record:demo -- --fake-narration --real-sites` to see which scenes are skipped. Every page here
// opens without signing in. The sites are only read: the script never clicks them or types in them.
export const REAL_SITES: readonly RealSite[] = [
  // Task 41.1: the sites of the story come first, in story order. Margaret asks about what she wants to do, in her own words.
  // Task 42.1: two sites, gov.uk and amazon.co.uk. nhs.uk is only in the full tour now.
  {
    scene: 'Real website: gov.uk',
    url: 'https://www.gov.uk/apply-renew-passport',
    card: 'The passport',
    captionId: 'gov-ask',
    answerCaptionId: 'gov-answer',
    exampleCaptionId: 'gov-example',
    recordedExample: { control: /^start now$/i, answer: (label) => `Press "${label}" to start your passport renewal.` },
    scroll: true,
    ring: true,
    question: 'How do I renew my passport?',
    targets: ['role=button[name=/^start now/i]', 'role=link[name=/^start now/i]'],
  },
  {
    // The search box is the likely answer, but a link to gifts or to a wedding list also answers her. The narration says only
    // that the Ghost shows her where to look, so it is true for each of them.
    scene: 'Real website: amazon.co.uk',
    url: 'https://www.amazon.co.uk/',
    card: 'The present',
    captionId: 'shop-ask',
    answerCaptionId: 'shop-answer',
    exampleCaptionId: 'shop-example',
    recordedExample: { control: /^search/i, answer: (label) => `Type what you want in the "${label}" box.` },
    speaks: true,
    question: 'How do I find a wedding gift?',
    targets: ['#twotabsearchtextbox', 'input[name="field-keywords"]', 'role=searchbox', 'role=link[name=/gift|wedding/i]', 'role=button[name=/gift|wedding/i]'],
  },
  // Task 41.1: only with --more-sites or --full.
  {
    scene: 'Real website: nhs.uk',
    extra: true,
    url: 'https://www.nhs.uk/service-search/find-a-gp',
    captionId: 'nhs-ask',
    answerCaptionId: 'nhs-answer',
    question: 'How do I find a doctor near me?',
    targets: ['#Location', 'role=textbox[name=/postcode|town|street/i]'],
  },
  {
    scene: 'Real website: bbc.co.uk',
    extra: true,
    url: 'https://www.bbc.co.uk/news',
    captionId: 'real-news',
    question: 'Where do I sign in?',
    targets: ['role=link[name=/^sign in$/i]', 'role=button[name=/^sign in$/i]'],
  },
  {
    scene: 'Real website: ageuk.org.uk',
    extra: true,
    url: 'https://www.ageuk.org.uk/',
    captionId: 'real-age',
    question: 'Where do I search?',
    targets: ['#site-search', 'input[name="q"]', 'role=button[name=/^search$/i]'],
  },
  {
    // A bank's public front page. The script never signs in, and the Ghost only points at "Log in".
    scene: 'Real website: nationwide.co.uk',
    extra: true,
    url: 'https://www.nationwide.co.uk/',
    captionId: 'real-bank',
    question: 'Where do I log in?',
    targets: ['role=link[name=/^log in$/i]', 'role=button[name=/^log in$/i]', 'role=link[name=/log into the internet bank/i]'],
  },
];
/** The sites of a run: the two of the story, and the four extra ones with --more-sites or --full (tasks 32.1, 41.1, and 42.1). */
export const realSitesFor = (moreSites: boolean): readonly RealSite[] => REAL_SITES.filter((site) => moreSites || site.extra !== true);
/** How long a real page may take to load, in ms. */
export const REAL_LOAD_MS = 30_000;
/** How long Gemini's answer may take, in ms. */
export const REAL_ANSWER_MS = 25_000;

// ---------------------------------------------------------------------------------------------
// The stand-in: no key, no request.

/** The label of a real website scene with an actual Gemini answer, or the deliberately empty stand-in from the old timing check. */
export const realLabel = (host: string, standIn: boolean): string => `Real website: ${host}${standIn ? ' (stand-in answers)' : ''}`;
/** Task 42.4: a successful answer recorded from the real page for a no-key review cut, never presented as live AI. */
export const realExampleLabel = (host: string): string => `Real website: ${host} (recorded example)`;

/** The text between one pair of fixed prompt tags, or null. Page text inside it remains data. */
function between(text: string, start: string, end: string): string | null {
  const from = text.indexOf(start);
  if (from < 0) return null;
  const to = text.indexOf(end, from + start.length);
  return to < 0 ? null : text.slice(from + start.length, to).trim();
}

/** Every outline control that a question may point to. */
function outlineControls(outline: PageOutline): readonly { selector: string; label: string }[] {
  return [
    ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons]),
    ...outline.dialogs.flatMap((dialog) => dialog.buttons),
    ...outline.buttons,
    ...outline.links,
  ];
}

/** A recorded, grounded answer for a story site. It uses a label and selector found in this exact page outline. */
export function recordedExampleAnswer(body: unknown): object | null {
  const request = body as {
    contents?: { parts?: { text?: unknown }[] }[];
    generationConfig?: { responseJsonSchema?: { properties?: Record<string, unknown> } };
  };
  const properties = request.generationConfig?.responseJsonSchema?.properties ?? {};
  // Summary, steps, and safety keep their ordinary local recorded answers. Only the question needs its showcase answer.
  if (!('evidence' in properties)) return stubAnswer(body);
  const prompt = request.contents?.[0]?.parts?.[0]?.text;
  if (typeof prompt !== 'string') return null;
  const page = between(prompt, '<page>', '</page>');
  const asked = between(prompt, '<question>', '</question>');
  if (page === null || asked === null) return { evidence: '', answer: CANT_FIND };
  let outline: PageOutline;
  let question: string;
  try {
    outline = JSON.parse(page) as PageOutline;
    const parsed = JSON.parse(asked) as { question?: unknown };
    if (typeof parsed.question !== 'string') return { evidence: '', answer: CANT_FIND };
    question = parsed.question;
  } catch {
    return { evidence: '', answer: CANT_FIND };
  }
  const host = outline.domain.replace(/^www\./, '');
  const site = REAL_SITES.find((each) => host === hostOf(each.url));
  // Original local submission pages have their own checked answers in demo-answers.ts.
  if (site === undefined) return stubAnswer(body);
  if (site.recordedExample === undefined || !question.toLowerCase().includes(site.question.split(' ').at(-1)?.replace(/[?]/g, '').toLowerCase() ?? '')) {
    return { evidence: '', answer: CANT_FIND };
  }
  const control = outlineControls(outline).find((each) => site.recordedExample?.control.test(each.label));
  if (control === undefined) return { evidence: '', answer: CANT_FIND };
  return { evidence: control.label, answer: site.recordedExample.answer(control.label), target: control.selector };
}

/**
 * The answer to one Gemini request while a real website is on show with an explicit `--stand-in`.
 * It stays empty on purpose, so timing tests can still exercise the no-answer path. The normal no-key recorder uses
 * `recordedExampleAnswer()` instead, so a review video shows the successful story rather than the fallback.
 */
export function realStandInAnswer(body: unknown): object | null {
  const request = body as { generationConfig?: { responseJsonSchema?: { properties?: Record<string, unknown> } } };
  const properties = request.generationConfig?.responseJsonSchema?.properties ?? {};
  if ('evidence' in properties) return { evidence: '', answer: CANT_FIND };
  if ('verdict' in properties) return null;
  return stubAnswer(body);
}

export type VideoAnswerAttempt = 'normal' | 'recorded-example';

/**
 * The answer attempts for one recorded scene. Story pages and real sites get three ordinary tries. A live real site gets one
 * last, visibly marked recorded example when all three fail, so the video never leaves the user's goal unresolved. The product
 * itself keeps its normal failure behavior; this is only the video recorder's plan.
 */
export function videoAnswerAttempts({ live, real, standIn, story, retries = 2 }: { live: boolean; real: boolean; standIn: boolean; story: boolean; retries?: number }): readonly VideoAnswerAttempt[] {
  const normal = live || real || story ? 1 + retries : 1;
  return live && real && !standIn ? [...Array<VideoAnswerAttempt>(normal).fill('normal'), 'recorded-example'] : Array<VideoAnswerAttempt>(normal).fill('normal');
}

// ---------------------------------------------------------------------------------------------
// Skipped scenes.

/** The plain warning for a scene that is left out of the video. It names the scene and the reason, and holds nothing from the page. */
export function skipWarning(scene: string, reason: string): string {
  return `WARNING: the scene "${scene}" is skipped, so it is not in the video. ${reason} The rest of the video is not affected.`;
}

/** The scenes that were wanted but have no clip. */
export const skippedScenes = (wanted: readonly string[], recorded: readonly string[]): string[] => wanted.filter((name) => !recorded.includes(name));

// ---------------------------------------------------------------------------------------------
// The consent message.

/** The buttons that say no to cookies. A button that says yes never matches. */
export const REJECT_BUTTON = /^(reject( all| additional| optional| non-essential)?( cookies)?|decline( all| optional| additional)?( cookies)?|refuse( all)?( cookies)?|deny( all)?|i do not agree|do not accept|reject analytics cookies|allow essential cookies only|no,? thanks?|only (use )?(essential|necessary|required)( cookies)?|continue without accepting)$/i;

/** The part of a Playwright locator that the helper uses, so a test can pass a fake. */
export interface ConsentButton {
  isVisible(): Promise<boolean>;
  click(options?: { timeout?: number }): Promise<void>;
}
export interface ConsentFrame {
  rejectButton(name: RegExp): ConsentButton;
}
export interface ConsentPage {
  frames(): ConsentFrame[];
  wait(ms: number): Promise<void>;
}

/**
 * Says no to a cookie message as a person would, by pressing its "Reject all" or the site's
 * equivalent in the page or in one of its frames. It gives the number of buttons that it pressed.
 * A page with no message, or a button that cannot be pressed, is not an error: it tries a few
 * times because messages show late, then gives 0.
 */
export async function dismissConsent(page: ConsentPage, tries = 4, waitMs = 1_200): Promise<number> {
  for (let attempt = 0; attempt < tries; attempt++) {
    let pressed = 0;
    try {
      for (const frame of page.frames()) {
        const found = frame.rejectButton(REJECT_BUTTON);
        try {
          if (!(await found.isVisible())) continue;
          await found.click({ timeout: 3_000 });
          pressed += 1;
        } catch {
          // A frame that went away, or a button that moved: try the next one.
        }
      }
    } catch {
      // The page closed or moved on: there is nothing more to press.
    }
    if (pressed > 0) {
      await page.wait(1_000);
      return pressed;
    }
    await page.wait(waitMs);
  }
  return 0;
}
