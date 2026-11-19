// Checks the README and the Kiro write-up: "Kindly Ghost" is the only product name, and
// neither file holds a Microsoft_Mark. Criteria: 15.4, 15.7, 16.13.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findMicrosoftMarks } from '../../src/shared/microsoft-marks.ts';

const files = ['README.md', 'docs/kiro-writeup.md'];

describe.each(files)('%s', (file) => {
  const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

  it('names the product Kindly Ghost', () => {
    expect(text).toContain('Kindly Ghost');
  });

  it('holds no Microsoft_Mark', () => {
    expect(findMicrosoftMarks(text)).toEqual([]);
  });
});
