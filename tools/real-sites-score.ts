// The sites file and the score for npm run check:real-sites (task 23.5). It reads no network
// and no browser, so the unit tests can check the file format and the scoring heuristic.
//
// The sites file holds one line per site, or per site and question:
//
//   https://www.bbc.co.uk/news
//   https://www.bbc.co.uk/news | How do I search? | target~/search/i | answers-question
//
// A line with only a web address adds the site. A line with fields split by a tab or by " | ",
// with a space on both sides, adds the site too, and its question joins the questions asked
// there, with its expectations after it. A regex may hold "|", such as /credit|debit|card/i,
// and a regex in the last field may even hold " | " (task 23.8):
//   target~/regex/flags   the answer's target label must match the regex
//   answers-question      the answer must answer the question asked (onTopic())
//   no-text~/regex/flags  the answer's text must not match the regex (task 23.6)
// Blank lines and lines that start with # are left out.

/** What one answer must do. */
export interface Expectation {
  target?: RegExp;
  answersQuestion?: boolean;
  /** The answer's text must not match this regex (task 23.6), such as /top right/i. */
  noText?: RegExp;
}

export interface SiteEntry {
  url: string;
  /** Expectations by question, in the order the file gives them. */
  expect: Map<string, Expectation>;
}

export interface SitesFile {
  sites: SiteEntry[];
  /** Lines that could not be read, for a warning. */
  skipped: string[];
}

/** A <kind>~/…/flags expectation's regex, or null when the token is not one. */
function tokenRegex(kind: 'target' | 'no-text', token: string): RegExp | null {
  const match = new RegExp(`^${kind}~/(.+)/([a-z]*)$`).exec(token);
  if (match === null) return null;
  try {
    return new RegExp(match[1] as string, match[2]);
  } catch {
    return null;
  }
}

/**
 * The fields of one line (task 23.8): split on a tab or on " | " with a space on both sides, so
 * a regex such as /credit|debit|card/i, with no spaces around its "|", stays one field.
 */
export function lineFields(line: string): string[] {
  return line.split(/\t| \| /).map((part) => part.trim());
}

/** Reads the sites file text. Only http and https addresses count. */
export function parseSites(text: string): SitesFile {
  const byUrl = new Map<string, SiteEntry>();
  const skipped: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const [address = '', question, ...tokens] = lineFields(line);
    const url = URL.canParse(address) ? new URL(address) : null;
    if (url === null || (url.protocol !== 'https:' && url.protocol !== 'http:') || question === '') {
      skipped.push(line);
      continue;
    }
    let site = byUrl.get(url.href);
    if (site === undefined) {
      site = { url: url.href, expect: new Map() };
      byUrl.set(url.href, site);
    }
    if (question === undefined) continue;
    const expectation: Expectation = {};
    let ok = true;
    for (let index = 0; index < tokens.length; index += 1) {
      let token = tokens[index] as string;
      // A regex that is the last field may hold " | " too: it takes the rest of the line.
      if (/^(target|no-text)~\//.test(token) && tokenRegex('target', token) === null && tokenRegex('no-text', token) === null) {
        token = tokens.slice(index).join(' | ');
        index = tokens.length;
      }
      const regex = tokenRegex('target', token);
      const noText = tokenRegex('no-text', token);
      if (regex !== null) expectation.target = regex;
      else if (noText !== null) expectation.noText = noText;
      else if (token === 'answers-question') expectation.answersQuestion = true;
      else ok = false;
    }
    if (ok) site.expect.set(question, expectation);
    else skipped.push(line);
  }
  return { sites: [...byUrl.values()], skipped };
}

/** Whether the question asks what the page is for. */
export function isPurposeQuestion(question: string): boolean {
  return /\bwhat\b.*\b(page|website|site)\b.*\bfor\b|\bwhat does this (page|website|site) do\b/i.test(question);
}

/**
 * A heuristic for whether the answer answers the question asked: an answer to a question that
 * does not ask what the page is for must not start with "This website is for" or "This page is for".
 */
export function onTopic(question: string, answer: string): boolean {
  if (isPurposeQuestion(question)) return true;
  return !/^\s*this (website|page|site) is for\b/i.test(answer);
}

/** The score of one question. rightTarget is null when no target was expected. */
export interface AnswerScore {
  answered: boolean;
  onTopic: boolean;
  rightTarget: boolean | null;
  /** The expectations that the answer met, and how many there were. */
  met: number;
  expected: number;
}

/** Scores one answer, or a question with no answer (answer null). */
export function scoreAnswer(question: string, answer: string | null, targetLabel: string | null, expectation: Expectation = {}): AnswerScore {
  const answered = answer !== null;
  const topical = answered && onTopic(question, answer);
  const rightTarget = expectation.target === undefined ? null : targetLabel !== null && expectation.target.test(targetLabel);
  let expected = 0;
  let met = 0;
  if (expectation.answersQuestion === true) {
    expected += 1;
    if (topical) met += 1;
  }
  if (rightTarget !== null) {
    expected += 1;
    if (rightTarget) met += 1;
  }
  if (expectation.noText !== undefined) {
    expected += 1;
    if (answered && !expectation.noText.test(answer)) met += 1;
  }
  return { answered, onTopic: topical, rightTarget, met, expected };
}

/** The totals of a run, which tools/real-sites-score.json keeps so runs can be compared. No answers. */
export interface ScoreTotals {
  questions: number;
  answered: number;
  onTopic: number;
  targetsExpected: number;
  rightTargets: number;
  expectationsMet: number;
  expectations: number;
}

export function totalScores(scores: readonly AnswerScore[]): ScoreTotals {
  const totals: ScoreTotals = { questions: 0, answered: 0, onTopic: 0, targetsExpected: 0, rightTargets: 0, expectationsMet: 0, expectations: 0 };
  for (const score of scores) {
    totals.questions += 1;
    if (score.answered) totals.answered += 1;
    if (score.onTopic) totals.onTopic += 1;
    if (score.rightTarget !== null) totals.targetsExpected += 1;
    if (score.rightTarget === true) totals.rightTargets += 1;
    totals.expectationsMet += score.met;
    totals.expectations += score.expected;
  }
  return totals;
}
