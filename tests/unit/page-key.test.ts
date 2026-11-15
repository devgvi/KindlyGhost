// Checks the Page_Key rule (design.md "Tunable values"). Criteria: 2.6, 8.15.
import { describe, expect, it } from 'vitest';
import { pageKeyOf } from '../../src/shared/page-key.ts';

const keyOf = (url: string): string => pageKeyOf(new URL(url));

describe('pageKeyOf', () => {
  it('keeps the root path "/"', () => {
    expect(keyOf('https://example.com/')).toBe('https://example.com/');
    expect(keyOf('https://example.com')).toBe('https://example.com/');
  });

  it('removes a trailing slash from any other path', () => {
    expect(keyOf('https://example.com/apply/')).toBe('https://example.com/apply');
    expect(keyOf('https://example.com/apply')).toBe('https://example.com/apply');
    expect(keyOf('https://example.com/apply/step/')).toBe('https://example.com/apply/step');
  });

  it('drops the query and the fragment, so tokens in them never reach storage', () => {
    expect(keyOf('https://example.com/reset/?token=abc123#top')).toBe('https://example.com/reset');
  });

  it('follows the URL rules for letter case and ports', () => {
    expect(keyOf('https://EXAMPLE.com:443/Apply')).toBe('https://example.com/Apply');
    expect(keyOf('https://example.com:8443/apply')).toBe('https://example.com:8443/apply');
    expect(keyOf('http://example.com/apply')).not.toBe(keyOf('https://example.com/apply'));
  });
});
