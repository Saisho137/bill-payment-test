import { err, ok, type Result } from '../../../shared/domain/result';

import { InvalidPaymentDetailsError } from './transaction.errors';

export const CARD_BRANDS = ['VISA', 'MASTERCARD'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

export const MAX_INSTALLMENTS = 36;

/** What the backend receives about the card: a gateway token, never the card number or CVC */
export interface PaymentDetails {
  readonly cardToken: string;
  readonly brand: CardBrand;
  readonly lastFour: string;
  readonly installments: number;
}

const CARD_TOKEN = /^tok_[\w-]{8,}$/;

export function createPaymentDetails(input: {
  cardToken: string;
  brand: string;
  lastFour: string;
  installments: number;
}): Result<PaymentDetails, InvalidPaymentDetailsError> {
  if (!CARD_TOKEN.test(input.cardToken)) {
    return err(new InvalidPaymentDetailsError('cardToken', 'is not a card token'));
  }
  if (!(CARD_BRANDS as readonly string[]).includes(input.brand)) {
    return err(new InvalidPaymentDetailsError('brand', 'only Visa and Mastercard are accepted'));
  }
  if (!/^\d{4}$/.test(input.lastFour)) {
    return err(new InvalidPaymentDetailsError('lastFour', 'must be 4 digits'));
  }
  if (
    !Number.isInteger(input.installments) ||
    input.installments < 1 ||
    input.installments > MAX_INSTALLMENTS
  ) {
    return err(
      new InvalidPaymentDetailsError('installments', `must be between 1 and ${MAX_INSTALLMENTS}`)
    );
  }
  return ok({ ...input, brand: input.brand as CardBrand });
}
