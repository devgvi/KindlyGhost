// The recorded Gemini answers for the demo video and for the layout tests (task 26.4). Used only
// when no GEMINI_API_KEY is set: context.route() answers each Gemini request with one of these, so
// nothing reaches the real API. Each answer is written the way Gemini writes its own: the shapes
// of ANSWER_SCHEMAS in src/helper/provider.ts, one plain sentence for each step, and quoted labels
// that come from the Page_Outline in the request. The steps take their selectors from that
// outline, so an answer never points at an element that the page does not have. stubAnswer()
// checks every answer with checkAnswer() and warns when one would fail, so a stand-in never
// falls back to the simple rules without a sign of it.
import { checkAnswer } from '../src/helper/answers.ts';
import type { StepsAnswer, SummaryAnswer } from '../src/helper/provider.ts';
import { fallbackSteps, fallbackSummary } from '../src/helper/local-fallback.ts';
import { CANT_FIND } from '../src/helper/text.ts';
import type { OutlineControl, PageOutline } from '../src/shared/types.ts';

/** The text between two tags in a prompt, or null. */
function between(text: string, start: string, end: string): string | null {
  const from = text.indexOf(`${start}\n`);
  const to = text.indexOf(`\n${end}`, from);
  return from === -1 || to === -1 ? null : text.slice(from + start.length + 1, to);
}

/** The letter of tests/fixtures/explain-selection.html, whose paragraph the "Ask the Ghost about this" scene selects (task 27.5). */
const LETTER_WORDS = 'winter fuel payment';
/** The title of that page. */
const LETTER = 'A letter about your winter payment';

/** The fixed answer to one question about the page. A question about selected words has `selection`. */
function questionAnswer(question: string, selection = '', outline?: PageOutline): { evidence: string; answer: string; target?: string } {
  const lower = question.toLowerCase();
  if (outline?.title.includes(PASSPORT_START) && lower.includes('passport')) {
    return { evidence: 'Start application', answer: 'Press "Start application" to begin your passport renewal.', target: '#start-application' };
  }
  if (outline?.title.includes(GIFT_SHOP) && (lower.includes('gift') || lower.includes('present'))) {
    return { evidence: 'Search for a present', answer: 'Type what you want in the "Search for a present" box.', target: '#gift-search' };
  }
  if (selection.toLowerCase().includes(LETTER_WORDS)) {
    // The quote is in the selected paragraph, so it passes the evidence check. The words are plain, and "opt out" is explained.
    return {
      evidence: 'winter fuel payment will be paid automatically',
      answer: 'This means the money is paid to you without you asking. If you do not want it, you must say no before the deadline.',
    };
  }
  if (lower.includes('postcode')) {
    return { evidence: 'Postcode', answer: 'Type your postcode in the "Postcode" box.', target: '#postcode' };
  }
  if (lower.includes('not available')) {
    return {
      evidence: 'This email address is not available.',
      answer: 'Someone may already use this email address. Type a different email address in the "Email address" box.',
      target: '#email',
    };
  }
  return { evidence: '', answer: CANT_FIND };
}

// ---------------------------------------------------------------------------------------------
// The fixture pages. A page is told apart by its title, which may start with "Error: ".

const GOVERNMENT = "Apply for an older person's bus pass";
/** Task 42.1: the demo's own copy of a passport form (tests/fixtures/passport-form.html). */
const PASSPORT = 'Renew your passport';
/** Task 43.1: an original government-passport page for the no-brand submission video. */
const PASSPORT_START = 'Start a passport application';
/** Task 43.1: an original gift-shop page for the no-brand submission video. */
const GIFT_SHOP = 'Gift shop';
const SIGN_UP = 'Join the newsletter';
const CHECKOUT = 'Checkout - Brightwater Home Store';
const COOKIES = 'Sign in - The Evening Courier';
/** The sample page of the Caregiver_Panel's "Try the helper" buttons (src/helper/sample-outline.ts). */
const SAMPLE = 'Sign up for the library newsletter';

