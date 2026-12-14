import { describe, expect, it } from '@jest/globals';

import { InMemoryCache } from './in-memory-cache';

describe('InMemoryCache', () => {
  it('stores values until they expire', () => {
    let now = 0;
    const cache = new InMemoryCache(10, () => now);
    cache.set('key', { value: 1 }, 100);

    expect(cache.get('key')).toEqual({ value: 1 });
    now = 100;
    expect(cache.get('key')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('evicts the least recently used entry beyond its bound', () => {
    const cache = new InMemoryCache(2);
    cache.set('a', 1, 1_000);
    cache.set('b', 2, 1_000);
    cache.get('a');
    cache.set('c', 3, 1_000);

    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.size).toBe(2);
  });

  it('deletes entries', () => {
    const cache = new InMemoryCache(2);
    cache.set('a', 1, 1_000);
    cache.delete('a');

    expect(cache.get('a')).toBeUndefined();
  });
});
