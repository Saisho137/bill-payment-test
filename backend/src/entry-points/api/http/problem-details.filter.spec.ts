import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { type ArgumentsHost, BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';

import { ProductNotFoundError } from '../../../contexts/products/domain/product.errors';
import { TooManyPaymentAttemptsError } from '../../../contexts/transactions/domain/transaction.errors';
import { UnexpectedError } from '../../../shared/domain/domain-error';

import { DomainErrorException } from './domain-error.exception';
import { ProblemDetailsFilter } from './problem-details.filter';

describe('ProblemDetailsFilter', () => {
  const json = jest.fn<(body: unknown) => void>();
  const type = jest.fn((_contentType: string) => ({ json }));
  const status = jest.fn((_code: number) => ({ type }));
  let request: { originalUrl: string; id?: unknown };

  const hostFor = (): ArgumentsHost =>
    ({
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ status }) })
    }) as unknown as ArgumentsHost;

  const respond = (exception: unknown) => {
    new ProblemDetailsFilter().catch(exception, hostFor());
    return json.mock.calls[0]?.[0] as Record<string, unknown>;
  };

  // The filter logs 5xx errors on purpose; keep the test output readable
  beforeAll(() => {
    Logger.overrideLogger(false);
  });
  afterAll(() => {
    Logger.overrideLogger(['log', 'error', 'warn', 'debug', 'verbose']);
  });

  beforeEach(() => {
    request = { originalUrl: '/api/v1/products/x', id: 'trace-1' };
  });

  it('renders domain errors as problem+json with instance and trace id', () => {
    const body = respond(new DomainErrorException(new ProductNotFoundError('x')));

    expect(status).toHaveBeenCalledWith(404);
    expect(type).toHaveBeenCalledWith('application/problem+json');
    expect(body).toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
      instance: '/api/v1/products/x',
      traceId: 'trace-1'
    });
  });

  it('renders unexpected domain errors as 500', () => {
    expect(respond(new DomainErrorException(new UnexpectedError('db down')))).toMatchObject({
      status: 500,
      code: 'UNEXPECTED_ERROR'
    });
  });

  it('logs an unexpected error once, with its cause and the request path', () => {
    const error = jest.spyOn(Logger.prototype, 'error');
    const cause = new Error('connection refused');

    respond(new DomainErrorException(new UnexpectedError('db down', cause)));

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith({ err: cause, path: '/api/v1/products/x' }, 'db down');
  });

  it('does not log client errors', () => {
    const error = jest.spyOn(Logger.prototype, 'error');

    respond(new DomainErrorException(new ProductNotFoundError('x')));

    expect(error).not.toHaveBeenCalled();
  });

  it('lists validation messages', () => {
    const body = respond(new BadRequestException(['email must be an email', 'quantity too big']));

    expect(body).toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
      detail: 'The request is invalid',
      errors: ['email must be an email', 'quantity too big']
    });
  });

  it('keeps the message of other HTTP exceptions', () => {
    expect(respond(new NotFoundException('Cannot GET /nope'))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      detail: 'Cannot GET /nope'
    });
  });

  it('adds Retry-After to domain rate limits', () => {
    const setHeader = jest.fn();
    const response = { status, setHeader };
    new ProblemDetailsFilter().catch(
      new DomainErrorException(new TooManyPaymentAttemptsError(120)),
      {
        switchToHttp: () => ({ getRequest: () => request, getResponse: () => response })
      } as unknown as ArgumentsHost
    );

    expect(setHeader).toHaveBeenCalledWith('Retry-After', '120');
    expect(status).toHaveBeenCalledWith(429);
  });

  it('renders rate limiting as 429', () => {
    expect(respond(new ThrottlerException())).toMatchObject({
      status: 429,
      code: 'TOO_MANY_REQUESTS'
    });
  });

  it('honours client errors raised by Express middleware (e.g. body too large)', () => {
    expect(respond({ status: 413, message: 'request entity too large' })).toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE'
    });
  });

  it('turns anything else into a generic 500 without a trace id when none was assigned', () => {
    request = { originalUrl: '/x' };

    expect(respond(new Error('boom'))).toMatchObject({
      status: 500,
      detail: 'An unexpected error occurred',
      traceId: undefined
    });
  });

  it('uses a generic code for unmapped statuses', () => {
    expect(respond({ status: 418 })).toMatchObject({ status: 418, code: 'HTTP_418' });
  });
});
