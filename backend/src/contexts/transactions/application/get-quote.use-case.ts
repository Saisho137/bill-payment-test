import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { err, ok, type ResultAsync } from '../../../shared/domain/result';
import { ProductNotFoundError } from '../../products/domain/product.errors';
import type { ProductRepository } from '../../products/domain/product.repository';
import type { FeesPolicy, Quote } from '../domain/fees.policy';
import type { InsufficientStockError, InvalidQuantityError } from '../domain/transaction.errors';

export interface GetQuoteInput {
  readonly productId: string;
  readonly quantity: number;
}

export type GetQuoteError =
  ProductNotFoundError | InvalidQuantityError | InsufficientStockError | UnexpectedError;

/** Summary step: product amount + base fee + delivery fee, computed only on the server */
export class GetQuoteUseCase implements UseCase<GetQuoteInput, Quote, GetQuoteError> {
  constructor(
    private readonly products: ProductRepository,
    private readonly fees: FeesPolicy
  ) {}

  execute({ productId, quantity }: GetQuoteInput): ResultAsync<Quote, GetQuoteError> {
    return this.products
      .findById(productId)
      .andThen((product) => (product ? ok(product) : err(new ProductNotFoundError(productId))))
      .andThen((product) => this.fees.quote(product, quantity));
  }
}
