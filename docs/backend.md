# Backend

NestJS 11 API on Node 24, PostgreSQL 18 through Prisma 7 (driver adapter `pg`), hexagonal architecture and railway-oriented programming with `neverthrow`. This document covers the code in [`backend/`](../backend). The payment flow itself (idempotency, stock reservation, charge, sync and reconciler) is explained in [payment-flow.md](payment-flow.md); the system view is in [architecture.md](architecture.md), and security controls are summarized in [security.md](security.md).

## Contents

- [Folder structure](#folder-structure)
- [Hexagonal architecture](#hexagonal-architecture-ports-and-adapters)
- [Railway-oriented programming and errors](#railway-oriented-programming-and-errors)
- [API contract](#api-contract)
- [Data model](#data-model)
- [Cross-cutting concerns](#cross-cutting-concerns)
- [Docker images](#docker-images)
- [Notable patterns](#notable-patterns)
- [Known trade-offs](#known-trade-offs)

## Folder structure

```text
backend/
├── prisma/
│   ├── schema.prisma            models, enums, indexes
│   ├── migrations/              SQL migrations (with hand-written CHECK constraints)
│   └── seed.ts                  idempotent catalog seed
├── src/
│   ├── main.ts                  bootstrap + Node HTTP server timeouts
│   ├── configure-app.ts         middleware, helmet, prefix, versioning, pipes, Swagger
│   ├── app.module.ts            root module: config, logger, throttler, global guard and filter
│   ├── config/                  zod-validated environment -> typed AppConfig
│   ├── contexts/                bounded contexts
│   │   ├── products/            catalog and stock
│   │   ├── customers/           find-or-create customer by email
│   │   ├── deliveries/          shipping address value object, delivery status
│   │   └── transactions/        quote, consents, payment, sync, reconciliation
│   │       ├── domain/          entities, value objects, policies, errors, ports
│   │       ├── application/     use cases (ResultAsync pipelines)
│   │       ├── infrastructure/  Prisma repository, HTTP gateway adapter, mappers
│   │       └── transactions.module.ts   composition root of the context
│   ├── entry-points/            driving adapters
│   │   ├── api/                 controllers, DTOs, problem+json, rate limiting, Swagger
│   │   └── jobs/                reconciler on an interval (@nestjs/schedule)
│   ├── shared/                  shared kernel
│   │   ├── domain/              DomainError, Result re-export
│   │   ├── application/         cross-cutting ports (cache, clock, ids, rate limiter, fingerprinter)
│   │   └── infrastructure/      adapters: Prisma, in-memory cache and limiters, resilient HTTP client, circuit breaker, logger, sessions
│   └── generated/prisma/        Prisma client, generated on build (git-ignored, not linted)
└── test/                        HTTP e2e tests, builders and in-memory fakes of every port
```

Why this shape:

- **Bounded contexts** (`products`, `customers`, `deliveries`, `transactions`) group code by business capability, not by technical type. Each context has its own Nest module that acts as its composition root, so a context can be read (or extracted) on its own. `transactions` is the orchestrating context: it imports the product and customer repositories through their exported ports and uses the delivery value objects.
- **Three layers per context**: `domain` (pure TypeScript: entities, value objects, policies, errors and outbound port interfaces), `application` (use cases that compose ports into `ResultAsync` pipelines) and `infrastructure` (adapters that implement the ports with Prisma or HTTP).
- **`entry-points`** holds the driving adapters (HTTP controllers and the scheduled job). They only call use cases and translate results to the transport.
- **`shared`** is a small shared kernel: the error base class and `Result` seam in `domain`, cross-cutting ports in `application`, and their adapters in `infrastructure`.

### How the layering is enforced

[`backend/eslint.config.mjs`](../backend/eslint.config.mjs) fails lint (and therefore the pre-push hook and CI) when a dependency points outwards:

| Rule                                          | Target                                                       | Cannot import from                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `import-x/no-restricted-paths` (`layerZones`) | `src/contexts/*/domain/**`                                   | `src/contexts/*/application/**`, `src/contexts/*/infrastructure/**`, `src/entry-points/**`, `src/shared/infrastructure/**` |
| `import-x/no-restricted-paths`                | `src/contexts/*/application/**`                              | `src/contexts/*/infrastructure/**`, `src/entry-points/**`, `src/shared/infrastructure/**`                                  |
| `import-x/no-restricted-paths`                | `src/shared/domain/**`                                       | `src/shared/application/**`, `src/shared/infrastructure/**`, `src/contexts/**`                                             |
| `no-restricted-imports`                       | `src/contexts/*/domain/**/*.ts`, `src/shared/domain/**/*.ts` | `@nestjs/*`, `@prisma/*`, `**/generated/**`, `express`                                                                     |

Tests (`**/*.spec.ts`, `test/**`) are exempt from `no-restricted-paths` so they can compose real in-memory adapters with the use case under test. Other notable rules: `no-explicit-any`, `consistent-type-imports`, `eqeqeq`, `curly: all`, and `import-x/order` with alphabetized groups.

## Hexagonal architecture (ports and adapters)

Use cases and domain code never import Nest, Prisma or Express. They receive their dependencies as constructor parameters typed with port interfaces. Each port module exports the interface and a `Symbol` injection token; the context module binds the token to an adapter with `useFactory`, and builds each use case with a factory too, so application classes carry no `@Injectable()` decorators.

### Outbound ports and adapters

| Port (interface + token)                                                                                                   | Adapter                                                                                                                                                                                                                                                                                                                      | Bound in                                                                                |
| -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [`ProductRepository`, `PRODUCT_REPOSITORY`](../backend/src/contexts/products/domain/product.repository.ts)                 | [`PrismaProductRepository`](../backend/src/contexts/products/infrastructure/prisma-product.repository.ts)                                                                                                                                                                                                                    | [`products.module.ts`](../backend/src/contexts/products/products.module.ts)             |
| [`CustomerRepository`, `CUSTOMER_REPOSITORY`](../backend/src/contexts/customers/domain/customer.repository.ts)             | [`PrismaCustomerRepository`](../backend/src/contexts/customers/infrastructure/prisma-customer.repository.ts)                                                                                                                                                                                                                 | [`customers.module.ts`](../backend/src/contexts/customers/customers.module.ts)          |
| [`DeliveryRepository`, `DELIVERY_REPOSITORY`](../backend/src/contexts/deliveries/domain/delivery.repository.ts)            | [`PrismaDeliveryRepository`](../backend/src/contexts/deliveries/infrastructure/prisma-delivery.repository.ts)                                                                                                                                                                                                                | [`deliveries.module.ts`](../backend/src/contexts/deliveries/deliveries.module.ts)       |
| [`TransactionRepository`, `TRANSACTION_REPOSITORY`](../backend/src/contexts/transactions/domain/transaction.repository.ts) | [`PrismaTransactionRepository`](../backend/src/contexts/transactions/infrastructure/prisma-transaction.repository.ts)                                                                                                                                                                                                        | [`transactions.module.ts`](../backend/src/contexts/transactions/transactions.module.ts) |
| [`PaymentGateway`, `PAYMENT_GATEWAY`](../backend/src/contexts/transactions/domain/payment-gateway.port.ts)                 | [`HttpPaymentGatewayAdapter`](../backend/src/contexts/transactions/infrastructure/http-payment-gateway.adapter.ts), composed with a [`ResilientHttpClient`](../backend/src/shared/infrastructure/http/resilient-http-client.ts) and a [`CircuitBreaker`](../backend/src/shared/infrastructure/resilience/circuit-breaker.ts) | [`transactions.module.ts`](../backend/src/contexts/transactions/transactions.module.ts) |
| [`Cache`, `CACHE`](../backend/src/shared/application/cache.port.ts)                                                        | [`InMemoryCache`](../backend/src/shared/infrastructure/cache/in-memory-cache.ts) (TTL + LRU, 10,000 entries)                                                                                                                                                                                                                 | [`core.module.ts`](../backend/src/shared/infrastructure/core.module.ts)                 |
| [`Clock`, `CLOCK`](../backend/src/shared/application/clock.port.ts)                                                        | [`systemClock`](../backend/src/shared/infrastructure/clock/system-clock.ts) (`new Date()`)                                                                                                                                                                                                                                   | [`core.module.ts`](../backend/src/shared/infrastructure/core.module.ts)                 |
| [`IdGenerator`, `ID_GENERATOR`](../backend/src/shared/application/id-generator.port.ts)                                    | [`uuidGenerator`](../backend/src/shared/infrastructure/ids/uuid-generator.ts) (`crypto.randomUUID()`, UUID v4)                                                                                                                                                                                                               | [`core.module.ts`](../backend/src/shared/infrastructure/core.module.ts)                 |
| [`RateLimiter`, `RATE_LIMITER`](../backend/src/shared/application/rate-limiter.port.ts)                                    | [`InMemoryRateLimiter`](../backend/src/shared/infrastructure/rate-limit/in-memory-rate-limiter.ts) (fixed windows, bounded by `RATE_LIMIT_MAX_TRACKED_CLIENTS`)                                                                                                                                                              | [`core.module.ts`](../backend/src/shared/infrastructure/core.module.ts)                 |
| [`Fingerprinter`, `FINGERPRINTER`](../backend/src/shared/application/fingerprinter.port.ts)                                | [`SessionTokenService`](../backend/src/shared/infrastructure/security/session-token.service.ts) (`useExisting`: HMAC-SHA256 with the session secret)                                                                                                                                                                         | [`core.module.ts`](../backend/src/shared/infrastructure/core.module.ts)                 |

`CoreModule`, `PrismaModule`, `SecurityModule` and `ConfigModule` are `@Global()`, so every context can inject `PrismaService`, `APP_CONFIG` and the shared ports without importing those modules.

### Inbound side

- **Inbound port:** [`UseCase<Input, Output, Failure>`](../backend/src/shared/application/use-case.ts), one `execute()` that returns `ResultAsync<Output, Failure>`.
- **Driving adapters:** the controllers in [`entry-points/api`](../backend/src/entry-points/api) and [`ReconcileTransactionsJob`](../backend/src/entry-points/jobs/reconcile-transactions.job.ts). Both call the same use cases (for example, the job and `GET /transactions/:id` both go through `SyncTransactionUseCase`).
- **Test doubles:** [`backend/test/fakes`](../backend/test/fakes) has in-memory implementations of the product, customer and transaction repositories, a fake payment gateway and a fixed clock; the use case unit tests and the HTTP e2e tests run on them (see [testing.md](testing.md)).

### Example: wiring the payment gateway

From [`transactions.module.ts`](../backend/src/contexts/transactions/transactions.module.ts):

```ts
/** Timeouts sized for a synchronous checkout behind CloudFront (30 s origin timeout) */
const GATEWAY_RETRY_POLICY = {
  maxAttempts: 3,
  baseDelayMs: 250,
  maxDelayMs: 2_000,
  timeoutMs: 4_000,
  budgetMs: 9_000
};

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
  provide: GetTokenizationKeyUseCase,
  useFactory: (gateway: PaymentGateway, cache: Cache) =>
    new GetTokenizationKeyUseCase(gateway, cache),
  inject: [PAYMENT_GATEWAY, CACHE]
},
```

The domain port ([`payment-gateway.port.ts`](../backend/src/contexts/transactions/domain/payment-gateway.port.ts)) speaks only domain language (`ChargeRequest`, `GatewayTransaction`, `AcceptanceTokens`) and never mentions HTTP or the provider. The adapter owns the wire format (snake_case bodies, auth headers, integrity signature) and parses every answer with zod. Swapping the provider, or replacing it with the fake in tests, does not touch a single use case.

## Railway-oriented programming and errors

### neverthrow

[`shared/domain/result.ts`](../backend/src/shared/domain/result.ts) is the only file that imports `neverthrow`; everything else imports `ok`, `err`, `okAsync`, `errAsync`, `Result` and `ResultAsync` from it. Every use case and every repository method returns a `Result`/`ResultAsync`:

- the success track is composed with `andThen` (next step that can fail) and `map` (pure transformation);
- the first `err` short-circuits the rest of the pipeline;
- `orElse` recovers from specific errors (for example, `DuplicateIdempotencyKeyError` becomes a replay, a gateway outage becomes "stay `PENDING`");
- infrastructure exceptions are caught at the adapter boundary with `ResultAsync.fromPromise(promise, mapError)` and become `UnexpectedError` (or a specific domain error, such as a Prisma `P2002` unique violation becoming `DuplicateIdempotencyKeyError` or `EmailAlreadyRegisteredError`).

Exceptions are reserved for bugs and for the very end of the railway: [`resolveResult`](../backend/src/entry-points/api/http/resolve-result.ts) awaits the `ResultAsync` in the controller and throws a `DomainErrorException` on the error track, which the global [`ProblemDetailsFilter`](../backend/src/entry-points/api/http/problem-details.filter.ts) turns into a response.

### DomainError

[`DomainError`](../backend/src/shared/domain/domain-error.ts) has a `kind` (what went wrong, transport-agnostic), a stable machine-readable `code`, a `message` and optional `details`. `UnexpectedError` additionally carries a `cause` that is logged but never exposed.

| Kind           | HTTP status | Problem title         |
| -------------- | ----------- | --------------------- |
| `VALIDATION`   | 422         | Unprocessable Content |
| `NOT_FOUND`    | 404         | Not Found             |
| `CONFLICT`     | 409         | Conflict              |
| `RATE_LIMITED` | 429         | Too Many Requests     |
| `UNAVAILABLE`  | 503         | Service Unavailable   |
| `UNEXPECTED`   | 500         | Internal Server Error |

The mapping lives only in [`problem-details.ts`](../backend/src/entry-points/api/http/problem-details.ts) (`STATUS_BY_KIND`).

### Error codes

Domain errors that can reach a client:

| Code                          | Kind         | HTTP | Raised by                                                                         | `details` in the body                                   |
| ----------------------------- | ------------ | ---- | --------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `INVALID_CUSTOMER`            | VALIDATION   | 422  | `Customer.create` (email, full name, phone, legal id format)                      | `field`                                                 |
| `INVALID_DELIVERY_ADDRESS`    | VALIDATION   | 422  | `createDeliveryAddress`                                                           | `field`                                                 |
| `INVALID_PAYMENT_DETAILS`     | VALIDATION   | 422  | `createPaymentDetails` (token format, brand, last four, installments)             | `field`                                                 |
| `INVALID_QUANTITY`            | VALIDATION   | 422  | `FeesPolicy.quote` (integer 1 to 5)                                               | `maxUnits`                                              |
| `IDEMPOTENCY_KEY_REUSED`      | VALIDATION   | 422  | `CreateTransactionUseCase` (same key, different payload)                          |                                                         |
| `PRODUCT_NOT_FOUND`           | NOT_FOUND    | 404  | product lookups                                                                   | `productId`                                             |
| `CUSTOMER_NOT_FOUND`          | NOT_FOUND    | 404  | `CreateTransactionUseCase`                                                        | `customerId`                                            |
| `TRANSACTION_NOT_FOUND`       | NOT_FOUND    | 404  | `GetTransactionUseCase` (by id or by Idempotency-Key)                             |                                                         |
| `DELIVERY_NOT_FOUND`          | NOT_FOUND    | 404  | `GetDeliveryUseCase`                                                              | `deliveryId`                                            |
| `OUT_OF_STOCK`                | CONFLICT     | 409  | `FeesPolicy.quote`, or the conditional reservation in the repository              | `productId`, `available`                                |
| `QUOTE_CHANGED`               | CONFLICT     | 409  | `CreateTransactionUseCase` (`expectedTotalInCents` differs from the server quote) | `expectedTotalInCents`, `totalInCents`                  |
| `REQUEST_IN_PROGRESS`         | CONFLICT     | 409  | `CreateTransactionUseCase` (same key still being processed)                       |                                                         |
| `TOO_MANY_PAYMENT_ATTEMPTS`   | RATE_LIMITED | 429  | `CreateTransactionUseCase` (per-email limit)                                      | `retryAfterSeconds` (+ `Retry-After`)                   |
| `PAYMENT_GATEWAY_UNAVAILABLE` | UNAVAILABLE  | 503  | gateway adapter (acceptance tokens, tokenization key)                             |                                                         |
| `UNEXPECTED_ERROR`            | UNEXPECTED   | 500  | any adapter failure (database down, corrupted row)                                | none; `detail` is always "An unexpected error occurred" |

Internal errors that never reach a client: `DUPLICATE_IDEMPOTENCY_KEY` (recovered as a replay), `DUPLICATE_REFERENCE` and `PAYMENT_REJECTED` (absorbed after the transaction exists; see [payment-flow.md](payment-flow.md#the-charge-a-single-attempt)), `EMAIL_ALREADY_REGISTERED` (recovered by re-reading the winner's row) and `INVALID_PRODUCT` (a corrupted product row is mapped to `UNEXPECTED_ERROR`).

Errors that do not come from the domain:

| Source                                                                        | HTTP       | `code`                                                     |
| ----------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------- |
| `ValidationPipe` (DTO), `ParseUUIDPipe`, missing or invalid `Idempotency-Key` | 400        | `BAD_REQUEST` (+ `errors[]`)                               |
| `originVerify` middleware (missing or wrong `X-Origin-Verify`)                | 403        | `FORBIDDEN`                                                |
| Unknown route                                                                 | 404        | `NOT_FOUND`                                                |
| Body over 10 kB (body-parser)                                                 | 413        | `PAYLOAD_TOO_LARGE`                                        |
| Throttler guard                                                               | 429        | `TOO_MANY_REQUESTS` (+ `retryAfterSeconds`, `Retry-After`) |
| Any other `HttpException`                                                     | its status | `HTTP_<status>`                                            |
| Anything unhandled                                                            | 500        | `UNEXPECTED_ERROR`                                         |

### RFC 9457 problem+json

Every error leaves the API with `Content-Type: application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "The total changed since the summary was shown",
  "code": "QUOTE_CHANGED",
  "expectedTotalInCents": 25230000,
  "totalInCents": 26230000,
  "instance": "/api/v1/transactions",
  "traceId": "4f0c..."
}
```

- `code` is a stable extension the frontend switches on; `detail` is human-readable.
- Domain `details` are spread as extension members after passing through the sanitizer, so personal data is never echoed back. `UNEXPECTED` errors expose no details at all.
- `traceId` is the request id (same value as the `X-Request-Id` response header and the log entries).
- On 429, the filter also sets `Retry-After` from `retryAfterSeconds`.
- Errors with status 500 or more are logged with the sanitized cause; no stack trace ever reaches the client.

## API contract

Global prefix `api` ([`configure-app.ts`](../backend/src/configure-app.ts)), URI versioning (`VersioningType.URI`) and every controller declares `version: '1'`, so business routes live under `/api/v1/...`. Health checks are `VERSION_NEUTRAL` (`/api/health`). Swagger UI is served at `/api/docs` and the OpenAPI document at `/api/docs/openapi.json` ([`swagger.ts`](../backend/src/entry-points/api/swagger.ts)); in production it is behind the origin secret like every other path.

### Endpoints

| Method | Path                                        | Request                                                        | Success                                                               | Errors                                       |
| ------ | ------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| GET    | `/api/v1/products`                          |                                                                | 200 `ProductResponse[]` (sorted by name)                              | 500                                          |
| GET    | `/api/v1/products/:id`                      | `id` UUID                                                      | 200 `ProductResponse`                                                 | 400, 404                                     |
| GET    | `/api/v1/products/:id/stock`                | `id` UUID                                                      | 200 `{ productId, stock, reserved, available }`                       | 400, 404                                     |
| POST   | `/api/v1/sessions`                          | cookie (optional)                                              | 201 new session (cookie set) or 200 still valid, body `{ expiresAt }` | 429                                          |
| GET    | `/api/v1/checkout/quote`                    | query `productId` (UUID), `quantity` (int 1 to 5)              | 200 `QuoteResponse`                                                   | 400, 404, 409 `OUT_OF_STOCK`, 422            |
| GET    | `/api/v1/payment-gateway/acceptance-tokens` |                                                                | 200 two tokens + two https permalinks                                 | 503                                          |
| GET    | `/api/v1/payment-gateway/tokenization-key`  |                                                                | 200 `{ publicKey }` (PEM, cached 1 h)                                 | 503                                          |
| POST   | `/api/v1/customers`                         | `RegisterCustomerRequest`                                      | 201 `{ id }`, whether the email was new or known                      | 400, 422                                     |
| POST   | `/api/v1/transactions`                      | header `Idempotency-Key` (UUID v4), `CreateTransactionRequest` | 201 `TransactionResponse` (`Idempotent-Replayed: true` on a replay)   | 400, 404, 409, 422, 429                      |
| GET    | `/api/v1/transactions`                      | header `Idempotency-Key`                                       | 200 `TransactionResponse`                                             | 400, 404 (the payment never reached the API) |
| GET    | `/api/v1/transactions/:id`                  | `id` UUID                                                      | 200 `TransactionResponse` (lazily synced while `PENDING`)             | 400, 404                                     |
| GET    | `/api/v1/deliveries/:id`                    | `id` UUID                                                      | 200 `DeliveryResponse`                                                | 400, 404                                     |
| GET    | `/api/health`                               |                                                                | 200 (liveness, no checks)                                             |                                              |
| GET    | `/api/health/ready`                         |                                                                | 200 if `SELECT 1` succeeds                                            | 503                                          |

Every route can also answer 403 (origin secret), 413 (body size) and 429 (throttler), except that health checks skip the throttler (`@SkipThrottle()`).

### Headers

| Header                      | Direction | Where                                     | Meaning                                                                                                                                                                                                                        |
| --------------------------- | --------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Idempotency-Key`           | request   | `POST /transactions`, `GET /transactions` | Mandatory UUID v4 ([`idempotency-key.decorator.ts`](../backend/src/entry-points/api/http/idempotency-key.decorator.ts)), lowercased before use. It travels in a header, never in the URL, so it does not end up in access logs |
| `Idempotent-Replayed: true` | response  | `POST /transactions`                      | The answer is a previously created transaction; nothing was charged again                                                                                                                                                      |
| `Retry-After`               | response  | any 429                                   | Seconds to wait (also `retryAfterSeconds` in the body)                                                                                                                                                                         |
| `X-Request-Id`              | both      | every request                             | Reused if it matches `^[\w-]{8,64}$`, otherwise a new UUID; echoed back                                                                                                                                                        |
| `X-Origin-Verify`           | request   | every request (production)                | Secret only CloudFront knows                                                                                                                                                                                                   |
| `Cache-Control: no-store`   | response  | every response                            | Prices, stock and personal data are never cached                                                                                                                                                                               |
| `Set-Cookie`                | response  | `POST /sessions`                          | Anonymous session cookie                                                                                                                                                                                                       |

### Responses worth knowing

- `ProductResponse`: `id, sku, name, description, imagePath, priceInCents, currency, availableUnits`. `availableUnits = stock - reserved`; raw `stock` and `reserved` are only on `/stock`.
- `QuoteResponse`: `productId, quantity, unitPriceInCents, productAmountInCents, baseFeeInCents, deliveryFeeInCents, totalInCents, currency`.
- `TransactionResponse`: `id, number, status, statusReason, productId, quantity, amounts{unitPriceInCents, productAmountInCents, baseFeeInCents, deliveryFeeInCents, totalInCents}, currency, card{brand, lastFour}, installments, delivery, createdAt, finalizedAt`. It never includes the reference, the gateway id, the idempotency key or the request hash.
- `DeliveryResponse`: `id, transactionId, status, city, region, recipient`. The recipient is shortened to first name plus last initial ("Ana P."); the full address and phone stay on the server.
- `RegisteredCustomerResponse`: only `{ id }`. Answering differently for a known email would allow email enumeration.

### Validation

Two layers, on purpose:

1. **Shape at the edge.** A global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`: unknown properties are rejected with 400, types are coerced only where a DTO says so (`@Type(() => Number)` on the quote query). `ParseUUIDPipe` on every `:id`. Express 5's default "simple" query parser means no nested query objects.
2. **Business formats in the domain.** Value objects normalize and validate, returning `Result` errors (422).

| Field                                  | DTO (400)                                                                                                        | Domain (422)                                                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `email`                                | `@IsEmail`, max 254                                                                                              | trimmed + lowercased, `^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`, max 254 ([`customer.entity.ts`](../backend/src/contexts/customers/domain/customer.entity.ts)) |
| `fullName`                             | string, 3 to 120                                                                                                 | at least two words of letters (Unicode), apostrophes, dots, hyphens; spaces collapsed; max 120                                                       |
| `phone` (customer and delivery)        | string, 10 to 16                                                                                                 | spaces, parentheses, dashes and a `+57`/`57` prefix stripped, then `^3\d{9}$` (Colombian mobile)                                                     |
| `legalIdType` / `legalId`              | `IsIn(CC, CE, NIT, PP, TI)` / string 5 to 20                                                                     | spaces, dots, dashes removed, uppercased; CC `^\d{6,10}$`, CE and PP `^[A-Z0-9]{6,12}$`, NIT `^\d{9,10}$`, TI `^\d{10,11}$`                          |
| `delivery.recipientName`               | 3 to 120                                                                                                         | spaces collapsed, 3 to 120 ([`delivery-address.ts`](../backend/src/contexts/deliveries/domain/delivery-address.ts))                                  |
| `delivery.addressLine` / `city`        | 5 to 200 / 2 to 80                                                                                               | same bounds after normalization                                                                                                                      |
| `delivery.region`                      | one of the 33 values in [`colombian-regions.ts`](../backend/src/contexts/deliveries/domain/colombian-regions.ts) | same list                                                                                                                                            |
| `delivery.postalCode`                  | optional, `^\d{6}$`                                                                                              | same                                                                                                                                                 |
| `payment.cardToken`                    | string, 8 to 200                                                                                                 | `^tok_[\w-]{8,}$` ([`payment-details.ts`](../backend/src/contexts/transactions/domain/payment-details.ts))                                           |
| `payment.brand`                        | `VISA` or `MASTERCARD`                                                                                           | same                                                                                                                                                 |
| `payment.lastFour`                     | `^\d{4}$`                                                                                                        | same                                                                                                                                                 |
| `payment.installments`                 | int 1 to 36                                                                                                      | int 1 to 36 (`MAX_INSTALLMENTS`)                                                                                                                     |
| `quantity`                             | int 1 to 5                                                                                                       | int 1 to 5 (`MAX_UNITS_PER_ORDER`) and `<= stock - reserved` ([`fees.policy.ts`](../backend/src/contexts/transactions/domain/fees.policy.ts))        |
| `acceptanceToken`, `personalAuthToken` | string, 10 to 2000                                                                                               | verified by the gateway (single-use)                                                                                                                 |
| `expectedTotalInCents`                 | int >= 1                                                                                                         | must equal the server quote, otherwise 409 `QUOTE_CHANGED`                                                                                           |

Prices and fees never come from the client: [`FeesPolicy`](../backend/src/contexts/transactions/domain/fees.policy.ts) computes `total = unitPrice * quantity + baseFee + deliveryFee` from the catalog and configuration (`BASE_FEE_IN_CENTS`, default 350,000 = COP 3,500; `DELIVERY_FEE_IN_CENTS`, default 900,000 = COP 9,000). The client sends `expectedTotalInCents` only so that a price change between the summary and the payment is confirmed again instead of charged silently.

## Data model

Source: [`schema.prisma`](../backend/prisma/schema.prisma), [`20261213014050_init_products/migration.sql`](../backend/prisma/migrations/20261213014050_init_products/migration.sql) and [`20261213034803_checkout/migration.sql`](../backend/prisma/migrations/20261213034803_checkout/migration.sql).

```mermaid
erDiagram
  products ||--o{ transactions : "sold in"
  customers ||--o{ transactions : pays
  customers ||--o{ deliveries : receives
  transactions ||--|| deliveries : ships
  transactions ||--o{ transaction_status_changes : "audited by"

  products {
    uuid id PK "uuid v7 (Prisma default)"
    text sku UK
    text name
    text description
    text image_path
    int price_in_cents "CHECK > 0"
    char3 currency "default COP"
    int stock "CHECK >= 0"
    int reserved "CHECK 0..stock"
  }
  customers {
    uuid id PK
    text email UK "trimmed, lowercased"
    text full_name
    text phone
    LegalIdType legal_id_type
    text legal_id
  }
  transactions {
    uuid id PK
    serial number UK
    text reference UK "= id, sent to the gateway"
    uuid idempotency_key UK
    char64 request_hash
    uuid customer_id FK
    uuid product_id FK
    int quantity "CHECK 1..5"
    int unit_price_in_cents
    int product_amount_in_cents
    int base_fee_in_cents
    int delivery_fee_in_cents
    int total_in_cents
    char3 currency
    TransactionStatus status
    text status_reason
    text gateway_transaction_id UK
    CardBrand card_brand
    char4 card_last_four
    int installments "CHECK 1..36"
    int sync_attempts
    timestamptz next_sync_at
    timestamptz finalized_at
  }
  deliveries {
    uuid id PK
    uuid transaction_id FK,UK
    uuid customer_id FK
    text recipient_name
    text phone
    text address_line
    text city
    text region
    text postal_code
    DeliveryStatus status
  }
  transaction_status_changes {
    uuid id PK
    uuid transaction_id FK
    TransactionStatus from_status
    TransactionStatus to_status
    text reason
    StatusChangeSource source
  }
```

Every table also has `created_at` (`timestamptz(3)`, default now) and, except the audit table, `updated_at`.

### Enums

| Enum                 | Values                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------- |
| `LegalIdType`        | `CC`, `CE`, `NIT`, `PP`, `TI`                                                          |
| `TransactionStatus`  | `PENDING`, `APPROVED`, `DECLINED`, `VOIDED`, `ERROR`                                   |
| `DeliveryStatus`     | `PENDING`, `ASSIGNED`, `CANCELLED`                                                     |
| `CardBrand`          | `VISA`, `MASTERCARD`                                                                   |
| `StatusChangeSource` | `API` (creation or charge answer), `SYNC` (client poll), `RECONCILER` (background job) |

### Constraints and indexes

Prisma has no `CHECK` support, so the invariants are written by hand at the end of each migration, as a last line of defence behind the domain:

| Table          | Constraint                        | Rule                                                                                            |
| -------------- | --------------------------------- | ----------------------------------------------------------------------------------------------- |
| `products`     | `products_price_positive`         | `price_in_cents > 0`                                                                            |
| `products`     | `products_stock_non_negative`     | `stock >= 0`                                                                                    |
| `products`     | `products_reserved_non_negative`  | `reserved >= 0`                                                                                 |
| `products`     | `products_reserved_within_stock`  | `reserved <= stock`                                                                             |
| `transactions` | `transactions_quantity_range`     | `quantity BETWEEN 1 AND 5`                                                                      |
| `transactions` | `transactions_installments_range` | `installments BETWEEN 1 AND 36`                                                                 |
| `transactions` | `transactions_amounts_positive`   | unit price and product amount `> 0`, base and delivery fee `>= 0`                               |
| `transactions` | `transactions_total_consistent`   | `product_amount = unit_price * quantity` and `total = product_amount + base_fee + delivery_fee` |
| `transactions` | `transactions_final_has_date`     | `(status = 'PENDING') = (finalized_at IS NULL)`                                                 |

Unique indexes: `products.sku`, `customers.email`, `transactions.number`, `transactions.reference`, `transactions.idempotency_key`, `transactions.gateway_transaction_id`, `deliveries.transaction_id` (one delivery per transaction). Secondary indexes: `transactions(status, next_sync_at)` for the reconciler query, and `transaction_status_changes(transaction_id)`. All foreign keys are `ON DELETE RESTRICT`.

### Design notes

- **Money in integer cents** (`Int`), never floating point. Currency is an ISO 4217 `CHAR(3)` (`COP`).
- **Snapshot of amounts**: a transaction stores unit price, product amount, both fees and the total as they were when it was created, so later catalog or fee changes never alter a past payment, and the CHECK keeps the breakdown consistent.
- **Stock and reservations**: `stock` is what the warehouse has; `reserved` is held by `PENDING` payments; `available = stock - reserved`. An approval moves units out of both, any other outcome releases the reservation (see [payment-flow.md](payment-flow.md#stock-reservation-and-exactly-once-finalization)).
- **IDs**: products get a UUID v7 from the Prisma client default; customers, transactions and deliveries get a UUID v4 from the `IdGenerator` port, so the use case knows the transaction id (which is also the gateway `reference`) before inserting. `number` is a `SERIAL` shown to the customer.
- **Sync bookkeeping** on the transaction: `sync_attempts`, `next_sync_at` (indexed with `status`) and `finalized_at`.
- **Audit trail**: `transaction_status_changes` gets a row on creation (`null -> PENDING`, source `API`) and one on finalization (`PENDING -> final`, with reason and source), written in the same database transaction as the change.
- **Customers** are never updated by the API: a known email reuses the stored row untouched.
- **Card data**: only `card_brand` and `card_last_four`. The card token is used for the charge and is not stored.

### Seed

[`prisma/seed.ts`](../backend/prisma/seed.ts) upserts six products by SKU: `AUD-AURA-01` (stock 12), `WCH-PULSE-02` (7), `KBD-NOVA-75` (1, the "last unit" case), `MSE-ORBIT-01` (25), `SPK-DRIFT-10` (0, sold out) and `PWB-VOLT-20` (18). On insert it sets the stock; on update it refreshes only name, description, image path and price, so purchases survive a redeploy. It is compiled with the app (`node dist/prisma/seed.js`, configured in [`prisma.config.ts`](../backend/prisma.config.ts)) and run by the migrator on every deploy.

## Cross-cutting concerns

### Configuration

[`app-config.ts`](../backend/src/config/app-config.ts) parses `process.env` with a zod schema once, in `ConfigModule` (global, token `APP_CONFIG`). An invalid environment stops the process at startup with every issue listed. `main.ts` loads `.env` with `process.loadEnvFile()` when the file exists (local development).

| Variable                                                                       | Default                 | Notes                                            |
| ------------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------ |
| `NODE_ENV`                                                                     | `development`           | `development`, `test`, `production`              |
| `PORT`                                                                         | 3000                    |                                                  |
| `LOG_LEVEL`                                                                    | `info`                  | pino levels                                      |
| `DATABASE_URL`                                                                 | required                | must start with `postgres://` or `postgresql://` |
| `CORS_ORIGINS`                                                                 | empty                   | comma-separated; must be empty in production     |
| `ORIGIN_VERIFY_SECRET`                                                         | none                    | min 32 chars; required in production             |
| `TRUST_PROXY_HOPS`                                                             | 1                       | Express `trust proxy`                            |
| `SESSION_SECRET`                                                               | random per process      | min 32 chars; required in production             |
| `SESSION_TTL_MINUTES`                                                          | 120                     |                                                  |
| `RATE_LIMIT_IP_PER_MINUTE`                                                     | 300                     |                                                  |
| `RATE_LIMIT_SESSION_PER_MINUTE`                                                | 60                      |                                                  |
| `RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES`                                      | 10                      |                                                  |
| `RATE_LIMIT_MAX_TRACKED_CLIENTS`                                               | 50,000                  | bound of every in-memory counter store           |
| `RATE_LIMIT_PAYMENT_PER_10_MINUTES`                                            | 5                       |                                                  |
| `RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES`                                      | 5                       |                                                  |
| `PAYMENT_GATEWAY_BASE_URL`, `_PUBLIC_KEY`, `_PRIVATE_KEY`, `_INTEGRITY_SECRET` | required outside `test` | base URL must be `https://` in production        |
| `BASE_FEE_IN_CENTS`                                                            | 350,000                 |                                                  |
| `DELIVERY_FEE_IN_CENTS`                                                        | 900,000                 |                                                  |
| `RECONCILER_ENABLED`                                                           | `true` except in `test` |                                                  |
| `RECONCILER_INTERVAL_MS`                                                       | 15,000                  | min 1,000                                        |

### Logging, redaction and request id

- `nestjs-pino` with options from [`logger.options.ts`](../backend/src/shared/infrastructure/logger/logger.options.ts). JSON logs; in the deployment they go to CloudWatch through the Docker `awslogs` driver (see [infrastructure.md](infrastructure.md)).
- **Request id**: `genReqId` reuses an incoming `X-Request-Id` only if it matches `^[\w-]{8,64}$` (nothing that can inject into logs), otherwise generates a UUID, and sets it on the response. The problem body exposes it as `traceId`.
- Requests to `/api/health*` are not auto-logged.
- **Redaction**: every log entry goes through `sanitize` (`formatters.log`), and so do error serializers. The sanitizer ([`sensitive-data.ts`](../backend/src/shared/infrastructure/security/sensitive-data.ts)) is a dependency-free set of pure functions:
  - keys redacted to `[REDACTED]` (case-insensitive, ignoring `-` and `_`): `authorization`, `cookie`, `set-cookie`, `x-origin-verify`, `apikey`, `password`, `secret`, `signature`, card fields (`cardnumber`, `pan`, `cvc`, `cvv`, `cardholder`, `expmonth`, `expyear`), and PII (`email`, `phone`, `legalid`, `document`, `fullname`, `recipientname`, `address`, `addressline`, `ip`), plus any key ending in `token`, `secret`, `password`, `email` or `phone`;
  - free text scrubbed: `Bearer` credentials, `pub_`/`prv_`/`pk_`/`sk_` keys (`[KEY]`), emails (`[EMAIL]`), 13 to 19 digit sequences (`[PAN]`) and database or cache connection strings (`[CONNECTION_STRING]`);
  - errors keep type, scrubbed message, `code` and nested `cause` (depth 8); the stack only when `NODE_ENV=development`.
- The same sanitizer cleans `details` in problem responses.

### Sessions

[`SessionTokenService`](../backend/src/shared/infrastructure/security/session-token.service.ts) issues stateless anonymous sessions: `<id>.<expiresAtSeconds>.<hmac>`, where `id` is 32 random bytes (base64url) and the HMAC is SHA-256 with `SESSION_SECRET`. Verification uses `timingSafeEqual` and checks expiry; nothing is stored server-side. `POST /api/v1/sessions` returns 201 and sets the cookie, or 200 if the current cookie is still valid. The cookie is `HttpOnly`, `SameSite=Strict`, `Path=/`, with `Expires`; in production it is named `__Host-sid` and `Secure` (outside production, `sid`). The session exists only to key rate limits; the same service's `fingerprint()` (HMAC of `fp:<value>`) is the `Fingerprinter` port, so no raw IPs, session ids or emails are kept in memory as keys.

### Rate limiting

Two mechanisms, both in memory (single instance, no Redis):

**HTTP throttler** ([`rate-limit.ts`](../backend/src/entry-points/api/http/rate-limit.ts)), `@nestjs/throttler` registered as the global `APP_GUARD` (`ClientThrottlerGuard`) with a [`BoundedThrottlerStorage`](../backend/src/shared/infrastructure/rate-limit/bounded-throttler.storage.ts) (fixed windows, LRU eviction above `RATE_LIMIT_MAX_TRACKED_CLIENTS`, because the library default is an unbounded `Map`). Keys are `<throttler>|<fingerprint>`, global per client rather than per route.

| Throttler       | Window | Default limit | Deployed limit | Key                                 | Applies to                                      |
| --------------- | ------ | ------------- | -------------- | ----------------------------------- | ----------------------------------------------- |
| `ip`            | 1 min  | 300           | 300            | HMAC of the viewer IP               | every route except health                       |
| `session`       | 1 min  | 60            | 60             | HMAC of the session id (IP if none) | every route except `POST /sessions` and health  |
| `session-issue` | 10 min | 10            | 10             | HMAC of the IP                      | only `POST /sessions` (`@SessionIssuance()`)    |
| `payment`       | 10 min | 5             | **20**         | HMAC of the session id (IP if none) | only `POST /transactions` (`@PaymentAttempt()`) |

**Business limiter** in the use case: `CreateTransactionUseCase` consumes the `RateLimiter` port with key `payment:email:<HMAC of the email>`, `RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES` attempts every 15 minutes (default 5, **20** in the deployment). It limits card testing across sessions and IPs. It returns the domain error `TOO_MANY_PAYMENT_ATTEMPTS`.

The deployed values come from [`deploy.sh.tftpl`](../infra/modules/compute/deploy.sh.tftpl), which writes `RATE_LIMIT_PAYMENT_PER_10_MINUTES=20` and `RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES=20` so evaluators can repeat the flow; every other limit keeps its default. `trust proxy` is set to `TRUST_PROXY_HOPS` (1, CloudFront), so `req.ip` is the viewer and not the edge node. Every 429 carries `Retry-After` and `retryAfterSeconds` (the guard overrides `throwThrottlingException` because the library only sets `Retry-After-<name>`).

### HTTP hardening

Set in [`configure-app.ts`](../backend/src/configure-app.ts), in this order:

1. **`originVerify`** ([`origin-verify.middleware.ts`](../backend/src/entry-points/api/http/origin-verify.middleware.ts)), the first middleware: requires `X-Origin-Verify` equal to `ORIGIN_VERIFY_SECRET`. Both values are hashed with SHA-256 before `timingSafeEqual` (equal-length buffers, constant time). Otherwise 403 problem+json. Runs before Swagger, body parsing, throttling and the 404 handler, so nothing is reachable directly. Disabled when no secret is configured (local development).
2. `trust proxy`, `x-powered-by` disabled, JSON body limit `10kb`.
3. **Helmet** with its default headers (HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, cross-origin policies...) and a custom CSP `default-src 'none'; frame-ancestors 'none'` plus `X-Frame-Options: DENY`. Under `/api/docs` a second helmet relaxes CSP only for Swagger UI (`style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`).
4. `Cache-Control: no-store` on every response.
5. CORS only if `CORS_ORIGINS` is set (local development); production forbids it because CloudFront serves SPA and API from one origin.
6. Global prefix, URI versioning, `ValidationPipe`, Swagger, shutdown hooks.

### Timeouts

| Where                               | Value     | Source                                                                                                                   |
| ----------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Node `server.requestTimeout`        | 30 s      | [`main.ts`](../backend/src/main.ts) (CloudFront gives up on the origin after 30 s)                                       |
| Node `server.headersTimeout`        | 15 s      | `main.ts` (slow-client protection)                                                                                       |
| Node `server.keepAliveTimeout`      | 10 s      | `main.ts` (longer than CloudFront's 5 s origin keep-alive, so the edge never reuses a closed socket)                     |
| DB pool connection timeout          | 5 s       | [`prisma.service.ts`](../backend/src/shared/infrastructure/prisma/prisma.service.ts)                                     |
| DB `statement_timeout`              | 10 s      | `prisma.service.ts`                                                                                                      |
| Gateway reads, per attempt / budget | 4 s / 9 s | [`transactions.module.ts`](../backend/src/contexts/transactions/transactions.module.ts)                                  |
| Gateway charge (single attempt)     | 10 s      | [`http-payment-gateway.adapter.ts`](../backend/src/contexts/transactions/infrastructure/http-payment-gateway.adapter.ts) |

### Database connection

`PrismaService` extends the generated client with the `@prisma/adapter-pg` driver adapter and a bounded pool: `max: 10` connections, `connectionTimeoutMillis: 5000`, `idleTimeoutMillis: 30000`, `statement_timeout: 10000` (a `db.t4g.micro` allows about 80 connections). It connects in `onModuleInit` and disconnects in `onModuleDestroy`; `app.enableShutdownHooks()` makes Nest run those hooks on `SIGTERM` (for example `docker stop` during a deploy).

TLS to RDS is configured by the deploy script, not by the code: the API and the seed (driver `pg`) use `sslmode=verify-full&sslrootcert=/etc/ssl/rds/ca.pem`; the Prisma CLI in the migrator uses `sslmode=require&sslcert=<CA>&sslaccept=strict` through `MIGRATE_DATABASE_URL`, because the two tools spell certificate verification differently ([`migrate.sh`](../backend/migrate.sh), [`deploy.sh.tftpl`](../infra/modules/compute/deploy.sh.tftpl)). RDS also has `rds.force_ssl` (see [infrastructure.md](infrastructure.md)).

### Health checks

[`health.controller.ts`](../backend/src/entry-points/api/health/health.controller.ts) uses `@nestjs/terminus`: `GET /api/health` is liveness (no checks); `GET /api/health/ready` runs `SELECT 1` through Prisma ([`database.health.ts`](../backend/src/entry-points/api/health/database.health.ts)) and answers 503 when the database is unreachable. Both skip the throttler and are excluded from request logs, but still require the origin secret. The Docker `HEALTHCHECK` calls `/api/health` with the secret; the deploy script waits for `/api/health/ready` (45 tries, 2 s apart) before keeping a new container, and rolls back to the previous image otherwise.

## Docker images

One multi-stage [`Dockerfile`](../backend/Dockerfile), base `node:24.24.0-alpine` pinned by digest, `NODE_ENV=production`:

| Stage           | Purpose                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`          | Node image, `WORKDIR /app`                                                                                                                                                                    |
| `build`         | `npm ci --include=dev`, `npm run build` (Prisma generate + `tsc`). A dummy `DATABASE_URL` satisfies `prisma.config.ts`; no database is reached                                                |
| `api-deps`      | `npm ci --omit=dev --omit=optional` (also drops the optional peers: Prisma CLI and TypeScript), cache cleaned, and the MySQL, SQLite, SQL Server and CockroachDB query compilers deleted      |
| `api`           | removes npm, npx, corepack and yarn; copies `node_modules`, `dist` and `package.json`; runs as `node`; `HEALTHCHECK` every 30 s (timeout 3 s, start period 20 s); `CMD node dist/src/main.js` |
| `migrator-deps` | `npm ci --omit=dev` (keeps the Prisma CLI), then copies to `/extras` only the packages flagged optional in the lockfile, which are exactly what `api` lacks                                   |
| `migrator`      | `FROM api` + the extras layer + `prisma.config.ts`, `migrate.sh` and `prisma/`; no health check; `ENTRYPOINT ./migrate.sh`                                                                    |
| (last)          | `FROM api`: the default target is the API                                                                                                                                                     |

[`migrate.sh`](../backend/migrate.sh) runs `prisma migrate deploy` (calling `node_modules/prisma/build/index.js` directly, because the image has no npm and no `.bin` links) with `MIGRATE_DATABASE_URL` if set, then the compiled seed, with `set -eu`.

Sizes (as measured and reported in the README): `api` is 378 MB on disk and 83 MB compressed, down from 807 MB and 173 MB; `migrator` adds one layer (284 MB, about 70 MB compressed), so a host that pulls both stores about 660 MB instead of 1.2 GB. Alpine was kept over distroless: similar size, a shell for the health check and for debugging over SSM, and an exact Node version pin.

Runtime hardening (from [`deploy.sh.tftpl`](../infra/modules/compute/deploy.sh.tftpl) and [`docker-compose.yml`](../docker-compose.yml)): non-root user, `--read-only` root filesystem with a `noexec,nosuid` 64 MB `/tmp`, `--cap-drop ALL`, `no-new-privileges`, `--pids-limit 256`, `--memory 512m`, `NODE_OPTIONS=--max-old-space-size=384`, secrets passed through env files in a private tmpfs that is deleted on exit. The migrator runs to completion before the API container is replaced. See [infrastructure.md](infrastructure.md) and [cicd.md](cicd.md).

The `.dockerignore` keeps `node_modules`, `dist`, `coverage`, `src/generated`, tests, spec files and `.env*` (except `.env.example`) out of the build context. [`.npmrc`](../backend/.npmrc) enforces `min-release-age=2`, no git or tarball dependencies, `strict-allow-scripts` (install scripts must be allow-listed in `package.json#allowScripts`) and exact versions.

## Notable patterns

| Pattern                                                              | Where                                                                                                                                                                                                 | Why it matters                                                                             |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Factory-built use cases, Symbol tokens                               | every `*.module.ts` in [`contexts/`](../backend/src/contexts)                                                                                                                                         | Application code is framework-free and trivially unit-testable                             |
| Single `neverthrow` seam                                             | [`result.ts`](../backend/src/shared/domain/result.ts)                                                                                                                                                 | The library can be swapped in one file                                                     |
| Entities with private constructors and `create()` returning `Result` | [`product.entity.ts`](../backend/src/contexts/products/domain/product.entity.ts), [`customer.entity.ts`](../backend/src/contexts/customers/domain/customer.entity.ts)                                 | Invariants checked once; a corrupted row becomes `UNEXPECTED_ERROR` instead of propagating |
| Conditional `UPDATE` for reservations                                | [`prisma-transaction.repository.ts`](../backend/src/contexts/transactions/infrastructure/prisma-transaction.repository.ts)                                                                            | No overselling without explicit locks                                                      |
| Guarded state transition (`WHERE status = 'PENDING'`)                | same file, `finalize`                                                                                                                                                                                 | Effects (stock, delivery, audit) applied exactly once whoever finalizes                    |
| Synchronous in-memory claim of the idempotency key                   | [`create-transaction.use-case.ts`](../backend/src/contexts/transactions/application/create-transaction.use-case.ts)                                                                                   | A concurrent duplicate cannot race to a second charge                                      |
| Canonical request hash                                               | [`request-hash.ts`](../backend/src/shared/application/request-hash.ts)                                                                                                                                | Same payload, same SHA-256, whatever the key order                                         |
| Resilient HTTP client with full jitter and a time budget             | [`resilient-http-client.ts`](../backend/src/shared/infrastructure/http/resilient-http-client.ts)                                                                                                      | Retries never exceed CloudFront's 30 s and never synchronize                               |
| Circuit breaker that ignores business rejections                     | [`circuit-breaker.ts`](../backend/src/shared/infrastructure/resilience/circuit-breaker.ts)                                                                                                            | A 4xx proves the dependency is up; only outages open the circuit                           |
| zod parsing of every gateway answer                                  | [`http-payment-gateway.adapter.ts`](../backend/src/contexts/transactions/infrastructure/http-payment-gateway.adapter.ts)                                                                              | External input is never trusted; consent links must be `https`                             |
| Bounded in-memory stores (LRU)                                       | [`in-memory-cache.ts`](../backend/src/shared/infrastructure/cache/in-memory-cache.ts), [`bounded-throttler.storage.ts`](../backend/src/shared/infrastructure/rate-limit/bounded-throttler.storage.ts) | A flood of distinct keys cannot exhaust memory                                             |
| HMAC fingerprints as rate-limit keys                                 | [`session-token.service.ts`](../backend/src/shared/infrastructure/security/session-token.service.ts)                                                                                                  | No raw IPs, session ids or emails in memory                                                |
| Clock and id generator as ports                                      | [`clock.port.ts`](../backend/src/shared/application/clock.port.ts), [`id-generator.port.ts`](../backend/src/shared/application/id-generator.port.ts)                                                  | Deterministic tests of expiry, backoff and references                                      |
| Non-overlapping in-process job                                       | [`reconcile-transactions.job.ts`](../backend/src/entry-points/jobs/reconcile-transactions.job.ts)                                                                                                     | No queue or extra infrastructure; a slow round never stacks                                |
| `configureApp()` shared by `main.ts` and e2e tests                   | [`configure-app.ts`](../backend/src/configure-app.ts)                                                                                                                                                 | The e2e tests exercise the real pipeline (middleware, pipes, filter, guard, headers)       |

## Known trade-offs

- **In-memory state.** The idempotency cache, the tokenization key cache and every rate-limit counter live in the process. With one instance the behavior is consistent and the `UNIQUE` idempotency key in PostgreSQL keeps payments safe across restarts, but counters reset on every deploy and would not be shared if the API scaled out. Scaling means new adapters for the `Cache` and `RateLimiter` ports and the throttler storage (for example ElastiCache), not changes to the use cases.
- **Single instance assumptions.** The reconciler is an in-process `setInterval` and its query does not use `FOR UPDATE SKIP LOCKED`. With several instances, two could look up the same transaction at the gateway; the guarded finalization would still apply the effects once, but the calls would be duplicated.
- **No user accounts, by design.** `POST /customers` is find-or-create by email and returns the existing customer's id for a known email (the same `201 { id }` shape, so it does not reveal whether the email existed), and `POST /transactions` accepts any existing `customerId`. Anyone who knows an email can therefore obtain that customer's id and start a payment under that customer's stored identity, using their own card. Customers cannot be read through the API, and transactions and deliveries are reachable only by unguessable UUIDs, but a real store would authenticate customers.
- **No refunds or voids.** `VOIDED` is accepted from the gateway and releases the reservation, but the API never initiates one.
- **Charges are never resubmitted.** A charge whose answer is lost and that does not appear at the gateway by reference within 2 minutes ends as `ERROR` (`GATEWAY_SUBMISSION_FAILED`), and the customer must pay again. See [payment-flow.md](payment-flow.md#the-reconciler).
- **Hard 1-hour expiry.** A transaction still `PENDING` after one hour is finalized as `ERROR` (`EXPIRED`) without a last gateway lookup.
- **No webhook.** The sandbox account cannot register a callback URL, so payment results come from polling plus the reconciler.
- **Plain HTTP between CloudFront and the instance**, mitigated by the origin secret and the security group (see [security.md](security.md) and [decisions.md](decisions.md)).
