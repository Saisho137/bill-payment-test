import { describe, expect, it } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';

import { readIdempotencyKey } from './idempotency-key.decorator';

describe('readIdempotencyKey', () => {
  it('returns a lower-cased UUID v4', () => {
    expect(
      readIdempotencyKey({ headers: { 'idempotency-key': '6F1C2A4E-3B5D-4C7E-9F10-1A2B3C4D5E6F' } })
    ).toBe('6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f');
  });

  it.each([undefined, 'abc', '6f1c2a4e-3b5d-1c7e-9f10-1a2b3c4d5e6f', ['a', 'b']])(
    'rejects %p',
    (value) => {
      expect(() => readIdempotencyKey({ headers: { 'idempotency-key': value } })).toThrow(
        BadRequestException
      );
    }
  );
});
