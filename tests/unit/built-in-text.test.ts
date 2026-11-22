// Checks the Built_In_Text (.kiro/steering/plain-language.md; design.md "Example and unit tests",
// Ghost_UI and Build and manifest rows). Every string in the manifest, src/shared/constants.ts,
// and each text.ts has no exclamation mark, no all-capital word except OK, ID, and PIN, and no
// Microsoft_Mark. The fixed sentences are Plain_Language. Criteria: 2.9, 4.3, 8.11, 15.3, 15.5.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { manifest } from '../../manifest.config.ts';
import { ASK_SELECTION_TITLE } from '../../src/background/text.ts';
import { FALLBACK_PURPOSE, FALLBACK_QUESTION, FALLBACK_READING, HELPER_INSTRUCTIONS, REWRITE_INSTRUCTIONS, SELECTION_INSTRUCTIONS, TASK_INSTRUCTIONS, fallbackAfterDialog, fallbackStep, fallbackWants, type FallbackStep } from '../../src/helper/text.ts';
import * as panelText from '../../src/panel/text.ts';
import { OK_LABEL, RESTRICTED_MESSAGE } from '../../src/popup/text.ts';
import * as constants from '../../src/shared/constants.ts';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';
import { checkPlainLanguage } from '../../src/shared/plain-language.ts';
import * as uiText from '../../src/ui/text.ts';

const ROOT = join(import.meta.dirname, '..', '..');
// "AI" appears in the AI helper labels that task 21.2 names, such as "AI on this computer".
// "API" is only in the quoted title of Chrome's own setting, "Prompt API" (task 27.9), which the User must find by that name.
const ALLOWED_CAPITALS = new Set(['OK', 'ID', 'PIN', 'AI', 'API']);

function textFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return textFiles(path);
    return entry.name === 'text.ts' ? [path] : [];
  });
}

const FILES = [join(ROOT, 'manifest.config.ts'), join(ROOT, 'src/shared/constants.ts'), ...textFiles(join(ROOT, 'src'))];

/** Every string and template literal in a file, outside import and export paths. A template's ${} parts read as "x". */
function stringsIn(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) found.push(node.text);
    else if (ts.isTemplateExpression(node)) found.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('x'));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('every string in the Built_In_Text files', () => {
  it('finds the files, the three text.ts files included', () => {
    const names = FILES.map((path) => relative(ROOT, path)).sort();
    expect(names).toEqual(expect.arrayContaining(['src/helper/text.ts', 'src/panel/text.ts', 'src/popup/text.ts', 'src/ui/text.ts']));
  });

  it.each(FILES.map((path) => [relative(ROOT, path), path]))('%s has no exclamation mark, all-capital word, or Microsoft_Mark', (_name, path) => {
    const problems: string[] = [];
    for (const text of stringsIn(path)) {
      if (text.includes('!')) problems.push(`exclamation mark: ${text}`);
      const capitals = (text.match(/\b\p{Lu}{2,}\b/gu) ?? []).filter((word) => !ALLOWED_CAPITALS.has(word));
      if (capitals.length > 0) problems.push(`capitals ${capitals.join(', ')}: ${text}`);
      const marks = findMicrosoftMarks(text);
      if (marks.length > 0) problems.push(`Microsoft_Mark ${marks.join(', ')}: ${text}`);
    }
    expect(problems).toEqual([]);
  });

  it('keeps CLOUD_CONSENT_TEXT in the panel text, naming Google Gemini and what is never sent (7.4, 7.16)', () => {
    expect('CLOUD_CONSENT_TEXT' in constants).toBe(false);
    expect(panelText.CLOUD_CONSENT_TEXT).toMatch(/Gemini/);
    expect(panelText.CLOUD_CONSENT_TEXT).toMatch(/Google/);
    expect(panelText.CLOUD_CONSENT_TEXT).toMatch(/never send what you type/);
  });
});

const brand = (text: string): string => text.replace('<brand>', 'PayPal').replace('<method>', 'a wire transfer');
const STEP_KINDS: FallbackStep[] = ['close-dialog', 'fix', 'type', 'email', 'password', 'choose', 'choose-many', 'tick', 'radio', 'submit'];

