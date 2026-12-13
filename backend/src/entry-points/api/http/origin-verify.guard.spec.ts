import { describe, expect, it } from '@jest/globals';
import { type ExecutionContext, ForbiddenException } from '@nestjs/common';

import type { AppConfig } from '../../../config/app-config';

import { OriginVerifyGuard } from './origin-verify.guard';

const SECRET = 's'.repeat(40);

const contextWith = (headers: Record<string, unknown>): ExecutionContext =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers }) }) }) as unknown as ExecutionContext;

const guard = (originVerifySecret?: string) =>
  new OriginVerifyGuard({ originVerifySecret } as AppConfig);

describe('OriginVerifyGuard', () => {
  it('lets everything through when no secret is configured (local development)', () => {
    expect(guard().canActivate(contextWith({}))).toBe(true);
  });

  it('accepts requests carrying the shared secret', () => {
    expect(guard(SECRET).canActivate(contextWith({ 'x-origin-verify': SECRET }))).toBe(true);
  });

  it.each([
    ['missing', {}],
    ['wrong', { 'x-origin-verify': 'wrong-secret' }],
    ['repeated', { 'x-origin-verify': [SECRET, SECRET] }]
  ])('rejects a %s header', (_case, headers) => {
    expect(() => guard(SECRET).canActivate(contextWith(headers))).toThrow(ForbiddenException);
  });
});
