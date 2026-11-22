// The Plain_Language check (design.md "Helper", task 7.1): splits text into sentences,
// counts words and syllables, and passes text at a Flesch-Kincaid grade of PLAIN_GRADE_MAX
// or lower. Runs in plain Node, with no DOM and no chrome API.
import { PLAIN_GRADE_MAX } from './constants.ts';

export interface PlainLanguageOptions {
  /** The Page's domain, such as "example.co.uk". Each time the text holds it, it counts as one one-syllable word. */
  readonly domain?: string;
}

export interface PlainLanguageResult {
  /** True when the text has at least one word and a grade of at most PLAIN_GRADE_MAX. */
  readonly ok: boolean;
  /** The Flesch-Kincaid grade of the whole text, or NaN when the text has no words. */
  readonly grade: number;
  /** Each sentence, trimmed, in order. Text with no letter or digit is not a sentence. */
  readonly sentences: readonly string[];
  /** Every word in the text. A quoted label and the domain count as one word each. */
  readonly wordCount: number;
  readonly syllableCount: number;
}

/** A part of the text that counts as one one-syllable word: a quoted label or the domain. */
interface Span {
  readonly start: number;
  readonly end: number;
  readonly quoted: boolean;
}

/** A quoted label: a double quote mark, straight or curly, paired with the next one. */
const QUOTED_LABEL = /["“”][^"“”]*["“”]/g;
const TERMINATOR = /[.!?…]/;
/** Marks that can follow a sentence's last mark, as in: (Then press "OK".) */
const CLOSER = /[)\]}'’"”»]/;
/** Marks that can come before a sentence's first letter. */
const OPENER = /[([{"“'‘«]/;
/** Abbreviations that never end a sentence, because a name or an example follows them. */
const NEVER_END = new Set(['mr', 'mrs', 'ms', 'mx', 'dr', 'prof', 'rev', 'st', 'mt', 'e.g', 'i.e', 'vs', 'cf', 'approx']);
/** Abbreviations that end a sentence only when a capital letter follows, as in "pens, paper, etc. Then". */
const MAY_END = new Set(['etc', 'inc', 'ltd', 'co', 'corp', 'jr', 'sr', 'dept', 'govt']);
/** Abbreviations that come before a number, as in "No. 5". */
const BEFORE_NUMBER = new Set(['no', 'nos', 'vol', 'pp', 'fig', 'ref', 'tel']);
/** Letters split by dots, such as "U.S" or "a.m", which end a sentence only before a capital letter. */
const DOTTED = /^(?:\p{L}\.)+\p{L}$/u;

/** Everyday words that the rules in letterSyllables() count wrongly. */
const SYLLABLE_EXCEPTIONS: ReadonlyMap<string, number> = new Map([
  ['anyone', 3],
  ['area', 3],
  ['business', 2],
  ['create', 2],
  ['created', 3],
  ['creates', 2],
  ['creating', 3],
  ['hundred', 2],
  ['idea', 3],
  ['ideas', 3],
  ['listening', 2],                              // said "LIS-ning", with no sound for the middle "e"
  ['maybe', 2],
  ['quiet', 2],
  ['video', 3],
  ['videos', 3],
]);
/** Endings that add syllables to a stem that keeps its own count, as in "safe-ly" and "care-ful". */
const SUFFIXES: readonly (readonly [string, number])[] = [
  ['fully', 2],
  ['ments', 1],
  ['ment', 1],
  ['ness', 1],
  ['less', 1],
  ['ful', 1],
  ['ly', 1],
];
/** First parts of joined words whose final "e" is silent, as in "some-thing" and "care-giver". */
const PREFIXES: readonly string[] = ['some', 'care', 'home', 'time', 'safe', 'life', 'name', 'note'];

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
}

/** The quoted labels, then each place the domain appears outside them, in text order. */
function protectedSpans(text: string, domain: string | undefined): Span[] {
  const spans: Span[] = [...text.matchAll(QUOTED_LABEL)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    quoted: true,
  }));
  const name = domain?.trim().replace(/\.$/, '') ?? '';
  if (name !== '') {
    // Whole names only: "example.com" does not match inside "www.example.com" or "example.com.au".
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}.-])${escapeRegExp(name)}(?![\\p{L}\\p{N}-]|\\.[\\p{L}\\p{N}])`,
      'giu',
    );
    for (const match of text.matchAll(pattern)) {
      const span = { start: match.index, end: match.index + match[0].length, quoted: false };
      if (!spans.some((other) => other.start < span.end && span.start < other.end)) spans.push(span);
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** The first character after any spaces and opening marks, or '' at the end of the text. */
function nextCharacter(text: string, from: number): string {
  let i = from;
  while (i < text.length && (/\s/u.test(text[i] ?? '') || OPENER.test(text[i] ?? ''))) i++;
  return text[i] ?? '';
}

function capitalFollows(text: string, from: number): boolean {
  return /\p{Lu}/u.test(nextCharacter(text, from));
}

/** Whether a run of end marks followed by a space or the end of the text ends a sentence. */
function endsSentence(text: string, run: string, runStart: number, after: number, wordFrom: number): boolean {
  if (after === text.length || /[!?]/.test(run)) return true;
  if (run !== '.') return capitalFollows(text, after); // an ellipsis
  const word = (/[\p{L}.]*$/u.exec(text.slice(wordFrom, runStart))?.[0] ?? '').toLowerCase();
  if (NEVER_END.has(word)) return false;
  if (BEFORE_NUMBER.has(word)) return !/\p{N}/u.test(nextCharacter(text, after));
  if (MAY_END.has(word) || DOTTED.test(word)) return capitalFollows(text, after);
  return true;
}

/**
 * Splits the text into sentence ranges. A sentence ends at ".", "!", "?", or "…", with any
 * closing marks, before a space or the end of the text, so "example.com" and "3.5" do not
 * end one. Abbreviations follow the sets above. Marks inside a quoted label do not end a
 * sentence, except one at the label's end when a capital letter follows, as in:
 * Press "Done." Then wait.
 */
function sentenceRanges(text: string, spans: readonly Span[]): [number, number][] {
  const ranges: [number, number][] = [];
  let start = 0;
  let wordFrom = 0;
  let next = 0;
  let i = 0;
  const skipClosers = (from: number): number => {
    let j = from;
    while (j < text.length && CLOSER.test(text[j] ?? '') && spans[next]?.start !== j) j++;
    return j;
  };
  const atBreak = (j: number): boolean => j === text.length || /\s/u.test(text[j] ?? '');
  const cut = (end: number): void => {
    ranges.push([start, end]);
    start = end;
  };
  while (i < text.length) {
    const span = spans[next];
    if (span !== undefined && i >= span.start) {
      i = span.end;
      wordFrom = span.end;
      next++;
      if (span.quoted && TERMINATOR.test(text[span.end - 2] ?? '')) {
        const after = skipClosers(i);
        if (atBreak(after) && capitalFollows(text, after)) {
          cut(after);
          i = after;
        }
      }
      continue;
    }
    if (!TERMINATOR.test(text[i] ?? '')) {
      i++;
      continue;
    }
    const runStart = i;
    while (i < text.length && TERMINATOR.test(text[i] ?? '') && spans[next]?.start !== i) i++;
    const after = skipClosers(i);
    if (atBreak(after) && endsSentence(text, text.slice(runStart, i), runStart, after, Math.max(start, wordFrom))) {
      cut(after);
    }
    i = after;
  }
  ranges.push([start, text.length]);
  return ranges;
}

/** Counts syllables in a run of lowercase letters a to z. */
function letterSyllables(word: string): number {
  const known = SYLLABLE_EXCEPTIONS.get(word);
  if (known !== undefined) return known;
  for (const [suffix, extra] of SUFFIXES) {
    const stem = word.slice(0, word.length - suffix.length);
    if (word.endsWith(suffix) && stem.length > 1 && /[aeiouy]/.test(stem)) return letterSyllables(stem) + extra;
  }
  for (const prefix of PREFIXES) {
    const rest = word.slice(prefix.length);
    if (word.startsWith(prefix) && rest.length > 1 && /[aeiouy]/.test(rest)) return 1 + letterSyllables(rest);
  }
  // "y" before a vowel is a consonant at the start of a word or after a vowel, as in "you" and "player".
  const marked = word.replace(/(^|[aeiou])y(?=[aeiou])/g, '$1_');
  let count = marked.match(/[aeiouy]+/g)?.length ?? 0;
  if (count > 1 && silentEnding(marked)) count--;
  if (/[aeiouy]ing$/.test(marked)) count++; // "going", "being", "trying"
  count += marked.match(/[^cghlnst_]i[ao]|[^gq_]ua/g)?.length ?? 0; // "radio", "period", "usual"
  return Math.max(1, count);
}

/**
 * A final "e", "es", or "ed" that adds no syllable: "page", "names", "typed". The "le" and
 * "re" of "table" and "centre", the "es" of "pages" and "boxes", and the "ed" of "wanted"
 * and "added" are spoken.
 */
function silentEnding(word: string): boolean {
  if (/[^aeiouy]e$/.test(word)) return !/[^aeiouy][lr]e$/.test(word);
  if (/[^aeiouy]es$/.test(word)) return !/(?:[cgsxz]|[cs]h)es$/.test(word) && !/[^aeiouy][lr]es$/.test(word);
  if (/[^aeiouy]ed$/.test(word)) return !/[td]ed$/.test(word);
  return false;
}

/**
 * Estimates the syllables in one word with English spelling rules, as Flesch-Kincaid tools
 * do. Accents are ignored, a run of other letters (such as Cyrillic or Chinese) counts as
 * one syllable, and every word has at least one.
 */
export function countSyllables(word: string): number {
  const plain = word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '');
  let total = 0;
  for (const run of plain.match(/\p{L}+/gu) ?? []) total += /^[a-z]+$/.test(run) ? letterSyllables(run) : 1;
  if (/[^aeiouy]n['’]t$/iu.test(word)) total++; // "isn't", "didn't"
  return Math.max(1, total);
}

interface Sentence {
  readonly text: string;
  readonly words: number;
  readonly syllables: number;
}

function parse(text: string, options: PlainLanguageOptions): Sentence[] {
  const spans = protectedSpans(text, options.domain);
  const sentences: Sentence[] = [];
  for (const [start, end] of sentenceRanges(text, spans)) {
    let words = 0;
    let syllables = 0;
    let rest = '';
    let position = start;
    for (const span of spans) {
      if (span.start < start || span.end > end) continue;
      rest += `${text.slice(position, span.start)} `;
      position = span.end;
      words++;
      syllables++;
    }
    rest += text.slice(position, end);
    for (const token of rest.split(/[\s—–]+/u)) {
      if (!/[\p{L}\p{N}]/u.test(token)) continue;
      words++;
      syllables += countSyllables(token);
    }
    if (words > 0) sentences.push({ text: text.slice(start, end).trim(), words, syllables });
  }
  return sentences;
}

/** Splits text into trimmed sentences, with the rules that checkPlainLanguage() uses. */
export function splitSentences(text: string, options: PlainLanguageOptions = {}): string[] {
  return parse(text, options).map((sentence) => sentence.text);
}

/**
 * Checks that text is Plain_Language: a Flesch-Kincaid grade of at most PLAIN_GRADE_MAX,
 * where grade = 0.39 × words per sentence + 11.8 × syllables per word − 15.59. Each quoted
 * label, such as "Continue", and each appearance of options.domain counts as one word of
 * one syllable, because the User needs the Page's own words to find things. The grade is
 * one division of whole numbers, so a text at exactly PLAIN_GRADE_MAX passes.
 */
export function checkPlainLanguage(text: string, options: PlainLanguageOptions = {}): PlainLanguageResult {
  const sentences = parse(text, options);
  const words = sentences.reduce((sum, sentence) => sum + sentence.words, 0);
  const syllables = sentences.reduce((sum, sentence) => sum + sentence.syllables, 0);
  const count = sentences.length;
  const grade =
    words === 0 ? Number.NaN : (39 * words * words + 1180 * syllables * count - 1559 * words * count) / (100 * words * count);
  return {
    ok: words > 0 && grade <= PLAIN_GRADE_MAX,
    grade,
    sentences: sentences.map((sentence) => sentence.text),
    wordCount: words,
    syllableCount: syllables,
  };
}
