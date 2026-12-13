import { Product, type ProductProps } from '../../src/contexts/products/domain/product.entity';

export const productProps = (overrides: Partial<ProductProps> = {}): ProductProps => ({
  id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  sku: 'AUD-AURA-01',
  name: 'Audífonos inalámbricos Aura',
  description: 'Cancelación activa de ruido',
  imagePath: '/images/products/aud-aura-01',
  priceInCents: 349_900_00,
  currency: 'COP',
  stock: 10,
  reserved: 2,
  ...overrides
});

export const aProduct = (overrides: Partial<ProductProps> = {}): Product =>
  Product.create(productProps(overrides))._unsafeUnwrap();
