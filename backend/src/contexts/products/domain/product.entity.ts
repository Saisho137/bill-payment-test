import { err, ok, type Result } from '../../../shared/domain/result';

import { InvalidProductError } from './product.errors';

export interface ProductProps {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  readonly imagePath: string;
  /** Minor units (cents) to avoid floating point money */
  readonly priceInCents: number;
  /** ISO 4217 code */
  readonly currency: string;
  /** Units physically in the warehouse */
  readonly stock: number;
  /** Units held by payments still in progress */
  readonly reserved: number;
}

const CURRENCY_CODE = /^[A-Z]{3}$/;

const isNonNegativeInteger = (value: number): boolean => Number.isInteger(value) && value >= 0;

export class Product {
  private constructor(private readonly props: ProductProps) {}

  /** The only way to build a Product: invariants are checked once, here. */
  static create(props: ProductProps): Result<Product, InvalidProductError> {
    if (!Number.isInteger(props.priceInCents) || props.priceInCents <= 0) {
      return err(new InvalidProductError('price must be a positive integer amount of cents'));
    }
    if (!CURRENCY_CODE.test(props.currency)) {
      return err(new InvalidProductError('currency must be an ISO 4217 code'));
    }
    if (!isNonNegativeInteger(props.stock)) {
      return err(new InvalidProductError('stock must be a non-negative integer'));
    }
    if (!isNonNegativeInteger(props.reserved) || props.reserved > props.stock) {
      return err(new InvalidProductError('reserved units must be between 0 and stock'));
    }
    return ok(new Product({ ...props }));
  }

  get id(): string {
    return this.props.id;
  }

  get sku(): string {
    return this.props.sku;
  }

  get name(): string {
    return this.props.name;
  }

  get description(): string {
    return this.props.description;
  }

  get imagePath(): string {
    return this.props.imagePath;
  }

  get priceInCents(): number {
    return this.props.priceInCents;
  }

  get currency(): string {
    return this.props.currency;
  }

  get stock(): number {
    return this.props.stock;
  }

  get reserved(): number {
    return this.props.reserved;
  }

  /** What a customer can buy right now */
  get availableUnits(): number {
    return this.props.stock - this.props.reserved;
  }

  get isSoldOut(): boolean {
    return this.availableUnits === 0;
  }

  canFulfill(quantity: number): boolean {
    return Number.isInteger(quantity) && quantity > 0 && quantity <= this.availableUnits;
  }
}
