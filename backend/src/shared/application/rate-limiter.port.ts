export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds: number;
}

/** Business-level limits (e.g. payment attempts per customer), independent from HTTP throttling */
export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): RateLimitDecision;
}

export const RATE_LIMITER = Symbol('RateLimiter');
