import type { Clock } from '../../application/clock.port';

export const systemClock: Clock = { now: () => new Date() };
