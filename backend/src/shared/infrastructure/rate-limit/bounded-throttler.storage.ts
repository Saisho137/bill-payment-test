import type { ThrottlerStorage } from '@nestjs/throttler';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

interface Window {
  hits: number;
  expiresAt: number;
  blockedUntil: number;
}

const toSeconds = (milliseconds: number): number => Math.max(0, Math.ceil(milliseconds / 1000));

/**
 * In-process fixed-window counters with a hard size limit. The default throttler storage is an
 * unbounded Map: a flood of distinct keys (spoofed sessions, many IPs) could exhaust the memory.
 * Here the least recently used client is evicted first. No Redis on purpose (infra budget, a
 * single instance); scaling out means swapping this adapter for a shared store.
 */
export class BoundedThrottlerStorage implements ThrottlerStorage {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly maxKeys: number,
    private readonly now: () => number = Date.now
  ) {}

  get size(): number {
    return this.windows.size;
  }

  increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number
  ): Promise<ThrottlerStorageRecord> {
    const now = this.now();
    const window = this.take(key) ?? { hits: 0, expiresAt: now + ttl, blockedUntil: 0 };
    if (window.expiresAt <= now) {
      window.hits = 0;
      window.expiresAt = now + ttl;
    }
    window.hits += 1;
    if (window.blockedUntil <= now && window.hits > limit) {
      window.blockedUntil = now + blockDuration;
    }
    this.put(key, window);
    return Promise.resolve({
      totalHits: window.hits,
      timeToExpire: toSeconds(window.expiresAt - now),
      isBlocked: window.blockedUntil > now,
      timeToBlockExpire: toSeconds(window.blockedUntil - now)
    });
  }

  /** Removing and re-inserting keeps the Map ordered from least to most recently used */
  private take(key: string): Window | undefined {
    const window = this.windows.get(key);
    this.windows.delete(key);
    return window;
  }

  private put(key: string, window: Window): void {
    this.windows.set(key, window);
    for (const oldest of this.windows.keys()) {
      if (this.windows.size <= this.maxKeys) {
        break;
      }
      this.windows.delete(oldest);
    }
  }
}
