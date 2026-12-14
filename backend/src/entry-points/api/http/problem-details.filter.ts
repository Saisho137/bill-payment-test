import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { UnexpectedError } from '../../../shared/domain/domain-error';

import { DomainErrorException } from './domain-error.exception';
import {
  PROBLEM_CONTENT_TYPE,
  type ProblemDetails,
  problemFromDomainError,
  titleForStatus
} from './problem-details';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'TOO_MANY_REQUESTS'
};

/** Express errors (body-parser) expose the status on the error itself */
const statusOf = (exception: unknown): number | undefined => {
  if (typeof exception === 'object' && exception !== null && 'status' in exception) {
    const { status } = exception;
    return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
  }
  return undefined;
};

/** pino-http assigns the request id (see logger.options.ts) */
const traceIdOf = (request: Request): string | undefined =>
  typeof request.id === 'string' || typeof request.id === 'number' ? String(request.id) : undefined;

function problemFromHttpException(exception: HttpException): ProblemDetails {
  const status = exception.getStatus();
  const body = exception.getResponse();
  const messages =
    typeof body === 'object' && body !== null && 'message' in body ? body.message : body;
  const errors = Array.isArray(messages) ? messages.map(String) : undefined;
  const retryAfterSeconds =
    typeof body === 'object' &&
    body !== null &&
    'retryAfterSeconds' in body &&
    typeof body.retryAfterSeconds === 'number'
      ? body.retryAfterSeconds
      : undefined;
  return {
    type: 'about:blank',
    title: titleForStatus(status),
    status,
    detail: errors ? 'The request is invalid' : String(messages),
    code: CODE_BY_STATUS[status] ?? `HTTP_${status}`,
    ...(errors ? { errors } : {}),
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds })
  };
}

/** Unexpected domain errors wrap the real failure: log its cause and internal message instead */
function logContextOf(
  exception: unknown,
  problem: ProblemDetails
): { readonly err: unknown; readonly message: string } {
  if (
    exception instanceof DomainErrorException &&
    exception.domainError instanceof UnexpectedError
  ) {
    return { err: exception.domainError.cause, message: exception.domainError.message };
  }
  return { err: exception, message: problem.detail };
}

/** Every error leaves the API as RFC 9457 problem+json, without stack traces. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const problem = this.toProblem(exception);
    if (problem.status === 429 && typeof problem['retryAfterSeconds'] === 'number') {
      response.setHeader('Retry-After', String(problem['retryAfterSeconds']));
    }
    if (problem.status >= 500) {
      // Logged once, here; the logger sanitizes the entry (cause included) before writing it
      const { err, message } = logContextOf(exception, problem);
      this.logger.error({ err, path: request.originalUrl }, message);
    }

    response
      .status(problem.status)
      .type(PROBLEM_CONTENT_TYPE)
      .json({ ...problem, instance: request.originalUrl, traceId: traceIdOf(request) });
  }

  private toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof DomainErrorException) {
      return problemFromDomainError(exception.domainError);
    }
    if (exception instanceof HttpException) {
      return problemFromHttpException(exception);
    }
    const status = statusOf(exception);
    if (status !== undefined) {
      return problemFromHttpException(new HttpException(titleForStatus(status), status));
    }
    return problemFromDomainError(new UnexpectedError('Unhandled exception', exception));
  }
}
