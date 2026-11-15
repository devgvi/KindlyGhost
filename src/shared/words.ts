/**
 * Turns text into lowercase words split by single spaces. camelCase is split, and "-", "_",
 * and other punctuation become spaces, so "cardNumber", "card-number", and "Card number:"
 * all read "card number".
 */
export function normalizeWords(text: string): string {
  return text
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * True when the text holds any entry of a word list as whole words, in any letter case
 * (design.md "Tunable values"). An entry may be several words, such as "card number".
 */
export function matchesWordList(text: string, words: readonly string[]): boolean {
  const haystack = ` ${normalizeWords(text)} `;
  return words.some((entry) => {
    const needle = normalizeWords(entry);
    return needle !== '' && haystack.includes(` ${needle} `);
  });
}
