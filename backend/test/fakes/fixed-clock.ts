import type { Clock } from '../../src/shared/application/clock.port';

/** Controllable time for deterministic tests */
export class FixedClock implements Clock {
  constructor(private current = new Date('2026-12-13T10:00:00.000Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export const sequentialIds = (prefix = '00000000-0000-4000-8000-') => {
  let counter = 0;
  return { next: () => `${prefix}${String((counter += 1)).padStart(12, '0')}` };
};

export const plainFingerprinter = { fingerprint: (value: string) => `fp(${value})` };