/** The fixed sentences, by name. Each is checked on its own. */
const SENTENCES: [string, string][] = [
  ['manifest description', manifest.description],
  ['command description', manifest.commands['summon-ghost'].description],
  ['explain command description', manifest.commands['explain-selection'].description],
  ['context menu title', ASK_SELECTION_TITLE],
  ...Object.entries(uiText).flatMap(([name, text]): [string, string][] => (typeof text === 'string' ? [[name, text]] : [])),
  ...Object.entries(uiText.BUTTON_LABELS).map(([key, text]): [string, string] => [`button ${key}`, text]),
  ...Object.entries(uiText.ANSWERED_BY_LABELS).map(([key, text]): [string, string] => [`answered by ${key}`, text]),
  ...Object.entries(uiText.ANSWERED_INSTEAD_LABELS).map(([key, text]): [string, string] => [`answered instead ${key}`, text]),
  ...Object.entries(uiText.ANSWER_NOTE_TEXT).flatMap(([note, texts]) =>
    Object.entries(texts).map(([key, text]): [string, string] => [`answer note ${note} ${key}`, text]),
  ),
  // Google's own words are shown as they come, in quote marks, so only the fixed words are checked here.
  ...Object.entries(uiText.CLOUD_PROBLEM_TEXT).map(([key, text]): [string, string] => [
    `cloud problem ${key}`,
    text.replace('<code>', '400').replace('<said>', '"Bad request"'),
  ]),
  ...Object.entries(uiText.CLOUD_REJECTED_TEXT).map(([key, text]): [string, string] => [`cloud rejected ${key}`, text]),
  ...Object.entries(uiText.SAFETY_VERDICT_LINES).map(([key, text]): [string, string] => [`safety verdict ${key}`, text]),
  ...Object.entries(uiText.SAFETY_KNOWN_SIGN_TEXT).map(([key, text]): [string, string] => [`safety known sign ${key}`, text.replace('<method>', 'gift cards')]),
  ...Object.entries(uiText.SAFETY_SIGN_TEXT).map(([key, text]): [string, string] => [`safety sign ${key}`, text.replace('<brand>', 'PayPal')]),
  ...Object.keys(uiText.DETAIL_NAMES).map((key): [string, string] => [`detail ${key}`, uiText.detailLabel(key as keyof typeof uiText.DETAIL_NAMES)]),
  ...Object.keys(uiText.DETAIL_NAMES).map((key): [string, string] => [`copy detail ${key}`, `${uiText.copyDetailLabel(key as keyof typeof uiText.DETAIL_NAMES)}.`]),
  ['detail copy failed', uiText.DETAIL_COPY_FAILED_MESSAGE],
  ['detail copied', uiText.DETAIL_COPIED_MESSAGE],
  ['details hint', panelText.DETAILS_HINT],
  ['remove details', `${panelText.REMOVE_DETAILS_QUESTION} ${panelText.REMOVE_DETAILS_LABEL}.`],
  ...(['myFullName', 'myStreet', 'myCity', 'myPostcode', 'myPhone', 'myEmail'] as const).map((key): [string, string] => [`details message ${key}`, panelText.FIELD_MESSAGES[key]]),
  ['pressToReach', uiText.pressToReach('Alt+Shift+H')],
  ['lookForLabel', uiText.lookForLabel('Pay now')],
  ['backToLabel', uiText.backToLabel('Type your email address')],
  ['pageSaysMessage', uiText.pageSaysMessage('That email is not available.')],
  ['explainErrorQuestion', uiText.explainErrorQuestion('That email is not available.')],
  ['FALLBACK_QUESTION', FALLBACK_QUESTION],
  ['RESTRICTED_MESSAGE', RESTRICTED_MESSAGE],
  ['OK_LABEL', OK_LABEL],
  ...Object.entries(panelText).flatMap(([name, text]): [string, string][] =>
    typeof text === 'string' ? [[name, text]] : Object.entries(text).map(([key, line]): [string, string] => [`${name} ${key}`, line]),
  ),
  ...(['ADVICE_SENTENCE', 'SAFETY_NOTES', 'WARNING_TEXT', 'CONCERN_SENTENCE', 'WARNING_TYPE_LABELS'] as const).flatMap((name) =>
    Object.entries(constants[name]).map(([key, text]): [string, string] => [`${name} ${key}`, brand(text)]),
  ),
  ['EMAIL_SUBJECT', constants.EMAIL_SUBJECT],
  ['REDACTED_TEXT', constants.REDACTED_TEXT],
  ...Object.entries(FALLBACK_PURPOSE).map(([key, text]): [string, string] => [`purpose ${key}`, text]),
  ...Object.entries(FALLBACK_READING).map(([key, text]): [string, string] => [`reading ${key}`, text]),
  ...(['cookie', 'dialog', 'nothing'] as const).map((want): [string, string] => [`wants ${want}`, fallbackWants(want)]),
  ['wants fill', fallbackWants({ kind: 'fill', count: 3, label: 'Email', purpose: 'sign-in' })],
  ['after dialog', fallbackAfterDialog({ kind: 'check', button: 'Continue' })],
  ...STEP_KINDS.map((kind): [string, string] => [`step ${kind}`, fallbackStep(kind, 'Continue')]),
  ...HELPER_INSTRUCTIONS.split('\n').map((line, i): [string, string] => [`helper rule ${i + 1}`, line]),
  ...Object.entries(TASK_INSTRUCTIONS).flatMap(([task, text]) => text.split('\n').map((line, i): [string, string] => [`${task} rule ${i + 1}`, line])),
  ...SELECTION_INSTRUCTIONS.split('\n').map((line, i): [string, string] => [`selection rule ${i + 1}`, line]),
  ...REWRITE_INSTRUCTIONS.replace('<grade>', '9.6').split('\n').map((line, i): [string, string] => [`rewrite rule ${i + 1}`, line]),
];

describe('fixed sentences', () => {
  it.each(SENTENCES)('%s is Plain_Language', (_name, text) => {
    const result = checkPlainLanguage(text);
    expect({ text, grade: result.grade, ok: result.ok }).toMatchObject({ ok: true });
  });

  it('the Safety_Notes are one sentence of at most 20 words', () => {
    for (const note of Object.values(constants.SAFETY_NOTES)) {
      const result = checkPlainLanguage(note);
      expect(result.sentences).toHaveLength(1);
      expect(result.wordCount).toBeLessThanOrEqual(20);
    }
  });

  it('the Scam_Warnings are at most 3 sentences and 25 words, worded as likelihoods', () => {
    for (const warning of Object.values(constants.WARNING_TEXT).map(brand)) {
      const result = checkPlainLanguage(warning);
      expect(result.sentences.length).toBeLessThanOrEqual(3);
      expect(result.wordCount).toBeLessThanOrEqual(25);
      expect(warning).not.toMatch(/\bis (a scam|fake)\b/i);
    }
  });
});
