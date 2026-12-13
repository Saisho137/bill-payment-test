import { beforeEach, describe, expect, it, type jest } from '@jest/globals';
import { mockDeep, type DeepMockProxy } from 'jest-mock-extended';

import { anAddress } from '../../../../test/builders/checkout.builders';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import type { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import { DuplicateIdempotencyKeyError, InsufficientStockError } from '../domain/transaction.errors';
import type { NewTransaction } from '../domain/transaction.repository';

import { PrismaTransactionRepository } from './prisma-transaction.repository';
import { toTransaction } from './transaction.mapper';

const NOW = new Date('2026-12-13T10:00:00.000Z');

/** Raw queries are tagged templates: join the static SQL parts */
const sqlOf = (template: unknown): string => (template as TemplateStringsArray).join('?');

const row = (overrides = {}) => ({
  id: 't-1',
  number: 7,
  reference: 't-1',
  idempotencyKey: 'k-1',
  requestHash: 'h',
  customerId: 'c-1',
  productId: 'p-1',
  quantity: 2,
  unitPriceInCents: 100,
  productAmountInCents: 200,
  baseFeeInCents: 10,
  deliveryFeeInCents: 20,
  totalInCents: 230,
  currency: 'COP',
  status: 'PENDING' as const,
  statusReason: null,
  gatewayTransactionId: null,
  cardBrand: 'VISA' as const,
  cardLastFour: '4242',
  installments: 1,
  syncAttempts: 0,
  nextSyncAt: NOW,
  finalizedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  delivery: {
    id: 'd-1',
    transactionId: 't-1',
    customerId: 'c-1',
    recipientName: 'Ana Pérez',
    phone: '3001234567',
    addressLine: 'Calle 10 # 43-12',
    city: 'Medellín',
    region: 'Antioquia',
    postalCode: null,
    status: 'PENDING' as const,
    createdAt: NOW,
    updatedAt: NOW
  },
  ...overrides
});

const newTransaction: NewTransaction = {
  id: 't-1',
  reference: 't-1',
  idempotencyKey: 'k-1',
  requestHash: 'h',
  customerId: 'c-1',
  quote: {
    productId: 'p-1',
    quantity: 2,
    unitPriceInCents: 100,
    productAmountInCents: 200,
    baseFeeInCents: 10,
    deliveryFeeInCents: 20,
    totalInCents: 230,
    currency: 'COP'
  },
  payment: { cardToken: 'tok_x', brand: 'VISA', lastFour: '4242', installments: 1 },
  deliveryId: 'd-1',
  address: anAddress(),
  nextSyncAt: NOW
};

describe('PrismaTransactionRepository', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let repository: PrismaTransactionRepository;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    // Interactive transactions run the callback with a transaction-scoped client
    (prisma.$transaction as unknown as jest.Mock).mockImplementation((work: unknown) =>
      (work as (client: PrismaService) => Promise<unknown>)(tx)
    );
    repository = new PrismaTransactionRepository(prisma);
  });

  describe('createPending', () => {
    it('reserves the stock and creates transaction, delivery and history atomically', async () => {
      tx.$executeRaw.mockResolvedValue(1);
      tx.transaction.create.mockResolvedValue(row());

      const created = (await repository.createPending(newTransaction))._unsafeUnwrap();

      expect(created).toMatchObject({
        id: 't-1',
        number: 7,
        amounts: { totalInCents: 230 },
        delivery: { id: 'd-1' }
      });
      const { data } = tx.transaction.create.mock.calls[0]![0];
      expect(data).toMatchObject({
        cardBrand: 'VISA',
        delivery: { create: { id: 'd-1', city: 'Medellín' } },
        history: { create: { toStatus: 'PENDING', source: 'API' } }
      });
    });

    it('fails with the available units when the reservation does not apply', async () => {
      tx.$executeRaw.mockResolvedValue(0);
      tx.product.findUnique
        .mockResolvedValueOnce({ stock: 5, reserved: 4 } as never)
        .mockResolvedValueOnce(null);

      const error = (await repository.createPending(newTransaction))._unsafeUnwrapErr();
      expect(error).toBeInstanceOf(InsufficientStockError);
      expect(error.details).toMatchObject({ available: 1 });
      expect(
        (await repository.createPending(newTransaction))._unsafeUnwrapErr().details
      ).toMatchObject({ available: 0 });
      expect(tx.transaction.create).not.toHaveBeenCalled();
    });

    it('maps a duplicated idempotency key and other failures', async () => {
      tx.$executeRaw.mockResolvedValue(1);
      tx.transaction.create
        .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
        .mockRejectedValueOnce(new Error('down'));

      expect((await repository.createPending(newTransaction))._unsafeUnwrapErr()).toBeInstanceOf(
        DuplicateIdempotencyKeyError
      );
      expect((await repository.createPending(newTransaction))._unsafeUnwrapErr()).toBeInstanceOf(
        UnexpectedError
      );
    });
  });

  it('finds by id, by idempotency key and the transactions due for a check', async () => {
    prisma.transaction.findUnique.mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    prisma.transaction.findMany.mockResolvedValue([row()]);

    expect((await repository.findById('t-1'))._unsafeUnwrap()?.id).toBe('t-1');
    expect((await repository.findByIdempotencyKey('k-2'))._unsafeUnwrap()).toBeNull();
    expect((await repository.findDueForSync(NOW, 5))._unsafeUnwrap()).toHaveLength(1);
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PENDING', nextSyncAt: { lte: NOW } }, take: 5 })
    );
  });

  it('reports read failures as unexpected', async () => {
    prisma.transaction.findUnique.mockRejectedValue(new Error('down'));
    prisma.transaction.findMany.mockRejectedValue(new Error('down'));
    prisma.transaction.update.mockRejectedValue(new Error('down'));

    expect((await repository.findById('t-1'))._unsafeUnwrapErr()).toBeInstanceOf(UnexpectedError);
    expect((await repository.findDueForSync(NOW, 5))._unsafeUnwrapErr()).toBeInstanceOf(
      UnexpectedError
    );
    expect(
      (await repository.attachGatewayTransaction('t-1', 'gw'))._unsafeUnwrapErr()
    ).toBeInstanceOf(UnexpectedError);
  });

  it('links the gateway transaction', async () => {
    prisma.transaction.update.mockResolvedValue(row({ gatewayTransactionId: 'gw-1' }));

    expect(
      (await repository.attachGatewayTransaction('t-1', 'gw-1'))._unsafeUnwrap()
        .gatewayTransactionId
    ).toBe('gw-1');
  });

  it('schedules the next check only while PENDING', async () => {
    tx.transaction.findUniqueOrThrow.mockResolvedValue(row({ syncAttempts: 1 }));
    const later = new Date(NOW.getTime() + 5_000);

    expect((await repository.scheduleNextSync('t-1', later))._unsafeUnwrap().syncAttempts).toBe(1);
    expect(tx.transaction.updateMany).toHaveBeenCalledWith({
      where: { id: 't-1', status: 'PENDING' },
      data: { nextSyncAt: later, syncAttempts: { increment: 1 } }
    });

    tx.transaction.updateMany.mockRejectedValue(new Error('down'));
    expect((await repository.scheduleNextSync('t-1', later))._unsafeUnwrapErr()).toBeInstanceOf(
      UnexpectedError
    );
  });

  describe('finalize', () => {
    const command = { transactionId: 't-1', reason: null, source: 'SYNC' as const, at: NOW };

    beforeEach(() => {
      tx.transaction.findUniqueOrThrow.mockResolvedValue(row());
    });

    it('takes the stock and assigns the delivery when approved', async () => {
      tx.transaction.updateMany.mockResolvedValue({ count: 1 });

      await repository.finalize({ ...command, status: 'APPROVED' });

      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      expect(sqlOf(tx.$executeRaw.mock.calls[0]?.[0])).toContain('"stock" = "stock" -');
      expect(tx.delivery.update).toHaveBeenCalledWith({
        where: { transactionId: 't-1' },
        data: { status: 'ASSIGNED' }
      });
      expect(tx.transactionStatusChange.create).toHaveBeenCalledWith({
        data: {
          transactionId: 't-1',
          fromStatus: 'PENDING',
          toStatus: 'APPROVED',
          reason: null,
          source: 'SYNC'
        }
      });
    });

    it('releases the reservation and cancels the delivery otherwise', async () => {
      tx.transaction.updateMany.mockResolvedValue({ count: 1 });

      await repository.finalize({ ...command, status: 'DECLINED', reason: 'Fondos insuficientes' });

      expect(sqlOf(tx.$executeRaw.mock.calls[0]?.[0])).not.toContain('"stock" = "stock" -');
      expect(tx.delivery.update).toHaveBeenCalledWith({
        where: { transactionId: 't-1' },
        data: { status: 'CANCELLED' }
      });
    });

    it('applies no effects when another process finalized it first', async () => {
      tx.transaction.updateMany.mockResolvedValue({ count: 0 });

      expect((await repository.finalize({ ...command, status: 'APPROVED' })).isOk()).toBe(true);
      expect(tx.$executeRaw).not.toHaveBeenCalled();
      expect(tx.transactionStatusChange.create).not.toHaveBeenCalled();
    });

    it('reports failures as unexpected', async () => {
      tx.transaction.updateMany.mockRejectedValue(new Error('down'));

      expect(
        (await repository.finalize({ ...command, status: 'ERROR' }))._unsafeUnwrapErr()
      ).toBeInstanceOf(UnexpectedError);
    });
  });

  it('refuses to map a transaction without its delivery', () => {
    expect(() => toTransaction(row({ delivery: null }))).toThrow('has no delivery');
  });
});
