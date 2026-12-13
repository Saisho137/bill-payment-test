import type { CheckoutDetailsForm } from '@/domain/checkout/checkout-details';
import type { Transaction } from '@/domain/checkout/transaction';

export const PRODUCT_ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

export const aTransaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  number: 42,
  status: 'PENDING',
  statusReason: null,
  productId: PRODUCT_ID,
  quantity: 1,
  amounts: {
    unitPriceInCents: 34_990_000,
    productAmountInCents: 34_990_000,
    baseFeeInCents: 350_000,
    deliveryFeeInCents: 900_000,
    totalInCents: 36_240_000
  },
  currency: 'COP',
  card: { brand: 'VISA', lastFour: '4242' },
  installments: 1,
  delivery: {
    id: 'd-1',
    status: 'PENDING',
    city: 'Medellín',
    region: 'Antioquia',
    recipient: 'Ana P.'
  },
  createdAt: '2026-12-13T10:00:00.000Z',
  finalizedAt: null,
  ...overrides
});

export const aQuote = () => ({
  productId: PRODUCT_ID,
  quantity: 1,
  unitPriceInCents: 34_990_000,
  productAmountInCents: 34_990_000,
  baseFeeInCents: 350_000,
  deliveryFeeInCents: 900_000,
  totalInCents: 36_240_000,
  currency: 'COP'
});

export const acceptanceTokens = {
  acceptanceToken: 'acc-1',
  acceptancePermalink: 'https://example.test/terms.pdf',
  personalAuthToken: 'per-1',
  personalAuthPermalink: 'https://example.test/data.pdf'
};

export const readyCheckout = {
  productId: PRODUCT_ID,
  quantity: 1,
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Pérez',
    phone: '3001234567',
    legalIdType: 'CC' as const,
    legalId: '1020304050'
  },
  customerId: 'c-1',
  delivery: {
    addressLine: 'Calle 10 # 43-12',
    city: 'Medellín',
    region: 'Antioquia',
    postalCode: ''
  },
  card: {
    token: 'tok_1',
    brand: 'VISA' as const,
    lastFour: '4242',
    holder: 'ANA',
    expiry: '12/29',
    installments: 2
  },
  idempotencyKey: null,
  transactionId: null,
  submission: 'idle' as const
};

export const validForm = (): CheckoutDetailsForm => ({
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Pérez',
    phone: '300 123 4567',
    legalIdType: 'CC',
    legalId: '1.020.304.050'
  },
  delivery: {
    addressLine: 'Calle 10 # 43-12',
    city: 'Medellín',
    region: 'Antioquia',
    postalCode: ''
  },
  card: {
    number: '4242 4242 4242 4242',
    holder: 'ANA PEREZ',
    expiry: '12/29',
    cvc: '123',
    installments: 1
  }
});
