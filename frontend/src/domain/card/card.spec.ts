import { describe, expect, it } from '@jest/globals';

import { formatExpiry, isExpired, isValidCvc, isValidExpiry, parseExpiry } from './card-expiry';
import {
  detectBrand,
  formatCardNumber,
  isValidCardNumber,
  lastFour,
  maxCardLength,
  passesLuhn
} from './card-number';

describe('card number', () => {
  it.each([
    ['4242 4242 4242 4242', 'VISA'],
    ['5105105105105100', 'MASTERCARD'],
    ['2221000000000009', 'MASTERCARD'],
    ['2720999999999996', 'MASTERCARD'],
    ['2720', 'MASTERCARD'],
    ['222', null],
    ['378282246310005', null],
    ['6011111111111117', null],
    ['', null]
  ])('detects the brand of %p as %p', (number, brand) => {
    expect(detectBrand(number)).toBe(brand);
  });

  it('validates the Luhn checksum', () => {
    expect(passesLuhn('4242424242424242')).toBe(true);
    expect(passesLuhn('4242424242424241')).toBe(false);
    expect(passesLuhn('')).toBe(false);
  });

  it.each([
    ['4242 4242 4242 4242', true],
    ['4111111111111111', true],
    ['5555555555554444', true],
    ['4242424242424241', false],
    ['424242424242', false],
    ['378282246310005', false],
    ['55555555555544440', false]
  ])('isValidCardNumber(%p) = %p', (number, valid) => {
    expect(isValidCardNumber(number)).toBe(valid);
  });

  it('formats in groups of four, capped by the brand length', () => {
    expect(formatCardNumber('4242a4242424242424242999')).toBe('4242 4242 4242 4242 424');
    expect(formatCardNumber('55555555555544449999')).toBe('5555 5555 5555 4444');
    expect(maxCardLength(null)).toBe(19);
    expect(lastFour('4242 4242 4242 1234')).toBe('1234');
  });
});

describe('card expiry and CVC', () => {
  const today = new Date('2026-12-13T10:00:00Z');

  it('masks the expiry as MM/YY', () => {
    expect(formatExpiry('1')).toBe('1');
    expect(formatExpiry('12')).toBe('12');
    expect(formatExpiry('1229')).toBe('12/29');
    expect(formatExpiry('12/299')).toBe('12/29');
  });

  it('parses valid months only', () => {
    expect(parseExpiry('12/29')).toEqual({ month: '12', year: '29' });
    expect(parseExpiry('13/29')).toBeNull();
    expect(parseExpiry('00/29')).toBeNull();
    expect(parseExpiry('1229')).toBeNull();
  });

  it('treats a card as valid through its expiry month', () => {
    expect(isExpired({ month: '12', year: '26' }, today)).toBe(false);
    expect(isExpired({ month: '11', year: '26' }, today)).toBe(true);
  });

  it.each([
    ['12/26', true],
    ['01/41', true],
    ['11/26', false],
    ['01/42', false],
    ['nope', false]
  ])('isValidExpiry(%p) = %p', (value, valid) => {
    expect(isValidExpiry(value, today)).toBe(valid);
  });

  it('accepts 3-digit CVCs', () => {
    expect(isValidCvc('123')).toBe(true);
    expect(isValidCvc('12')).toBe(false);
    expect(isValidCvc('12a')).toBe(false);
  });
});
