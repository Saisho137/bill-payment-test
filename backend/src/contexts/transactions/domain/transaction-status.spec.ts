import { describe, expect, it } from '@jest/globals';

import { canTransition, isFinalStatus, keepsStock } from './transaction-status';

describe('transaction status machine', () => {
  it.each([
    ['PENDING', 'APPROVED', true],
    ['PENDING', 'DECLINED', true],
    ['PENDING', 'VOIDED', true],
    ['PENDING', 'ERROR', true],
    ['PENDING', 'PENDING', false],
    ['APPROVED', 'DECLINED', false],
    ['DECLINED', 'APPROVED', false],
    ['ERROR', 'PENDING', false]
  ] as const)('%s → %s allowed: %p', (from, to, allowed) => {
    expect(canTransition(from, to)).toBe(allowed);
  });

  it('only PENDING is not final', () => {
    expect(isFinalStatus('PENDING')).toBe(false);
    expect(isFinalStatus('VOIDED')).toBe(true);
  });

  it('only an approved payment keeps the stock', () => {
    expect(keepsStock('APPROVED')).toBe(true);
    expect(keepsStock('DECLINED')).toBe(false);
    expect(keepsStock('ERROR')).toBe(false);
  });
});
