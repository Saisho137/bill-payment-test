import { describe, expect, it, jest } from '@jest/globals';

import { ResilientHttpClient, type RetryPolicy } from './resilient-http-client';

const POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 100,
  maxDelayMs: 1_000,
  timeoutMs: 500,
  budgetMs: 5_000
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const setup = (responses: Array<Response | Error>, policy = POLICY) => {
  const fetchMock = jest.fn<typeof fetch>();
  responses.forEach((response) =>
    response instanceof Response
      ? fetchMock.mockResolvedValueOnce(response)
      : fetchMock.mockRejectedValueOnce(response)
  );
  const sleeps: number[] = [];
  let now = 0;
  const client = new ResilientHttpClient(policy, {
    fetch: fetchMock,
    random: () => 0.5,
    sleep: (ms) => {
      sleeps.push(ms);
      now += ms;
      return Promise.resolve();
    },
    now: () => now
  });
  return { client, fetchMock, sleeps };
};

describe('ResilientHttpClient', () => {
  it('returns the parsed JSON body and sends JSON with a timeout signal', async () => {
    const { client, fetchMock } = setup([json({ ok: true })]);

    const response = await client.send({
      method: 'POST',
      url: 'https://gw.test/x',
      headers: { A: '1' },
      body: { b: 2 }
    });

    expect(response._unsafeUnwrap()).toEqual({ status: 200, body: { ok: true } });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init).toMatchObject({ method: 'POST', body: '{"b":2}' });
    expect(init?.headers).toMatchObject({
      A: '1',
      'Content-Type': 'application/json',
      Accept: 'application/json'
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('retries transient failures with exponential backoff and full jitter', async () => {
    const { client, sleeps } = setup([new Error('ECONNRESET'), json({}, 503), json({ ok: 1 })]);

    const response = await client.send({ method: 'GET', url: 'https://gw.test/x' });

    expect(response.isOk()).toBe(true);
    // random 0.5 × min(max, base·2^n): 50 then 100
    expect(sleeps).toEqual([50, 100]);
  });

  it('does not retry client errors and exposes their body', async () => {
    const { client, fetchMock } = setup([json({ error: 'bad' }, 422)]);

    const failure = (
      await client.send({ method: 'POST', url: 'https://gw.test/x' })
    )._unsafeUnwrapErr();

    expect(failure).toEqual({ kind: 'status', status: 422, body: { error: 'bad' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up after the maximum attempts', async () => {
    const { client, fetchMock } = setup([json({}, 500), json({}, 500), json({}, 500)]);

    expect(
      (await client.send({ method: 'GET', url: 'https://gw.test/x' }))._unsafeUnwrapErr()
    ).toMatchObject({
      kind: 'status',
      status: 500
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry when retries are disabled', async () => {
    const { client, fetchMock } = setup([json({}, 503)]);

    await client.send({ method: 'GET', url: 'https://gw.test/x' }, { retry: false });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('applies a per-request timeout instead of the policy one', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout');
    const { client } = setup([json({ ok: true })]);

    await client.send({ method: 'POST', url: 'https://gw.test/x' }, { timeoutMs: 9_000 });

    expect(timeout).toHaveBeenCalledWith(9_000);
    timeout.mockRestore();
  });

  it('stops retrying when the time budget would be exceeded', async () => {
    // The first delay is 50 ms: 50 + a 500 ms attempt would end past the 520 ms budget
    const { client, fetchMock } = setup([json({}, 503), json({}, 503)], {
      ...POLICY,
      budgetMs: 520
    });

    await client.send({ method: 'GET', url: 'https://gw.test/x' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('classifies a timeout', async () => {
    const timeout = new DOMException('timed out', 'TimeoutError');
    const { client } = setup([timeout], { ...POLICY, maxAttempts: 1 });

    expect(
      (await client.send({ method: 'GET', url: 'https://gw.test/x' }))._unsafeUnwrapErr()
    ).toEqual({ kind: 'timeout' });
  });

  it('describes non-Error rejections', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockRejectedValue('socket hang up');
    const client = new ResilientHttpClient({ ...POLICY, maxAttempts: 1 }, { fetch: fetchMock });

    expect(
      (await client.send({ method: 'GET', url: 'https://gw.test/x' }))._unsafeUnwrapErr()
    ).toEqual({
      kind: 'network',
      message: 'socket hang up'
    });
  });

  it('tolerates non-JSON bodies', async () => {
    const { client } = setup([new Response('plain text', { status: 200 })]);

    expect(
      (await client.send({ method: 'GET', url: 'https://gw.test/x' }))._unsafeUnwrap()
    ).toEqual({
      status: 200,
      body: null
    });
  });

  it('uses the real fetch, clock and timers by default', () => {
    const client = new ResilientHttpClient(POLICY);

    expect(client.backoffDelay(10)).toBeLessThanOrEqual(1_000);
  });

  it('waits with real timers when no sleep is injected', async () => {
    const fetchMock = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 503))
      .mockResolvedValueOnce(json({}));
    const client = new ResilientHttpClient({ ...POLICY, baseDelayMs: 1 }, { fetch: fetchMock });

    expect((await client.send({ method: 'GET', url: 'https://gw.test/x' })).isOk()).toBe(true);
  });
});