function summaryFor(outline: PageOutline): SummaryAnswer | null {
  const { title } = outline;
  if (title.includes(GOVERNMENT)) {
    const answer: SummaryAnswer = {
      purpose: 'This page is a form to apply for a bus pass.',
      wants: 'It asks for your full name, your National Insurance number, and your postcode.',
    };
    return outline.formErrors.length > 0 ? { ...answer, extra: 'Some of the boxes are empty, so the page asks you to fill them in.' } : answer;
  }
  if (title.includes(PASSPORT_START)) {
    return { purpose: 'This page starts a passport application.', wants: 'It asks you to press "Start application" when you are ready.' };
  }
  if (title.includes(GIFT_SHOP)) {
    return { purpose: 'This page helps you find a gift.', wants: 'It asks what kind of present you want to find.' };
  }
  if (title.includes(PASSPORT)) {
    const answer: SummaryAnswer = { purpose: 'This page is a form to renew your passport.', wants: 'It asks for your full name, your passport number, and your postcode.' };
    return outline.formErrors.length > 0 ? { ...answer, extra: 'Some of the boxes are empty, so the page asks you to fill them in.' } : answer;
  }
  if (title.includes(SIGN_UP)) {
    return { purpose: 'This page lets you join the library newsletter.', wants: 'It asks for your email address, and your first name is up to you.' };
  }
  if (title.includes(CHECKOUT)) {
    return {
      purpose: 'This page is where you pay for your order from Brightwater Home Store.',
      wants: 'It asks for your email, your delivery address, and your card details.',
      extra: 'The order button stays grey until you agree to the terms.',
    };
  }
  if (title.includes(COOKIES)) {
    return {
      purpose: 'This page lets you sign in to The Evening Courier.',
      wants: 'It asks about cookies first, then it wants your email and your password.',
    };
  }
  if (title.includes(LETTER)) {
    return { purpose: 'This page is a letter about your winter fuel payment.', wants: 'It only wants you to read it.' };
  }
  if (title.includes(SCAM_EMAIL)) {
    return { purpose: 'This page shows an email about a parcel.', wants: 'The email asks you to pay a fee today.' };
  }
  if (title.includes(NEWSLETTER_EMAIL)) {
    return { purpose: 'This page shows a newsletter email from a library.', wants: 'It only wants you to read it.' };
  }
  if (title.includes(SAMPLE)) {
    return {
      purpose: 'This page lets you sign up for the library newsletter.',
      wants: 'It asks about cookies first, then it wants your name and your email address.',
      extra: 'You also tick a box to say you agree to get emails.',
    };
  }
  return null;
}

/** One step: the label of the control to find in the outline, and what to tell the User. */
type Plan = readonly (readonly [label: string, instruction: string])[];

const PLANS: readonly { when: string; plan: Plan }[] = [
  {
    when: GOVERNMENT,
    plan: [
      ['Full name', 'Type your full name in the "Full name" box.'],
      ['National Insurance number', 'Type your National Insurance number in the "National Insurance number" box.'],
      ['Postcode', 'Type your postcode in the "Postcode" box.'],
      ['Continue', 'When all three boxes are full, press "Continue".'],
    ],
  },
  {
    when: PASSPORT,
    plan: [
      ['Full name', 'Type your full name in the "Full name" box.'],
      ['Passport number', 'Type the number from your old passport in the "Passport number" box.'],
      ['Postcode', 'Type your postcode in the "Postcode" box.'],
      ['Continue', 'When all three boxes are full, press "Continue".'],
    ],
  },
  {
    when: SIGN_UP,
    plan: [
      ['Email address', 'Type your email address in the "Email address" box.'],
      ['Join', 'Press "Join" when you are ready to sign up.'],
    ],
  },
  {
    when: CHECKOUT,
    plan: [
      ['Email address', 'Type your email address in the "Email address" box.'],
      ['House number and street', 'Type your house number and street in the "House number and street" box.'],
      ['Town or city', 'Type your town or city in the "Town or city" box.'],
      ['Postcode', 'Type your postcode in the "Postcode" box.'],
      ['Card number', 'Type the long number from the front of your card in the "Card number" box.'],
      ['Expiry date (MM/YY)', 'Type the month and year on your card in the "Expiry date (MM/YY)" box.'],
      ['Security code', 'Type the short code from the back of your card in the "Security code" box.'],
      ['I agree to the terms and conditions of sale', 'Tick the box that says "I agree to the terms and conditions of sale".'],
    ],
  },
  {
    when: COOKIES,
    plan: [
      ['Reject all', 'Press "Reject all" to say no to the cookies.'],
      ['Email address', 'Type your email address in the "Email address" box.'],
      ['Password', 'Type your password in the "Password" box.'],
      ['Sign in', 'Press "Sign in" when you are ready.'],
    ],
  },
];

