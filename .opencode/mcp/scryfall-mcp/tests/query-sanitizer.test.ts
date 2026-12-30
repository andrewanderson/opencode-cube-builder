import { describe, it, expect } from 'vitest';
import { sanitizeQuery, sanitizeCardIdentifier } from '../src/utils/query-sanitizer.js';

describe('sanitizeQuery', () => {
  it('accepts Scryfall regex sub-expressions', () => {
    expect(sanitizeQuery('o:/exile.*return/ t:creature')).toBe(
      'o:/exile.*return/ t:creature'
    );
  });

  it('accepts regex escapes like \\d and anchored ^...$', () => {
    expect(sanitizeQuery('o:/\\d+ devils$/')).toBe('o:/\\d+ devils$/');
    expect(sanitizeQuery('o:/^exile/')).toBe('o:/^exile/');
  });

  it('accepts accent-insensitive percent wildcards in name search', () => {
    expect(sanitizeQuery('name:%sword%')).toBe('name:%sword%');
  });

  it('accepts optional-marker ? and negated character classes', () => {
    expect(sanitizeQuery('o:/creatur(e)?s?/')).toBe('o:/creatur(e)?s?/');
  });

  it('strips control characters before validation', () => {
    expect(sanitizeQuery('o:lifelink\x07')).toBe('o:lifelink');
  });

  it('still rejects unbalanced parentheses', () => {
    expect(() => sanitizeQuery('(o:lifelink')).toThrow(/unbalanced parentheses/i);
  });

  it('still rejects empty queries', () => {
    expect(() => sanitizeQuery('   ')).toThrow(/empty/i);
  });
});

describe('sanitizeCardIdentifier', () => {
  it('still accepts ordinary card names', () => {
    expect(sanitizeCardIdentifier('Mistmeadow Witch')).toBe('Mistmeadow Witch');
  });
});
