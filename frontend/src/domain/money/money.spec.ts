import { describe, expect, it } from '@jest/globals';

import { formatMoney } from './money';

/** Intl inserts non-breaking spaces; normalize them to compare readable strings */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('formatMoney', () => {
  it('formats Colombian pesos from cents without decimals', () => {
    expect(plain(formatMoney(349_900_00, 'COP'))).toBe('$ 349.900');
  });

  it('keeps two decimals for other currencies', () => {
    expect(plain(formatMoney(12_345, 'USD', 'en-US'))).toBe('$123.45');
  });

  it('reuses the formatter for the same locale and currency', () => {
    expect(formatMoney(100, 'COP')).toBe(formatMoney(100, 'COP'));
  });
});
