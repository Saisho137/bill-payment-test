import { describe, expect, it } from '@jest/globals';

import { BoundedThrottlerStorage } from './bounded-throttler.storage';

const TTL = 60_000;

describe('BoundedThrottlerStorage', () => {
  const clock = () => {
    let now = 1_000_000;
    return { now: () => now, advance: (ms: number) => (now += ms) };
  };

  it('counts hits in a fixed window and blocks above the limit', async () => {
    const time = clock();
    const storage = new BoundedThrottlerStorage(10, time.now);

    await storage.increment('client', TTL, 2, TTL);
    await storage.increment('client', TTL, 2, TTL);
    const third = await storage.increment('client', TTL, 2, TTL);

    expect(third).toEqual({
      totalHits: 3,
      timeToExpire: 60,
      isBlocked: true,
      timeToBlockExpire: 60
    });
  });

  it('starts a new window once the previous one expires', async () => {
    const time = clock();
    const storage = new BoundedThrottlerStorage(10, time.now);
    await storage.increment('client', TTL, 1, TTL);
    await storage.increment('client', TTL, 1, TTL);

    time.advance(TTL + 1);
    const record = await storage.increment('client', TTL, 1, TTL);

    expect(record).toMatchObject({ totalHits: 1, isBlocked: false, timeToBlockExpire: 0 });
  });

  it('keeps blocking until the block duration ends, even if the window rolled over', async () => {
    const time = clock();
    const storage = new BoundedThrottlerStorage(10, time.now);
    await storage.increment('client', 1000, 1, 5000);
    await storage.increment('client', 1000, 1, 5000);

    time.advance(2000);
    const record = await storage.increment('client', 1000, 1, 5000);

    expect(record).toMatchObject({ isBlocked: true, timeToBlockExpire: 3 });
  });

  it('never keeps more clients than its bound, evicting the least recently used', async () => {
    const storage = new BoundedThrottlerStorage(2);
    await storage.increment('a', TTL, 5, TTL);
    await storage.increment('b', TTL, 5, TTL);
    await storage.increment('a', TTL, 5, TTL);
    await storage.increment('c', TTL, 5, TTL);

    expect(storage.size).toBe(2);
    expect((await storage.increment('a', TTL, 5, TTL)).totalHits).toBe(3);
    // `b` was the least recently used: it was evicted and starts again
    expect((await storage.increment('b', TTL, 5, TTL)).totalHits).toBe(1);
  });
});
