import type { Cache } from '../../../shared/application/cache.port';
import type { Clock } from '../../../shared/application/clock.port';
import type { Fingerprinter } from '../../../shared/application/fingerprinter.port';
import type { IdGenerator } from '../../../shared/application/id-generator.port';
import type { RateLimiter } from '../../../shared/application/rate-limiter.port';
import { requestHash } from '../../../shared/application/request-hash';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  type ResultAsync
} from '../../../shared/domain/result';
import type { Customer } from '../../customers/domain/customer.entity';
import { CustomerNotFoundError } from '../../customers/domain/customer.errors';
import type { CustomerRepository } from '../../customers/domain/customer.repository';
import {
  createDeliveryAddress,
  type DeliveryAddress,
  type DeliveryAddressInput
} from '../../deliveries/domain/delivery-address';
import type { InvalidDeliveryAddressError } from '../../deliveries/domain/delivery.errors';
import { ProductNotFoundError } from '../../products/domain/product.errors';
import type { ProductRepository } from '../../products/domain/product.repository';
import type { FeesPolicy, Quote } from '../domain/fees.policy';
import { createPaymentDetails, type PaymentDetails } from '../domain/payment-details';
import type { ChargeError, PaymentGateway } from '../domain/payment-gateway.port';
import type { Transaction } from '../domain/transaction';
import {
  DuplicateIdempotencyKeyError,
  DuplicateReferenceError,
  IdempotencyKeyReusedError,
  type InsufficientStockError,
  type InvalidPaymentDetailsError,
  type InvalidQuantityError,
  type PaymentGatewayUnavailableError,
  PaymentRejectedError,
  QuoteChangedError,
  RequestInProgressError,
  TooManyPaymentAttemptsError
} from '../domain/transaction.errors';
import type { TransactionRepository } from '../domain/transaction.repository';

import type { SyncTransactionUseCase } from './sync-transaction.use-case';

export interface CreateTransactionInput {
  readonly idempotencyKey: string;
  readonly productId: string;
  readonly quantity: number;
  readonly customerId: string;
  readonly delivery: DeliveryAddressInput;
  readonly payment: {
    readonly cardToken: string;
    readonly brand: string;
    readonly lastFour: string;
    readonly installments: number;
  };
  /** Single-use consent tokens; the gateway rejects reused or forged ones */
  readonly acceptanceToken: string;
  readonly personalAuthToken: string;
  /** Total the customer saw on the summary: any server-side change must be confirmed again */
  readonly expectedTotalInCents: number;
}

export interface CreatedTransaction {
  readonly transaction: Transaction;
  /** true when the same Idempotency-Key was answered before (no new charge) */
  readonly replayed: boolean;
}

export type CreateTransactionError =
  | IdempotencyKeyReusedError
  | RequestInProgressError
  | TooManyPaymentAttemptsError
  | InvalidDeliveryAddressError
  | InvalidPaymentDetailsError
  | ProductNotFoundError
  | CustomerNotFoundError
  | InvalidQuantityError
  | InsufficientStockError
  | QuoteChangedError
  | PaymentGatewayUnavailableError
  | UnexpectedError;

export interface CreateTransactionDependencies {
  readonly products: ProductRepository;
  readonly customers: CustomerRepository;
  readonly transactions: TransactionRepository;
  readonly gateway: PaymentGateway;
  readonly sync: SyncTransactionUseCase;
  readonly fees: FeesPolicy;
  readonly cache: Cache;
  readonly rateLimiter: RateLimiter;
  readonly fingerprinter: Fingerprinter;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  /** Payment attempts allowed per customer email every 15 minutes */
  readonly attemptsPerEmail: number;
}

interface IdempotencyRecord {
  readonly hash: string;
  /** null while the first request is still being processed */
  readonly transactionId: string | null;
}

interface Validated {
  readonly customer: Customer;
  readonly quote: Quote;
  readonly payment: PaymentDetails;
  readonly address: DeliveryAddress;
}

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;
const IN_FLIGHT_TTL_MS = 60_000;
const EMAIL_WINDOW_MS = 15 * 60_000;

