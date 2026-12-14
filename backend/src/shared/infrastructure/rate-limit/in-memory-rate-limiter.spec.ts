import { describe, expect, it } from '@jest/globals';

import { InMemoryRateLimiter } from './in-memory-rate-limiter';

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
