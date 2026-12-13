import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../config/app-config';
import { CACHE, type Cache } from '../../shared/application/cache.port';
import { CLOCK, type Clock } from '../../shared/application/clock.port';
import { FINGERPRINTER, type Fingerprinter } from '../../shared/application/fingerprinter.port';
import { ID_GENERATOR, type IdGenerator } from '../../shared/application/id-generator.port';
import { RATE_LIMITER, type RateLimiter } from '../../shared/application/rate-limiter.port';
import { ResilientHttpClient } from '../../shared/infrastructure/http/resilient-http-client';
import { PrismaService } from '../../shared/infrastructure/prisma/prisma.service';
import { CircuitBreaker } from '../../shared/infrastructure/resilience/circuit-breaker';
import { CustomersModule } from '../customers/customers.module';
import {
  CUSTOMER_REPOSITORY,
  type CustomerRepository
} from '../customers/domain/customer.repository';
import { PRODUCT_REPOSITORY, type ProductRepository } from '../products/domain/product.repository';
import { ProductsModule } from '../products/products.module';

import { CreateTransactionUseCase } from './application/create-transaction.use-case';
import { GetAcceptanceTokensUseCase } from './application/get-acceptance-tokens.use-case';
import { GetQuoteUseCase } from './application/get-quote.use-case';
import { GetTokenizationKeyUseCase } from './application/get-tokenization-key.use-case';
import { GetTransactionUseCase } from './application/get-transaction.use-case';
import { ReconcilePendingTransactionsUseCase } from './application/reconcile-pending-transactions.use-case';
import { SyncTransactionUseCase } from './application/sync-transaction.use-case';
import { FeesPolicy } from './domain/fees.policy';
import { PAYMENT_GATEWAY, type PaymentGateway } from './domain/payment-gateway.port';
import {
  TRANSACTION_REPOSITORY,
  type TransactionRepository
} from './domain/transaction.repository';
import { HttpPaymentGatewayAdapter } from './infrastructure/http-payment-gateway.adapter';
import { PrismaTransactionRepository } from './infrastructure/prisma-transaction.repository';

/** Timeouts sized for a synchronous checkout behind CloudFront (30 s origin timeout) */
const GATEWAY_RETRY_POLICY = {
  maxAttempts: 3,
  baseDelayMs: 250,
  maxDelayMs: 2_000,
  timeoutMs: 4_000,
  budgetMs: 9_000
};

@Module({
  imports: [ProductsModule, CustomersModule],
  providers: [
    {
      provide: FeesPolicy,
      useFactory: (config: AppConfig) =>
        new FeesPolicy(config.fees.baseFeeInCents, config.fees.deliveryFeeInCents),
      inject: [APP_CONFIG]
    },
    {
      provide: PAYMENT_GATEWAY,
      useFactory: (config: AppConfig) =>
        new HttpPaymentGatewayAdapter(
          config.paymentGateway,
          new ResilientHttpClient(GATEWAY_RETRY_POLICY),
          new CircuitBreaker({ failureThreshold: 5, openMs: 30_000 })
        ),
      inject: [APP_CONFIG]
    },
    {
      provide: TRANSACTION_REPOSITORY,
      useFactory: (prisma: PrismaService) => new PrismaTransactionRepository(prisma),
      inject: [PrismaService]
    },
    {
      provide: GetQuoteUseCase,
      useFactory: (products: ProductRepository, fees: FeesPolicy) =>
        new GetQuoteUseCase(products, fees),
      inject: [PRODUCT_REPOSITORY, FeesPolicy]
    },
    {
      provide: GetAcceptanceTokensUseCase,
      useFactory: (gateway: PaymentGateway) => new GetAcceptanceTokensUseCase(gateway),
      inject: [PAYMENT_GATEWAY]
    },
    {
      provide: GetTokenizationKeyUseCase,
      useFactory: (gateway: PaymentGateway, cache: Cache) =>
        new GetTokenizationKeyUseCase(gateway, cache),
      inject: [PAYMENT_GATEWAY, CACHE]
    },
    {
      provide: SyncTransactionUseCase,
      useFactory: (transactions: TransactionRepository, gateway: PaymentGateway, clock: Clock) =>
        new SyncTransactionUseCase(transactions, gateway, clock),
      inject: [TRANSACTION_REPOSITORY, PAYMENT_GATEWAY, CLOCK]
    },
    {
      provide: GetTransactionUseCase,
      useFactory: (
        transactions: TransactionRepository,
        sync: SyncTransactionUseCase,
        clock: Clock
      ) => new GetTransactionUseCase(transactions, sync, clock),
      inject: [TRANSACTION_REPOSITORY, SyncTransactionUseCase, CLOCK]
    },
    {
      provide: ReconcilePendingTransactionsUseCase,
      useFactory: (
        transactions: TransactionRepository,
        sync: SyncTransactionUseCase,
        clock: Clock
      ) => new ReconcilePendingTransactionsUseCase(transactions, sync, clock),
      inject: [TRANSACTION_REPOSITORY, SyncTransactionUseCase, CLOCK]
    },
    {
      provide: CreateTransactionUseCase,
      useFactory: (
        config: AppConfig,
        products: ProductRepository,
        customers: CustomerRepository,
        transactions: TransactionRepository,
        gateway: PaymentGateway,
        sync: SyncTransactionUseCase,
        fees: FeesPolicy,
        cache: Cache,
        rateLimiter: RateLimiter,
        fingerprinter: Fingerprinter,
        clock: Clock,
        ids: IdGenerator
      ) =>
        new CreateTransactionUseCase({
          products,
          customers,
          transactions,
          gateway,
          sync,
          fees,
          cache,
          rateLimiter,
          fingerprinter,
          clock,
          ids,
          attemptsPerEmail: config.rateLimit.paymentPerEmailPer15Minutes
        }),
      inject: [
        APP_CONFIG,
        PRODUCT_REPOSITORY,
        CUSTOMER_REPOSITORY,
        TRANSACTION_REPOSITORY,
        PAYMENT_GATEWAY,
        SyncTransactionUseCase,
        FeesPolicy,
        CACHE,
        RATE_LIMITER,
        FINGERPRINTER,
        CLOCK,
        ID_GENERATOR
      ]
    }
  ],
  exports: [
    GetQuoteUseCase,
    GetAcceptanceTokensUseCase,
    GetTokenizationKeyUseCase,
    CreateTransactionUseCase,
    GetTransactionUseCase,
    ReconcilePendingTransactionsUseCase
  ]
})
export class TransactionsModule {}
