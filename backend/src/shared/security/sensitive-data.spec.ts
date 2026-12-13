import { describe, expect, it } from '@jest/globals';

import {
  isSensitiveKey,
  maskEmail,
  maskTail,
  REDACTED,
  sanitize,
  sanitizeError,
  scrubText
} from './sensitive-data';

describe('isSensitiveKey', () => {
  it.each([
    'authorization',
    'Authorization',
    'x-origin-verify',
    'cardToken',
    'acceptance_token',
    'customerEmail',
    'legal-id',
    'phone_number',
    'integritySecret',
    'cvc'
  ])('%s is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  it.each(['id', 'sku', 'status', 'quantity', 'cardBrand', 'lastFour', 'number'])(
    '%s is not sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    }
  );
});

describe('scrubText', () => {
  it.each([
    ['failed for ana.perez+test@mail.example.co', 'failed for [EMAIL]'],
    ['card 4242 4242 4242 4242 declined', 'card [PAN] declined'],
    ['card 4111-1111-1111-1111', 'card [PAN]'],
    ['Authorization: Bearer abc.def-123', `Authorization: Bearer ${REDACTED}`],
    ['key prv_test_AbC123xyz789 rejected', 'key [KEY] rejected'],
    ['connect postgresql://app:secret@db:5432/x failed', 'connect [CONNECTION_STRING] failed'],
    ['order 123456 for 3 units', 'order 123456 for 3 units']
  ])('%p → %p', (input, expected) => {
    expect(scrubText(input)).toBe(expected);
  });
});

describe('sanitizeError', () => {
  const error = Object.assign(new Error('timeout calling ana@mail.com', { cause: 'socket' }), {
    code: 'ETIMEDOUT'
  });

  it('keeps type, scrubbed message, code and cause, without the stack', () => {
    expect(sanitizeError(error)).toEqual({
      type: 'Error',
      message: 'timeout calling [EMAIL]',
      code: 'ETIMEDOUT',
      cause: 'socket'
    });
  });

  it('includes the stack only when asked (local development)', () => {
    expect(sanitizeError(error, { includeStack: true })).toHaveProperty('stack');
  });

  it('sanitizes nested causes', () => {
    const wrapped = new TypeError('outer', { cause: new Error('inner for 4242424242424242') });

    expect(sanitizeError(wrapped)).toEqual({
      type: 'TypeError',
      message: 'outer',
      cause: { type: 'Error', message: 'inner for [PAN]' }
    });
  });

  it('handles thrown non-errors', () => {
    expect(sanitizeError('raw ana@mail.com')).toBe('raw [EMAIL]');
    expect(sanitizeError(42)).toBe('[non-error value]');
  });
});

describe('sanitize', () => {
  it('redacts sensitive keys at any depth and scrubs free text', () => {
    const input = {
      id: 'tx-1',
      customer: { email: 'ana@mail.com', fullName: 'Ana Pérez', legalId: '1020304050' },
      payment: { cardToken: 'tok_test_123', cardBrand: 'VISA', lastFour: '4242' },
      headers: { authorization: 'Bearer abc', 'content-type': 'application/json' },
      note: 'call me at ana@mail.com',
      items: [{ phone: '3001234567', quantity: 2 }],
      empty: { email: null }
    };

    expect(sanitize(input)).toEqual({
      id: 'tx-1',
      customer: { email: REDACTED, fullName: REDACTED, legalId: REDACTED },
      payment: { cardToken: REDACTED, cardBrand: 'VISA', lastFour: '4242' },
      headers: { authorization: REDACTED, 'content-type': 'application/json' },
      note: 'call me at [EMAIL]',
      items: [{ phone: REDACTED, quantity: 2 }],
      empty: { email: null }
    });
  });

  it('never mutates its input', () => {
    const input = { email: 'ana@mail.com' };

    sanitize(input);

    expect(input.email).toBe('ana@mail.com');
  });

  it('turns errors into safe objects and keeps primitives and dates', () => {
    const date = new Date('2026-12-01T00:00:00Z');

    expect(sanitize({ err: new Error('boom'), count: 3, ok: true, at: date })).toEqual({
      err: { type: 'Error', message: 'boom' },
      count: 3,
      ok: true,
      at: date
    });
  });

  it('survives circular references, deep nesting and binary data', () => {
    const circular: Record<string, unknown> = { name: 'loop' };
    circular['self'] = circular;
    let deep: Record<string, unknown> = { leaf: true };
    for (let level = 0; level < 10; level += 1) {
      deep = { next: deep };
    }

    const result = sanitize({ circular, deep, buffer: Buffer.from('x') });

    expect(result.circular).toEqual({ name: 'loop', self: '[CIRCULAR]' });
    expect(JSON.stringify(result.deep)).toContain('[MAX_DEPTH]');
    expect(result.buffer).toBe('[BINARY]');
  });

  it('returns undefined and null untouched', () => {
    expect(sanitize(undefined)).toBeUndefined();
    expect(sanitize(null)).toBeNull();
  });
});

describe('masking helpers', () => {
  it.each([
    ['ana.perez@gmail.com', 'a***@g***.com'],
    ['x@localhost', 'x***@l***'],
    ['broken', 'b***@***']
  ])('maskEmail(%p) → %p', (email, expected) => {
    expect(maskEmail(email)).toBe(expected);
  });

  it.each([
    ['3001234567', 4, '******4567'],
    ['1020304050', 2, '********50'],
    ['123', 4, '***']
  ])('maskTail(%p, %p) → %p', (value, visible, expected) => {
    expect(maskTail(value, visible)).toBe(expected);
  });

  it('shows the last 4 characters by default', () => {
    expect(maskTail('1020304050')).toBe('******4050');
  });
});
