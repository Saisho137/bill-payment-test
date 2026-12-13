/** Catalog item as the store exposes it. Money is always in minor units (cents). */
export interface Product {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly description: string;
  /** Base path; the UI adds the file extension */
  readonly imagePath: string;
  readonly priceInCents: number;
  readonly currency: string;
  readonly availableUnits: number;
}

/** Business cap per order, so one buyer cannot take the whole stock */
export const MAX_UNITS_PER_ORDER = 5;

export const isSoldOut = (product: Pick<Product, 'availableUnits'>): boolean =>
  product.availableUnits <= 0;

export const maxPurchasableUnits = (product: Pick<Product, 'availableUnits'>): number =>
  Math.max(0, Math.min(product.availableUnits, MAX_UNITS_PER_ORDER));

/** Keeps a requested quantity inside 1..max (0 when the product is sold out) */
export function clampQuantity(quantity: number, product: Pick<Product, 'availableUnits'>): number {
  const max = maxPurchasableUnits(product);
  if (max === 0) {
    return 0;
  }
  return Math.min(Math.max(Math.trunc(quantity) || 1, 1), max);
}

export const isLowStock = (product: Pick<Product, 'availableUnits'>): boolean =>
  product.availableUnits > 0 && product.availableUnits <= 3;
