import { describe, expect, it, jest } from '@jest/globals';

import { readItem, writeItem } from './safe-storage';

describe('safe storage', () => {
  it('reads, writes and removes values', () => {
    writeItem(localStorage, 'key', 'value');
    expect(readItem(localStorage, 'key')).toBe('value');

    writeItem(localStorage, 'key', null);
    expect(readItem(localStorage, 'key')).toBeNull();
  });

  it('swallows storage errors (blocked site data, private mode, quota)', () => {
    const broken = {
      getItem: jest.fn(() => {
        throw new Error('SecurityError');
      }),
      setItem: jest.fn(() => {
        throw new Error('QuotaExceededError');
      }),
      removeItem: jest.fn(() => {
        throw new Error('SecurityError');
      })
    } as unknown as Storage;

    expect(readItem(broken, 'key')).toBeNull();
    expect(() => writeItem(broken, 'key', 'value')).not.toThrow();
    expect(() => writeItem(broken, 'key', null)).not.toThrow();
  });
});
