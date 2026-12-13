import { createHash } from 'node:crypto';

/**
 * Integrity signature the gateway requires on every charge: SHA-256 (hex) of
 * reference + amount in cents + currency + integrity secret, without separators.
 * Computed only on the backend: the secret never reaches the browser.
 */
export const integritySignature = (
  reference: string,
  amountInCents: number,
  currency: string,
  secret: string
): string =>
  createHash('sha256').update(`${reference}${amountInCents}${currency}${secret}`).digest('hex');