/**
 * Step 5 of the checkout, as one railway:
 * idempotency → validation → rate limit → atomic PENDING creation (stock reserved) → charge
 * outside the DB transaction → result applied. Errors before the charge are returned; once the
 * transaction exists, gateway problems never fail the request (the reconciler finishes it).
 */
export class CreateTransactionUseCase {
  constructor(private readonly deps: CreateTransactionDependencies) {}

  execute(input: CreateTransactionInput): ResultAsync<CreatedTransaction, CreateTransactionError> {
    const { idempotencyKey, ...payload } = input;
    const hash = requestHash(payload);
    const cacheKey = `idempotency:${idempotencyKey}`;

    const known = this.deps.cache.get<IdempotencyRecord>(cacheKey);
    if (known) {
      return this.replayCached(known, hash);
    }
    // Claim the key synchronously, before any await: a concurrent duplicate in this process now
    // sees the in-flight marker instead of racing to create a second charge
    this.deps.cache.set<IdempotencyRecord>(
      cacheKey,
      { hash, transactionId: null },
      IN_FLIGHT_TTL_MS
    );
    const remember = (transaction: Transaction): Transaction => {
      this.deps.cache.set<IdempotencyRecord>(
        cacheKey,
        { hash, transactionId: transaction.id },
        IDEMPOTENCY_TTL_MS
      );
      return transaction;
    };

    return this.replayFromDatabase(idempotencyKey, hash)
      .andThen((existing) =>
        existing
          ? okAsync<CreatedTransaction, CreateTransactionError>({
              transaction: remember(existing),
              replayed: true
            })
          : this.createAndCharge(input, hash).map((transaction) => ({
              transaction: remember(transaction),
              replayed: false
            }))
      )
      .orElse((error) => {
        // Nothing was charged: release the key so the client can fix the request and retry
        this.deps.cache.delete(cacheKey);
        return errAsync(error);
      });
  }

  private replayCached(
    record: IdempotencyRecord,
    hash: string
  ): ResultAsync<CreatedTransaction, CreateTransactionError> {
    if (record.hash !== hash) {
      return errAsync(new IdempotencyKeyReusedError());
    }
    if (!record.transactionId) {
      return errAsync(new RequestInProgressError());
    }
    return this.deps.transactions
      .findById(record.transactionId)
      .andThen((transaction) =>
        transaction
          ? ok({ transaction, replayed: true })
          : err(new UnexpectedError(`Idempotent transaction ${record.transactionId} vanished`))
      );
  }

  private createAndCharge(
    input: CreateTransactionInput,
    hash: string
  ): ResultAsync<Transaction, CreateTransactionError> {
    return this.validate(input)
      .andThen((validated) => this.createPending(input, hash, validated))
      .andThen((transaction) => this.submit(transaction, input))
      .orElse((error) =>
        // Another instance stored the same key first: answer with its transaction (it charges it)
        error instanceof DuplicateIdempotencyKeyError
          ? this.replayFromDatabase(input.idempotencyKey, hash).andThen((transaction) =>
              transaction ? okAsync(transaction) : errAsync(new RequestInProgressError())
            )
          : errAsync(error)
      );
  }

  private replayFromDatabase(
    idempotencyKey: string,
    hash: string
  ): ResultAsync<Transaction | null, CreateTransactionError> {
    return this.deps.transactions.findByIdempotencyKey(idempotencyKey).andThen((existing) => {
      if (!existing) {
        return ok(null);
      }
      return existing.requestHash === hash ? ok(existing) : err(new IdempotencyKeyReusedError());
    });
  }

  private validate(input: CreateTransactionInput): ResultAsync<Validated, CreateTransactionError> {
    return createDeliveryAddress(input.delivery)
      .andThen((address) =>
        createPaymentDetails(input.payment).map((payment) => ({ address, payment }))
      )
      .asyncAndThen(({ address, payment }) =>
        this.loadCustomer(input.customerId)
          .andThen((customer) => this.limitAttempts(customer))
          .andThen((customer) =>
            this.quote(input).map((quote) => ({ customer, quote, payment, address }))
          )
      );
  }

