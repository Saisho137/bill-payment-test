import type { IncomingMessage, ServerResponse } from 'node:http';

import { describe, expect, it, jest } from '@jest/globals';
import pino, { type LoggerOptions } from 'pino';

import type { AppConfig } from '../../../config/app-config';

import { buildLoggerOptions, isHealthCheck, resolveRequestId } from './logger.options';

const UUID = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

const exchange = (requestId?: string) => {
  const setHeader = jest.fn();
  const request = { headers: requestId ? { 'x-request-id': requestId } : {} } as IncomingMessage;
  return { request, response: { setHeader } as unknown as ServerResponse, setHeader };
};

describe('resolveRequestId', () => {
  it('reuses a safe incoming id and echoes it', () => {
    const { request, response, setHeader } = exchange('client-trace-1234');

    expect(resolveRequestId(request, response)).toBe('client-trace-1234');
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'client-trace-1234');
  });

  it.each([undefined, 'bad id\nwith newline', 'x'.repeat(65)])(
    'generates a UUID when the incoming id is %p',
    (incoming) => {
      const { request, response } = exchange(incoming);

      expect(resolveRequestId(request, response)).toMatch(UUID);
    }
  );
});

describe('isHealthCheck', () => {
  it.each([
    ['/api/health', true],
    ['/api/health/ready', true],
    ['/api/v1/products', false],
    [undefined, false]
  ])('%p → %p', (url, expected) => {
    expect(isHealthCheck(url)).toBe(expected);
  });
});

describe('buildLoggerOptions', () => {
  /** Real pino with the generated options, writing to memory */
  const logWith = (nodeEnv: AppConfig['nodeEnv'], entry: object, message: string) => {
    const { pinoHttp } = buildLoggerOptions({ logLevel: 'info', nodeEnv } as AppConfig) as {
      pinoHttp: LoggerOptions;
    };
    const lines: string[] = [];
    const logger = pino(pinoHttp, { write: (line: string) => lines.push(line) });
    logger.error(entry, message);
    return JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
  };

  it('sanitizes every entry: headers, personal data and error messages', () => {
    const line = logWith(
      'production',
      {
        req: { headers: { authorization: 'Bearer secret', 'x-origin-verify': 'shh' } },
        customer: { email: 'ana@mail.com' },
        err: new Error('declined for ana@mail.com')
      },
      'payment failed'
    );

    expect(line).toMatchObject({
      level: 50,
      msg: 'payment failed',
      req: { headers: { authorization: '[REDACTED]', 'x-origin-verify': '[REDACTED]' } },
      customer: { email: '[REDACTED]' },
      err: { type: 'Error', message: 'declined for [EMAIL]' }
    });
    expect(line['err']).not.toHaveProperty('stack');
  });

  it('keeps stack traces only in local development', () => {
    const line = logWith('development', { err: new Error('boom') }, 'failed');

    expect(line['err']).toHaveProperty('stack');
  });
});
