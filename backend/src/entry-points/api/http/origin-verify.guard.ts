import { createHash, timingSafeEqual } from 'node:crypto';

import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable
} from '@nestjs/common';
import type { Request } from 'express';

import { APP_CONFIG, type AppConfig } from '../../../config/app-config';

export const ORIGIN_VERIFY_HEADER = 'x-origin-verify';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Only CloudFront knows the shared secret it adds to every origin request, so the API rejects
 * traffic that reaches the instance directly. Disabled when no secret is configured (local dev).
 */
@Injectable()
export class OriginVerifyGuard implements CanActivate {
  private readonly expected: Buffer | undefined;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.expected = config.originVerifySecret ? digest(config.originVerifySecret) : undefined;
  }

  canActivate(context: ExecutionContext): boolean {
    if (!this.expected) {
      return true;
    }
    const header = context.switchToHttp().getRequest<Request>().headers[ORIGIN_VERIFY_HEADER];
    // Hashing first gives equal-length buffers, as timingSafeEqual requires
    if (typeof header === 'string' && timingSafeEqual(digest(header), this.expected)) {
      return true;
    }
    throw new ForbiddenException('Direct access to the origin is not allowed');
  }
}