  private loadCustomer(customerId: string): ResultAsync<Customer, CreateTransactionError> {
    return this.deps.customers
      .findById(customerId)
      .andThen((customer) =>
        customer ? ok(customer) : err(new CustomerNotFoundError(customerId))
      );
  }

  /** Card-testing guard: attempts per customer email, whatever session or IP they come from */
  private limitAttempts(customer: Customer): Result<Customer, TooManyPaymentAttemptsError> {
    const decision = this.deps.rateLimiter.consume(
      `payment:email:${this.deps.fingerprinter.fingerprint(customer.email)}`,
      this.deps.attemptsPerEmail,
      EMAIL_WINDOW_MS
    );
    return decision.allowed
      ? ok(customer)
      : err(new TooManyPaymentAttemptsError(decision.retryAfterSeconds));
  }

  private quote(input: CreateTransactionInput): ResultAsync<Quote, CreateTransactionError> {
    return this.deps.products
      .findById(input.productId)
      .andThen((product) =>
        product ? ok(product) : err(new ProductNotFoundError(input.productId))
      )
      .andThen((product) => this.deps.fees.quote(product, input.quantity))
      .andThen((quote) =>
        quote.totalInCents === input.expectedTotalInCents
          ? ok(quote)
          : err(new QuoteChangedError(input.expectedTotalInCents, quote.totalInCents))
      );
  }

  private createPending(
    input: CreateTransactionInput,
    hash: string,
    { customer, quote, payment, address }: Validated
  ): ResultAsync<Transaction, CreateTransactionError | DuplicateIdempotencyKeyError> {
    const id = this.deps.ids.next();
    return this.deps.transactions.createPending({
      id,
      // The gateway rejects a reused reference: a retried charge can never be billed twice
      reference: id,
      idempotencyKey: input.idempotencyKey,
      requestHash: hash,
      customerId: customer.id,
      quote,
      payment,
      deliveryId: this.deps.ids.next(),
      address,
      nextSyncAt: this.deps.clock.now()
    });
  }

  /** Charges outside any database transaction; whatever happens, the transaction is returned */
  private submit(
    transaction: Transaction,
    input: CreateTransactionInput
  ): ResultAsync<Transaction, UnexpectedError> {
    return this.deps.customers.findById(transaction.customerId).andThen((customer) => {
      if (!customer) {
        return okAsync(transaction);
      }
      return this.deps.gateway
        .charge({
          reference: transaction.reference,
          amountInCents: transaction.amounts.totalInCents,
          currency: transaction.currency,
          cardToken: input.payment.cardToken,
          installments: transaction.installments,
          acceptanceToken: input.acceptanceToken,
          personalAuthToken: input.personalAuthToken,
          customer: {
            email: customer.email,
            fullName: customer.fullName,
            phone: customer.phone,
            legalIdType: customer.legalIdType,
            legalId: customer.legalId
          },
          shipping: transaction.delivery.address
        })
        .andThen((remote) =>
          this.deps.transactions
            .attachGatewayTransaction(transaction.id, remote.id)
            .andThen((attached) => this.deps.sync.apply(attached, remote, 'API'))
        )
        .orElse((error: ChargeError | UnexpectedError) => this.onChargeFailure(transaction, error));
    });
  }

  private onChargeFailure(
    transaction: Transaction,
    error: ChargeError | UnexpectedError
  ): ResultAsync<Transaction, UnexpectedError> {
    if (error instanceof PaymentRejectedError) {
      return this.deps.transactions.finalize({
        transactionId: transaction.id,
        status: 'ERROR',
        reason: error.reason,
        source: 'API',
        at: this.deps.clock.now()
      });
    }
    if (error instanceof DuplicateReferenceError) {
      // A retry reached the gateway after the first attempt: adopt the existing charge
      return this.deps.sync.adoptByReference(transaction, 'API');
    }
    // Gateway unavailable or unexpected answer: stays PENDING for the reconciler
    return okAsync(transaction);
  }
}
