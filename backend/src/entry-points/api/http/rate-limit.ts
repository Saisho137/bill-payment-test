import {
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata
} from '@nestjs/common';
import {
  ThrottlerGuard,
  type ThrottlerLimitDetail,
  type ThrottlerModuleOptions
} from '@nestjs/throttler';
import type { Response } from 'express';

import type { AppConfig } from '../../../config/app-config';
import { BoundedThrottlerStorage } from '../../../shared/infrastructure/rate-limit/bounded-throttler.storage';
import type { SessionTokenService } from '../../../shared/infrastructure/security/session-token.service';

import { readCookie } from './cookies';

const SESSION_ISSUANCE = 'rate-limit:session-issuance';
const PAYMENT_ATTEMPT = 'rate-limit:payment-attempt';

/** The throttler hands trackers an untyped request: only what we read */
interface TrackedRequest {
  readonly ip?: string;
  readonly headers?: { readonly cookie?: string };
}
const MINUTE = 60_000;

/** Marks the endpoint that creates sessions: it gets its own, much stricter, per-IP limit */
export const SessionIssuance = () => SetMetadata(SESSION_ISSUANCE, true);

/** Marks the payment endpoint: on top of the usual limits, few attempts per session */
export const PaymentAttempt = () => SetMetadata(PAYMENT_ATTEMPT, true);

const isSessionIssuance = (context: ExecutionContext): boolean =>
  Reflect.getMetadata(SESSION_ISSUANCE, context.getHandler()) === true;

const isPaymentAttempt = (context: ExecutionContext): boolean =>
  Reflect.getMetadata(PAYMENT_ATTEMPT, context.getHandler()) === true;

/**
 * Layered, in-memory rate limiting (no Redis: infra budget, single instance):
 * - `ip`: generous flood guard per viewer IP (mobile carriers put many users behind one IP).
 * - `session`: the everyday limit, per anonymous session. Falls back to the IP without one.
 * - `session-issue`: minting sessions is limited per IP, so rotating tokens does not help.
 * - `payment`: few payment attempts per session (card testing); the use case also limits per
 *   customer email, whatever session or IP is used.
 * Keys are HMAC fingerprints (no raw IPs or tokens in memory) and are global per client, not
 * per route as the library default.
 */
export function buildThrottlerOptions(
  config: AppConfig,
  sessions: SessionTokenService
): ThrottlerModuleOptions {
  const byIp = (request: TrackedRequest): Promise<string> =>
    Promise.resolve(`ip:${sessions.fingerprint(request.ip ?? 'unknown')}`);
  const bySession = (request: TrackedRequest): Promise<string> => {
    const session = sessions.verify(readCookie(request.headers?.cookie, config.session.cookieName));
    return session ? Promise.resolve(`session:${sessions.fingerprint(session.id)}`) : byIp(request);
  };
  const perClient = (_context: ExecutionContext, tracker: string, throttlerName: string) =>
    `${throttlerName}|${tracker}`;

  return {
    storage: new BoundedThrottlerStorage(config.rateLimit.maxTrackedClients),
    errorMessage: 'Too many requests, try again later',
    throttlers: [
      {
        name: 'ip',
        ttl: MINUTE,
        limit: config.rateLimit.ipPerMinute,
        getTracker: byIp,
        generateKey: perClient
      },
      {
        name: 'session',
        ttl: MINUTE,
        limit: config.rateLimit.sessionPerMinute,
        getTracker: bySession,
        generateKey: perClient,
        skipIf: isSessionIssuance
      },
      {
        name: 'session-issue',
        ttl: 10 * MINUTE,
        limit: config.rateLimit.sessionIssuePer10Minutes,
        getTracker: byIp,
        generateKey: perClient,
        skipIf: (context) => !isSessionIssuance(context)
      },
      {
        name: 'payment',
        ttl: 10 * MINUTE,
        limit: config.rateLimit.paymentPer10Minutes,
        getTracker: bySession,
        generateKey: perClient,
        skipIf: (context) => !isPaymentAttempt(context)
      }
    ]
  };
}

/**
 * Same guard, plus the standard `Retry-After` header (the library only sets `Retry-After-<name>`)
 * and `retryAfterSeconds` in the problem body, so clients can tell users how long to wait.
 */
@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  protected override throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail
  ): Promise<void> {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader('Retry-After', String(detail.timeToBlockExpire));
    throw new HttpException(
      {
        message: 'Too many requests, try again later',
        retryAfterSeconds: detail.timeToBlockExpire
      },
      HttpStatus.TOO_MANY_REQUESTS
    );
  }
}
