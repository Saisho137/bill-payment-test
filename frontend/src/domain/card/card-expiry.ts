export interface CardExpiry {
  /** "01".."12" */
  readonly month: string;
  /** Two digits, as card networks print it */
  readonly year: string;
}

/** Input mask "MMYY" → "MM/YY" as the user types */
export function formatExpiry(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

export function parseExpiry(value: string): CardExpiry | null {
  const match = /^(\d{2})\/(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, month = '', year = ''] = match;
  const monthNumber = Number(month);
  return monthNumber >= 1 && monthNumber <= 12 ? { month, year } : null;
}

/** A card is valid through the last day of its expiry month */
export function isExpired(expiry: CardExpiry, today: Date): boolean {
  const year = 2000 + Number(expiry.year);
  const month = Number(expiry.month);
  const firstDayAfterExpiry = new Date(year, month, 1);
  return today >= firstDayAfterExpiry;
}

/** Rejects past dates and implausibly far futures (typos like 12/99) */
export function isValidExpiry(value: string, today: Date): boolean {
  const expiry = parseExpiry(value);
  if (!expiry || isExpired(expiry, today)) {
    return false;
  }
  return 2000 + Number(expiry.year) <= today.getFullYear() + 15;
}

export const isValidCvc = (value: string): boolean => /^\d{3}$/.test(value);
