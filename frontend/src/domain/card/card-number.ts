export type CardBrand = 'VISA' | 'MASTERCARD';

export const SUPPORTED_BRANDS: readonly CardBrand[] = ['VISA', 'MASTERCARD'];

export const digitsOnly = (value: string): string => value.replace(/\D/g, '');

/** Brand from the first digits (IIN ranges): Visa 4…, Mastercard 51–55 and 2221–2720 */
export function detectBrand(value: string): CardBrand | null {
  const digits = digitsOnly(value);
  if (digits.startsWith('4')) {
    return 'VISA';
  }
  const two = Number(digits.slice(0, 2));
  const four = Number(digits.slice(0, 4));
  if ((two >= 51 && two <= 55) || (digits.length >= 4 && four >= 2221 && four <= 2720)) {
    return 'MASTERCARD';
  }
  return null;
}

/** Luhn checksum: catches typos such as one wrong or two swapped digits */
export function passesLuhn(value: string): boolean {
  const digits = digitsOnly(value);
  if (digits.length === 0) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

const VALID_LENGTHS: Record<CardBrand, readonly number[]> = {
  VISA: [13, 16, 19],
  MASTERCARD: [16]
};

export const maxCardLength = (brand: CardBrand | null): number =>
  brand === 'MASTERCARD' ? 16 : 19;

export function isValidCardNumber(value: string): boolean {
  const digits = digitsOnly(value);
  const brand = detectBrand(digits);
  return brand !== null && VALID_LENGTHS[brand].includes(digits.length) && passesLuhn(digits);
}

/** "4242424242424242" → "4242 4242 4242 4242" (input formatting, capped by brand length) */
export function formatCardNumber(value: string): string {
  const digits = digitsOnly(value).slice(0, maxCardLength(detectBrand(value)));
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export const lastFour = (value: string): string => digitsOnly(value).slice(-4);
