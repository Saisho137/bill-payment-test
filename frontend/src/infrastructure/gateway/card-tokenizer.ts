import { CompactEncrypt, importSPKI } from 'jose';

import { detectBrand, digitsOnly } from '@/domain/card/card-number';
import type { CardToken } from '@/domain/checkout/transaction';

export interface CardInput {
  readonly number: string;
  readonly cvc: string;
  /** "01".."12" */
  readonly expMonth: string;
  /** Two digits */
  readonly expYear: string;
  readonly holder: string;
}

/** Outbound port used by the checkout: card data in, gateway token out */
export interface CardTokenizer {
  tokenize(card: CardInput): Promise<CardToken>;
}

/** Message safe to show to the customer */
export class TokenizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenizationError';
  }
}

const GENERIC_MESSAGE = 'No pudimos validar tu tarjeta. Revisa los datos e inténtalo de nuevo.';

interface GatewayError {
  readonly error?: {
    readonly messages?: Record<string, readonly string[]>;
    readonly reason?: string;
  };
}

interface GatewayToken {
  readonly data?: { readonly id?: string; readonly brand?: string; readonly last_four?: string };
}

/** The gateway sends the PEM on one line with spaces: rebuild it with proper line breaks */
export function normalizePem(raw: string): string {
  const body = raw
    .replace('-----BEGIN PUBLIC KEY-----', '')
    .replace('-----END PUBLIC KEY-----', '')
    .replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`;
}

/**
 * Tokenizes the card in the browser, so the card number and CVC never reach our backend
 * (PCI scope). The payload is additionally encrypted with the gateway's RSA key (JWE,
 * RSA-OAEP-256 + A256GCM). The gateway does not let browsers read that key (no CORS), so our
 * API relays it; if it cannot be obtained, the card falls back to the plain HTTPS body.
 */
export class GatewayCardTokenizer implements CardTokenizer {
  private encryptionKey: Promise<CryptoKey> | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly publicKey: string,
    /** Our API endpoint that relays the gateway's public RSA key */
    private readonly encryptionKeyUrl: string,
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args)
  ) {}

  async tokenize(card: CardInput): Promise<CardToken> {
    const plain = {
      number: digitsOnly(card.number),
      cvc: card.cvc,
      exp_month: card.expMonth,
      exp_year: card.expYear,
      card_holder: card.holder.trim()
    };
    const body = await this.encrypt(plain).catch(() => plain);
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/tokens/cards`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.publicKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw new TokenizationError(
        'No pudimos conectarnos para validar tu tarjeta. Revisa tu conexión.'
      );
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new TokenizationError(this.messageFrom(json as GatewayError | null));
    }
    const data = (json as GatewayToken | null)?.data;
    const brand = detectBrand(plain.number);
    if (!data?.id || !brand || data.brand !== brand) {
      throw new TokenizationError(GENERIC_MESSAGE);
    }
    return { token: data.id, brand, lastFour: data.last_four ?? plain.number.slice(-4) };
  }

  private async encrypt(plain: object): Promise<{ payload: string }> {
    this.encryptionKey ??= this.fetchEncryptionKey();
    const key = await this.encryptionKey.catch((error: unknown) => {
      this.encryptionKey = null;
      throw error;
    });
    const payload = await new CompactEncrypt(new TextEncoder().encode(JSON.stringify(plain)))
      .setProtectedHeader({ alg: 'RSA-OAEP-256', enc: 'A256GCM' })
      .encrypt(key);
    return { payload };
  }

  private async fetchEncryptionKey(): Promise<CryptoKey> {
    const response = await this.fetchFn(this.encryptionKeyUrl, { credentials: 'same-origin' });
    const json = (await response.json()) as { publicKey?: string };
    if (!response.ok || !json.publicKey) {
      throw new Error('Encryption key unavailable');
    }
    return importSPKI(normalizePem(json.publicKey), 'RSA-OAEP-256');
  }

  private messageFrom(json: GatewayError | null): string {
    const messages = Object.values(json?.error?.messages ?? {}).flat();
    return messages.length > 0 ? messages.join(' ') : GENERIC_MESSAGE;
  }
}
