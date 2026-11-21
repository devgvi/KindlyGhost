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

/** The fixed answer to one question about the page. */
function questionAnswer(question: string): { evidence: string; answer: string; target?: string } {
  if (question.includes('postcode')) {
    return { evidence: 'Postcode', answer: 'Type your postcode in the "Postcode" box.', target: '#postcode' };
  }
  if (question.includes('not available')) {
    return {
      evidence: 'This email address is not available.',
      answer: 'Someone may already use this email address. Type a different email address in the "Email address" box.',
      target: '#email',
    };
  }
  return { evidence: '', answer: CANT_FIND };
}

// ---------------------------------------------------------------------------------------------
// The four fixture pages. A page is told apart by its title, which may start with "Error: ".

const GOVERNMENT = "Apply for an older person's bus pass";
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
function warnIfRejected(task: 'summary' | 'steps' | 'question', answer: object, outline: PageOutline): void {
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
    const answer = questionAnswer(asked === null ? '' : (JSON.parse(asked) as { question: string }).question);
    warnIfRejected('question', answer, outline);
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
