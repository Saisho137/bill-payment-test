import type { CardToken } from '../checkout/transaction';

export interface CardInput {
  readonly number: string;
  readonly cvc: string;
  /** "01".."12" */
  readonly expMonth: string;
  /** Two digits */
  readonly expYear: string;
  readonly holder: string;
}

/**
 * Outbound port used by the checkout: card data in, gateway token out. It lives in the domain
 * because the adapter (infrastructure) may only depend on the domain, and the use case
 * (application) must not know which gateway implements it.
 */
export interface CardTokenizer {
  tokenize(card: CardInput): Promise<CardToken>;
}

/** Form fields a card rejection can point at (same keys as the form's field errors) */
export type CardField = 'cardNumber' | 'cardCvc' | 'cardExpiry' | 'cardHolder';

/** Message safe to show to the customer, optionally tied to the card field that caused it */
export class TokenizationError extends Error {
  constructor(
    message: string,
    readonly field?: CardField
  ) {
    super(message);
    this.name = 'TokenizationError';
  }
}
