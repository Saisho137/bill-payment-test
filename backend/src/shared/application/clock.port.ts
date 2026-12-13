/** Time as a dependency: use cases and adapters never call Date.now() directly (testability) */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('Clock');

export const systemClock: Clock = { now: () => new Date() };
