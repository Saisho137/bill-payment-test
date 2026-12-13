import type { RateLimitDecision, RateLimiter } from '../../application/rate-limiter.port';
import { InMemoryCache } from '../cache/in-memory-cache';

interface Window {
  hits: number;
  readonly resetAt: number;
}

/** Fixed windows kept in a bounded in-memory cache */
export class InMemoryRateLimiter implements RateLimiter {
  private readonly windows: InMemoryCache;

  constructor(
    maxKeys: number,
    private readonly now: () => number = Date.now
  ) {
    this.windows = new InMemoryCache(maxKeys, now);
  }

  consume(key: string, limit: number, windowMs: number): RateLimitDecision {
    const now = this.now();
    const window = this.windows.get<Window>(key) ?? { hits: 0, resetAt: now + windowMs };
    window.hits += 1;
    this.windows.set(key, window, window.resetAt - now);
    return {
      allowed: window.hits <= limit,
      retryAfterSeconds: Math.max(0, Math.ceil((window.resetAt - now) / 1000))
    };
  }
}
