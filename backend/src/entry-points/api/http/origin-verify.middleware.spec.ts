import { describe, expect, it, jest } from '@jest/globals';
import type { Request, Response } from 'express';

import { originVerify } from './origin-verify.middleware';

const SECRET = 's'.repeat(40);

function run(secret: string | undefined, headers: Record<string, unknown>) {
  const res = {
    status: jest.fn().mockReturnThis(),
    type: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis()
  };
  const next = jest.fn();
  originVerify(secret)({ headers } as unknown as Request, res as unknown as Response, next);
  return { res, next };
}

describe('originVerify', () => {
  it('lets everything through when no secret is configured (local development)', () => {
    expect(run(undefined, {}).next).toHaveBeenCalled();
  });

  it('accepts requests carrying the shared secret', () => {
    expect(run(SECRET, { 'x-origin-verify': SECRET }).next).toHaveBeenCalled();
  });

  it.each([
    ['missing', {}],
    ['wrong', { 'x-origin-verify': 'wrong-secret' }],
    ['repeated', { 'x-origin-verify': [SECRET, SECRET] }]
  ])('rejects a %s header with a 403 problem', (_case, headers) => {
    const { res, next } = run(SECRET, headers);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.type).toHaveBeenCalledWith('application/problem+json');
    expect(JSON.parse(res.send.mock.calls[0]?.[0] as string)).toMatchObject({ code: 'FORBIDDEN' });
  });
});
