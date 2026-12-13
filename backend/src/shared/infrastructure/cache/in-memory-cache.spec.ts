import { describe, expect, it } from '@jest/globals';

import { InMemoryRateLimiter } from '../rate-limit/in-memory-rate-limiter';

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

describe('InMemoryRateLimiter', () => {
  it('allows up to the limit per window, then reports when to retry', () => {
    let now = 0;
    const limiter = new InMemoryRateLimiter(10, () => now);

    expect(limiter.consume('k', 2, 60_000)).toEqual({ allowed: true, retryAfterSeconds: 60 });
    expect(limiter.consume('k', 2, 60_000).allowed).toBe(true);
    now = 30_000;
    expect(limiter.consume('k', 2, 60_000)).toEqual({ allowed: false, retryAfterSeconds: 30 });
    now = 60_000;
    expect(limiter.consume('k', 2, 60_000).allowed).toBe(true);
  });

  it('uses the real clock by default', () => {
    expect(new InMemoryRateLimiter(1).consume('k', 1, 1_000).allowed).toBe(true);
  });
});
