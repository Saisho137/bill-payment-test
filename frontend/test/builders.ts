import type { Product } from '@/domain/catalog/product';

export const aProduct = (overrides: Partial<Product> = {}): Product => ({
  id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  sku: 'AUD-AURA-01',
  name: 'Audífonos inalámbricos Aura',
  description: 'Cancelación activa de ruido y 40 horas de batería.',
  imagePath: '/images/products/aud-aura-01',
  priceInCents: 349_900_00,
  currency: 'COP',
  availableUnits: 12,
  ...overrides
});
