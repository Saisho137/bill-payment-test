import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Params } from 'nestjs-pino';

import type { AppConfig } from '../../../config/app-config';
import { sanitize } from '../../security/sensitive-data';

export const REQUEST_ID_HEADER = 'x-request-id';

// Only accept ids that cannot inject anything into the logs
const SAFE_REQUEST_ID = /^[\w-]{8,64}$/;

/** Reuses a safe incoming X-Request-Id (or creates one) and echoes it back for correlation. */
export function resolveRequestId(request: IncomingMessage, response: ServerResponse): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  const id =
    typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  response.setHeader('X-Request-Id', id);
  return id;
}

export const isHealthCheck = (url: string | undefined): boolean =>
  url?.startsWith('/api/health') ?? false;

export function buildLoggerOptions(config: AppConfig): Params {
  // Stack traces only help locally; elsewhere they expose paths and library versions
  const options = { includeStack: config.nodeEnv === 'development' };
  return {
    pinoHttp: {
      level: config.logLevel,
      genReqId: resolveRequestId,
      autoLogging: { ignore: (request) => isHealthCheck(request.url) },
      // Every log entry (request headers, bodies, error causes...) goes through the sanitizer
      formatters: { log: (entry) => sanitize(entry, options) },
      // Runs after `formatters.log`, so it may receive an already sanitized object
      serializers: { err: (error: unknown) => sanitize(error, options) }
    }
  };
}
