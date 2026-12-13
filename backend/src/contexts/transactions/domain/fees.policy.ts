import { err, ok, type Result } from '../../../shared/domain/result';
import type { Product } from '../../products/domain/product.entity';

import { InsufficientStockError, InvalidQuantityError } from './transaction.errors';

/** Business cap per order, so one buyer cannot take the whole stock */
export const MAX_UNITS_PER_ORDER = 5;

export interface Quote {
  readonly productId: string;
  readonly quantity: number;
  readonly unitPriceInCents: number;
  readonly productAmountInCents: number;
  /** Always charged */
  readonly baseFeeInCents: number;
  readonly deliveryFeeInCents: number;
  readonly totalInCents: number;
  readonly currency: string;
}

/** Prices always come from the catalog and the fees from configuration, never from the client */
export class FeesPolicy {
  constructor(
    private readonly baseFeeInCents: number,
    private readonly deliveryFeeInCents: number
  ) {}

  quote(
    product: Product,
    quantity: number
  ): Result<Quote, InvalidQuantityError | InsufficientStockError> {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_UNITS_PER_ORDER) {
      return err(new InvalidQuantityError(MAX_UNITS_PER_ORDER));
    }
    if (!product.canFulfill(quantity)) {
      return err(new InsufficientStockError(product.id, product.availableUnits));
    }
    const productAmountInCents = product.priceInCents * quantity;
    return ok({
      productId: product.id,
      quantity,
      unitPriceInCents: product.priceInCents,
      productAmountInCents,
      baseFeeInCents: this.baseFeeInCents,
      deliveryFeeInCents: this.deliveryFeeInCents,
      totalInCents: productAmountInCents + this.baseFeeInCents + this.deliveryFeeInCents,
      currency: product.currency
    });
  }
}
