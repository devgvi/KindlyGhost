/**
 * Microsoft_Marks that count in any letter case and also inside a longer word
 * (requirements.md glossary): "Microsoft", "Office Assistant", the paperclip emoji, and the
 * Office Assistant character names that are not everyday words.
 * Character names: https://en.wikipedia.org/wiki/Office_Assistant
 *
 * The other character names are everyday words or common names: The Dot, The Genius,
 * Office Logo, Mother Nature, Scribble, Will, F1, Links, Rocky, Merlin, Earl, Max, and
 * The Monkey King. They count only where text uses them as a character's name, which a
 * word search cannot tell, so reviewers check that by hand.
 */
export const MICROSOFT_MARKS: readonly string[] = [
  'Microsoft',
  'Office Assistant',
  'Clippit',
  'Clippy',
  'Hoverbot',
  'Kairu',
  'Power Pup',
  'Bosgrove',
  'Saeko Sensei',
  'Manma-chan',
  '📎',
];

/** Returns each entry of MICROSOFT_MARKS that the text contains, ignoring letter case. */
export function findMicrosoftMarks(text: string): string[] {
  const lower = text.toLowerCase();
  return MICROSOFT_MARKS.filter((mark) => lower.includes(mark.toLowerCase()));
}
