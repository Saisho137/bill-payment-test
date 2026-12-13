import { describe, expect, it } from '@jest/globals';

import { errAsync, okAsync } from '../../domain/result';

import { CircuitBreaker } from './circuit-breaker';

describe('CircuitBreaker', () => {
  const setup = () => {
    let now = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 2, openMs: 1_000 }, () => now);
    const fail = () =>
      breaker.execute(
        () => errAsync<number, string>('outage'),
        (e) => e === 'outage',
        () => 'open'
      );
    const reject = () =>
      breaker.execute(
        () => errAsync<number, string>('rejected'),
        (e) => e === 'outage',
        () => 'open'
      );
    const succeed = () =>
      breaker.execute(
        () => okAsync<number, string>(1),
        () => true,
        () => 'open'
      );
    return { breaker, fail, reject, succeed, advance: (ms: number) => (now += ms) };
  };

  it('opens after consecutive failures and fails fast while open', async () => {
    const { breaker, fail, succeed } = setup();
    await fail();
    expect(breaker.state).toBe('CLOSED');
    await fail();

    expect(breaker.state).toBe('OPEN');
    expect((await succeed())._unsafeUnwrapErr()).toBe('open');
  });

  it('lets one trial through after the open period and closes on success', async () => {
    const { breaker, fail, succeed, advance } = setup();
    await fail();
    await fail();
    advance(1_000);

    expect(breaker.state).toBe('HALF_OPEN');
    expect((await succeed())._unsafeUnwrap()).toBe(1);
    expect(breaker.state).toBe('CLOSED');
  });

  it('re-opens when the trial fails and rejects calls while the trial is in flight', async () => {
    const { breaker, fail, succeed, advance } = setup();
    await fail();
    await fail();
    advance(1_000);

    const trial = fail();
    expect((await succeed())._unsafeUnwrapErr()).toBe('open');
    await trial;

    expect(breaker.state).toBe('OPEN');
  });

  it('treats business rejections as proof the dependency is up', async () => {
    const { breaker, fail, reject } = setup();
    await fail();
    await reject();
    await fail();

    expect(breaker.state).toBe('CLOSED');
  });

  it('uses the real clock by default', () => {
    expect(new CircuitBreaker({ failureThreshold: 1, openMs: 1 }).state).toBe('CLOSED');
  });
});
