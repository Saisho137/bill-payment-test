import { Customer, type CustomerProps } from '../../src/contexts/customers/domain/customer.entity';
import type { Delivery } from '../../src/contexts/deliveries/domain/delivery';
import type { GatewayTransaction } from '../../src/contexts/transactions/domain/payment-gateway.port';
import type { Transaction } from '../../src/contexts/transactions/domain/transaction';

export const customerProps = (overrides: Partial<CustomerProps> = {}): CustomerProps => ({
  id: '0193a1b2-0000-7000-8000-0000000c0001',
  email: 'ana.perez@example.com',
  fullName: 'Ana Pérez',
  phone: '3001234567',
  legalIdType: 'CC',
  legalId: '1020304050',
  ...overrides
});

export const aCustomer = (overrides: Partial<CustomerProps> = {}): Customer =>
  Customer.create(customerProps(overrides))._unsafeUnwrap();

export const anAddress = () => ({
  recipientName: 'Ana Pérez',
  phone: '3001234567',
  addressLine: 'Calle 10 # 43-12',
  city: 'Medellín',
  region: 'Antioquia' as const,
  postalCode: null
});

export const aDelivery = (overrides: Partial<Delivery> = {}): Delivery => ({
  id: '0193a1b2-0000-7000-8000-0000000d0001',
  transactionId: '0193a1b2-0000-7000-8000-0000000t0001',
  customerId: '0193a1b2-0000-7000-8000-0000000c0001',
  address: anAddress(),
  status: 'PENDING',
  createdAt: new Date('2026-12-13T10:00:00.000Z'),
  updatedAt: new Date('2026-12-13T10:00:00.000Z'),
  ...overrides
});

export const aTransaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: '0193a1b2-0000-7000-8000-0000000t0001',
  number: 1,
  reference: '0193a1b2-0000-7000-8000-0000000t0001',
  idempotencyKey: '6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f',
  requestHash: 'a'.repeat(64),
  customerId: '0193a1b2-0000-7000-8000-0000000c0001',
  productId: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  quantity: 1,
  amounts: {
    unitPriceInCents: 34_990_000,
    productAmountInCents: 34_990_000,
    baseFeeInCents: 350_000,
    deliveryFeeInCents: 900_000,
    totalInCents: 36_240_000
  },
  currency: 'COP',
  status: 'PENDING',
  statusReason: null,
  gatewayTransactionId: null,
  card: { brand: 'VISA', lastFour: '4242' },
  installments: 1,
  syncAttempts: 0,
  nextSyncAt: new Date('2026-12-13T10:00:00.000Z'),
  finalizedAt: null,
  createdAt: new Date('2026-12-13T10:00:00.000Z'),
  delivery: aDelivery(),
  ...overrides
});

export const aGatewayTransaction = (
  transaction: Pick<Transaction, 'reference' | 'amounts' | 'currency'>,
  overrides: Partial<GatewayTransaction> = {}
): GatewayTransaction => ({
  id: 'gw-123',
  reference: transaction.reference,
  status: 'APPROVED',
  statusMessage: null,
  amountInCents: transaction.amounts.totalInCents,
  currency: transaction.currency,
  ...overrides
});