// The two fake webmail pages of "Is this safe?" (task 27.4), told apart by their titles.
const SCAM_EMAIL = 'Your parcel is on hold';
const NEWSLETTER_EMAIL = 'News from your library';
/** The recorded "Is this safe?" answers for the two fake webmail pages. Each quote is in the page's own text. */
function safetyFor(outline: PageOutline): object | null {
  if (outline.title.includes(SCAM_EMAIL)) {
    return {
      verdict: 'looks-like-a-scam',
      summary: 'This email looks like a scam. Do not pay or click the link. It is OK to ask someone you trust.',
      signs: [
        { sign: 'It asks you to pay with gift cards.', evidence: 'pay with gift cards' },
        { sign: 'It sets a short deadline.', evidence: 'goes back in 24 hours' },
      ],
    };
  }
  if (outline.title.includes(NEWSLETTER_EMAIL)) {
    return { verdict: 'looks-ok', summary: 'This email looks OK. It is a newsletter from a library. If you are not sure, ask someone you trust.', signs: [] };
  }
  return null;
}
/** Every control in the outline, in page order. */
function controls(outline: PageOutline): OutlineControl[] {
  return [
    ...outline.dialogs.flatMap((dialog) => dialog.buttons),
    ...outline.forms.flatMap((form) => [...form.fields, ...form.buttons]),
    ...outline.buttons,
  ];
}

function stepsFor(outline: PageOutline): StepsAnswer | null {
  const found = PLANS.find(({ when }) => outline.title.includes(when));
  if (found === undefined) return null;
  const all = controls(outline);
  const steps: StepsAnswer['steps'] = [];
  for (const [label, instruction] of found.plan) {
    // A control that is not on the page now, such as a closed cookie message, gets no step.
    const control = all.find((each) => each.label === label);
    if (control !== undefined && !steps.some((step) => step.selector === control.selector)) steps.push({ selector: control.selector, instruction });
  }
  return { steps };
}

/** Warns, with the reason, when a stand-in answer would not pass the Helper's checks, since the Helper would then show the simple rules' text. */
function warnIfRejected(task: 'summary' | 'steps' | 'question' | 'safety', answer: object, outline: PageOutline): void {
  const check = checkAnswer(task, answer, outline);
  if (!check.ok) console.warn(`A recorded ${task} answer for "${outline.title}" would fail its checks: ${check.problem}.`);
}

/** The answer to one Gemini request body, or null for a request that the stand-in does not answer. */
export function stubAnswer(body: unknown): object | null {
  const request = body as {
    contents?: { parts?: { text?: string }[] }[];
    generationConfig?: { responseJsonSchema?: { properties?: Record<string, unknown> } };
  };
  const text = request.contents?.[0]?.parts?.[0]?.text;
  const properties = request.generationConfig?.responseJsonSchema?.properties ?? {};
  if (typeof text !== 'string') return null;
  // A rewrite request: give the same answer back.
  const earlier = between(text, '<answer>', '</answer>');
  if (earlier !== null) return JSON.parse(earlier) as object;
  const page = between(text, '<page>', '</page>');
  if (page === null) return null;
  const outline = JSON.parse(page) as PageOutline;
  if ('evidence' in properties) {
    const asked = between(text, '<question>', '</question>');
    const { question, selection } = asked === null ? { question: '', selection: undefined } : (JSON.parse(asked) as { question: string; selection?: string });
    const answer = questionAnswer(question, selection, outline);
    warnIfRejected('question', answer, outline);
    return answer;
  }
  if ('verdict' in properties) {
    const answer = safetyFor(outline);
    if (answer !== null) warnIfRejected('safety', answer, outline);
    return answer;
  }
  if ('steps' in properties) {
    const answer = stepsFor(outline) ?? fallbackSteps(outline);
    warnIfRejected('steps', answer, outline);
    return answer;
  }
  const answer = summaryFor(outline) ?? fallbackSummary(outline);
  warnIfRejected('summary', answer, outline);
  return answer;
}
