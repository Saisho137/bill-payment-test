import { createHash, timingSafeEqual } from 'node:crypto';

import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { PROBLEM_CONTENT_TYPE, titleForStatus } from './problem-details';

export const ORIGIN_VERIFY_HEADER = 'x-origin-verify';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Only CloudFront knows the shared secret it adds to every origin request, so the API rejects
 * traffic that reaches the instance directly. It runs before anything else (Swagger, unknown
 * routes, throttling, body parsing), so nothing is reachable without the secret. No secret
 * configured (local development) means no check.
 */
export function originVerify(secret: string | undefined): RequestHandler {
  if (!secret) {
    return (_req, _res, next) => next();
  }
  const expected = digest(secret);
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers[ORIGIN_VERIFY_HEADER];
    // Hashing first gives equal-length buffers, as timingSafeEqual requires
    if (typeof header === 'string' && timingSafeEqual(digest(header), expected)) {
      next();
      return;
    }
    res
      .status(403)
      .type(PROBLEM_CONTENT_TYPE)
      .send(
        JSON.stringify({
          type: 'about:blank',
          title: titleForStatus(403),
          status: 403,
          detail: 'Direct access to the origin is not allowed',
          code: 'FORBIDDEN'
        })
      );
  };
}
