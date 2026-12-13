import { BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

const UUID_V4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

/** Reads and validates the mandatory `Idempotency-Key` header (a client-generated UUID v4) */
export function readIdempotencyKey(request: Pick<Request, 'headers'>): string {
  const value = request.headers['idempotency-key'];
  if (typeof value !== 'string' || !UUID_V4.test(value)) {
    throw new BadRequestException(['Idempotency-Key header must be a UUID v4']);
  }
  return value.toLowerCase();
}

export const IdempotencyKey = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  readIdempotencyKey(context.switchToHttp().getRequest<Request>())
);
