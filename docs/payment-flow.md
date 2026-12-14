# Payment flow

How a card payment goes from the summary screen to a final status, centered on the backend. The layering, error model and API contract are in [backend.md](backend.md); the browser side (tokenization, persistence, refresh recovery) is in [frontend.md](frontend.md).

## Contents

- [Constraints that shape the design](#constraints-that-shape-the-design)
- [End-to-end sequence](#end-to-end-sequence)
- [State machine](#state-machine)
- [The CreateTransaction pipeline](#the-createtransaction-pipeline)
- [Idempotency](#idempotency)
- [Stock reservation and exactly-once finalization](#stock-reservation-and-exactly-once-finalization)
- [Integrity signature](#integrity-signature)
- [The charge: a single attempt](#the-charge-a-single-attempt)
- [Lazy sync on GET](#lazy-sync-on-get)
- [The reconciler](#the-reconciler)
- [Resilient HTTP client and circuit breaker](#resilient-http-client-and-circuit-breaker)
- [Card-testing guards](#card-testing-guards)
- [Failure modes](#failure-modes)

## Constraints that shape the design

- **The gateway answers asynchronously.** A charge usually comes back `PENDING`; the final status must be fetched later.
- **No webhook.** The sandbox account cannot register a callback URL, so the backend must poll the gateway itself.
- **Consent tokens are single-use** (terms and personal data authorization), and the **card token** is created in the browser and not stored by the backend. A charge request can therefore be sent only once.
- **The gateway rejects a duplicate `reference`.** The backend uses its own transaction id as the reference, which makes a second charge for the same transaction impossible at the gateway.
- **CloudFront drops origin requests after 30 s**, so every synchronous step has a time budget below that.
- **One small instance, no Redis or queues** (cost). Background work runs in-process.

The resulting design: create the transaction as `PENDING` with the stock reserved in one database transaction, charge outside that transaction, and let three actors move it to a final state with the same guarded write: the charge answer itself, client polls (`GET /transactions/:id`) and a reconciler job.

## End-to-end sequence

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (SPA)
  participant API as NestJS API
  participant DB as PostgreSQL
  participant GW as Payment gateway

  B->>API: POST /sessions (anonymous cookie)
  B->>API: POST /customers
  API->>DB: find or create by email
  API-->>B: 201 { id }
  B->>API: GET /payment-gateway/tokenization-key
  API->>GW: GET tokenization key (cached 1 h)
  B->>GW: tokenize card (JWE with that key)
  GW-->>B: card token
  B->>API: GET /checkout/quote, GET /payment-gateway/acceptance-tokens
  Note over B: idempotency key generated and persisted
  B->>API: POST /transactions + Idempotency-Key
  API->>API: claim key in memory, validate, per-email limit, quote
  API->>DB: BEGIN: reserve stock, insert transaction PENDING + delivery PENDING + history, COMMIT
  API->>GW: POST charge (reference = id, integrity signature), one attempt, 10 s
  GW-->>API: gateway transaction (usually PENDING)
  API->>DB: link gateway id, schedule next check
  API-->>B: 201 PENDING
  loop until final (1.5 s, then 3 s, then 5 s)
    B->>API: GET /transactions/:id
    opt PENDING and next check due
      API->>GW: GET transaction status
      API->>DB: finalize (guarded) or reschedule
    end
    API-->>B: status
  end
  Note over API,GW: Reconciler every 15 s: due PENDING transactions, lookup by reference, 1 h expiry
```

## State machine

[`transaction-status.ts`](../backend/src/contexts/transactions/domain/transaction-status.ts): `PENDING` is the only non-terminal state; every final state is absorbing.

```mermaid
stateDiagram-v2
  [*] --> PENDING: stock reserved, delivery PENDING
  PENDING --> APPROVED: gateway APPROVED
  PENDING --> DECLINED: gateway DECLINED
  PENDING --> VOIDED: gateway VOIDED
  PENDING --> ERROR: gateway ERROR, charge rejected, mismatch, never submitted, expired
  APPROVED --> [*]: stock taken, delivery ASSIGNED
  DECLINED --> [*]: reservation released, delivery CANCELLED
  VOIDED --> [*]: reservation released, delivery CANCELLED
  ERROR --> [*]: reservation released, delivery CANCELLED
```

Only `APPROVED` keeps the units (`keepsStock`). `status_reason` records why:

| Final status                                 | `status_reason`                                                                           | Set by                            |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------- |
| `APPROVED` / `DECLINED` / `VOIDED` / `ERROR` | the gateway's `status_message` (may be null)                                              | charge answer, poll or reconciler |
| `ERROR`                                      | the gateway's rejection detail (field messages, error type or `HTTP <status>`)            | charge refused with a 4xx         |
| `ERROR`                                      | `GATEWAY_MISMATCH`: the gateway transaction has a different reference, amount or currency | any sync                          |
| `ERROR`                                      | `GATEWAY_SUBMISSION_FAILED`: no charge found by reference 2 minutes after creation        | poll or reconciler                |
| `ERROR`                                      | `EXPIRED`: still `PENDING` 1 hour after creation                                          | poll or reconciler                |

Each transition is written to `transaction_status_changes` with its source: `API` (creation and the charge answer), `SYNC` (a client poll) or `RECONCILER`.

## The CreateTransaction pipeline

[`create-transaction.use-case.ts`](../backend/src/contexts/transactions/application/create-transaction.use-case.ts), reached through `POST /api/v1/transactions` after the global middleware (origin secret, body limit), the throttler guard (including the per-session `payment` limit) and DTO validation (see [backend.md](backend.md#validation)).

```ts
// execute(): idempotency first, then one railway
const known = this.deps.cache.get<IdempotencyRecord>(cacheKey);
if (known) return this.replayCached(known, hash);
this.deps.cache.set(cacheKey, { hash, transactionId: null }, IN_FLIGHT_TTL_MS); // synchronous claim
return this.replayFromDatabase(idempotencyKey, hash)
  .andThen((existing) => (existing ? replay(existing) : this.createAndCharge(input, hash)))
  .orElse((error) => {
    this.deps.cache.delete(cacheKey);
    return errAsync(error);
  });

// createAndCharge(): validate -> create PENDING -> charge
return this.validate(input)
  .andThen((validated) =>
    this.createPending(input, hash, validated).andThen((transaction) =>
      this.submit(transaction, validated.customer, input)
    )
  )
  .orElse((error) =>
    error instanceof DuplicateIdempotencyKeyError
      ? this.replayFromDatabase(input.idempotencyKey, hash) /* another request won the race */
      : errAsync(error)
  );
```

| #   | Step             | What happens                                                                                                                                                                               | Failure                                                                                       |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 1   | Request hash     | SHA-256 of the canonical JSON of the body (keys sorted recursively, [`request-hash.ts`](../backend/src/shared/application/request-hash.ts)). The idempotency key is not part of it         |                                                                                               |
| 2   | In-memory lookup | `idempotency:<key>` in the cache. Found: different hash, 422; still in flight, 409; done, load the transaction and replay                                                                  | 422 `IDEMPOTENCY_KEY_REUSED`, 409 `REQUEST_IN_PROGRESS`                                       |
| 3   | Claim            | Writes `{ hash, transactionId: null }` with a 60 s TTL before any `await`                                                                                                                  |                                                                                               |
| 4   | Database lookup  | `findByIdempotencyKey`: same hash, replay; different hash, 422                                                                                                                             | 422 `IDEMPOTENCY_KEY_REUSED`                                                                  |
| 5   | Address          | `createDeliveryAddress` normalizes and validates                                                                                                                                           | 422 `INVALID_DELIVERY_ADDRESS`                                                                |
| 6   | Payment details  | `createPaymentDetails`: `tok_` token format, Visa/Mastercard, 4 digits, 1 to 36 installments                                                                                               | 422 `INVALID_PAYMENT_DETAILS`                                                                 |
| 7   | Customer         | `findById(customerId)`                                                                                                                                                                     | 404 `CUSTOMER_NOT_FOUND`                                                                      |
| 8   | Per-email limit  | Consumes `payment:email:<HMAC(email)>` (15 min window)                                                                                                                                     | 429 `TOO_MANY_PAYMENT_ATTEMPTS` + `Retry-After`                                               |
| 9   | Quote            | Product lookup, `FeesPolicy.quote` (quantity 1 to 5, enough available units), and `total === expectedTotalInCents`                                                                         | 404 `PRODUCT_NOT_FOUND`, 422 `INVALID_QUANTITY`, 409 `OUT_OF_STOCK`, 409 `QUOTE_CHANGED`      |
| 10  | Create `PENDING` | One database transaction: conditional stock reservation, transaction row (amounts snapshot, `reference = id`, `next_sync_at = now`), delivery row `PENDING`, history row `null -> PENDING` | 409 `OUT_OF_STOCK` (lost the race for the last units), duplicate key handled as a replay, 500 |
| 11  | Charge           | Outside the database transaction, one attempt with a 10 s timeout ([details](#the-charge-a-single-attempt))                                                                                | never fails the request                                                                       |
| 12  | Apply the answer | Link `gateway_transaction_id`, then `SyncTransactionUseCase.apply`: verify reference, amount and currency; finalize if final, otherwise schedule the next check                            | never fails the request                                                                       |
| 13  | Remember         | Cache `{ hash, transactionId }` for 24 h; respond `201` with the transaction (`Idempotent-Replayed: true` for replays)                                                                     |                                                                                               |

Any error in steps 2 to 10 deletes the in-memory claim, so the client can correct the request and retry with the same key. Nothing was charged at that point. Once step 10 commits, the request always answers `201` with the transaction (in whatever state the charge left it); gateway problems are resolved later by polls or the reconciler.

**Why charge outside the database transaction:** the gateway call can take up to 10 s. Holding a transaction (and a pooled connection, with the product row locked by the reservation update) for that long would serialize buyers of the same product and exhaust the 10-connection pool. And if the database commit failed after a successful charge, the money would be taken with no record of it. Committing first guarantees that every charge has a row the reconciler can find.

## Idempotency

Goal: whatever the client does (double click, retry after a timeout, refresh in the middle of the request, a second tab), one checkout attempt produces at most one transaction and at most one charge.

### Layers

| Layer               | Mechanism                                                                                                                   | Protects against                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Client              | UUID v4 key generated once per attempt and persisted before the POST                                                        | A refresh or retry creating a new key                               |
| In-memory claim     | `cache.set` before the first `await` (Node runs it atomically in one tick); in-flight TTL 60 s, result TTL 24 h             | Concurrent duplicates in the same process racing to a second charge |
| Database `UNIQUE`   | `transactions.idempotency_key`; a `P2002` on insert becomes `DuplicateIdempotencyKeyError`, recovered by re-reading the row | Restarts (the cache is lost) and any race the cache misses          |
| Request hash        | `request_hash CHAR(64)` stored with the transaction and in the cache record                                                 | The same key reused with a different payload                        |
| Gateway `reference` | `reference = transaction id`, unique at the gateway                                                                         | A second charge for the same transaction                            |

### Semantics

| Situation                                                      | Answer                                                                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| First request                                                  | `201` with the new transaction                                                                                                             |
| Same key and same body, first one finished                     | `201` with the same transaction and `Idempotent-Replayed: true`; no new charge, no stock change                                            |
| Same key and same body, first one still running (same process) | `409 REQUEST_IN_PROGRESS`                                                                                                                  |
| Same key, different body                                       | `422 IDEMPOTENCY_KEY_REUSED`                                                                                                               |
| Same key after the first request failed validation             | processed as new (the claim was released and no row exists)                                                                                |
| Same key after a restart                                       | the database lookup (step 4) replays the stored transaction                                                                                |
| Two requests that both miss the cache and race to insert       | the loser gets the unique violation and answers with the winner's transaction (without the replay header), or 409 if it cannot read it yet |

The key is validated as a UUID v4 (400 otherwise) and lowercased. It travels only in a header, never in a URL. The body hash covers the card token and the consent tokens too, so a retry with a re-tokenized card counts as a different request.

### Client side

The SPA (see [frontend.md](frontend.md)) generates the key with `crypto.randomUUID()` in the pay thunk, stores it in the checkout state (saved to `localStorage`, shared by tabs) before dispatching the POST, and reuses it for every retry of that attempt. On `409 REQUEST_IN_PROGRESS`, or after a refresh in the middle of the payment, it calls `GET /api/v1/transactions` with the same `Idempotency-Key`: a `200` continues with that transaction; a `404` means the payment never reached the API, so retrying with the same key is safe. The key is discarded (a new attempt gets a new one) after `QUOTE_CHANGED`, `OUT_OF_STOCK`, `IDEMPOTENCY_KEY_REUSED` or `PRODUCT_NOT_FOUND`. The status page polls every 1.5 s for the first 6 s, every 3 s until 20 s, then every 5 s.

## Stock reservation and exactly-once finalization

Both live in [`prisma-transaction.repository.ts`](../backend/src/contexts/transactions/infrastructure/prisma-transaction.repository.ts).

### Reservation (inside the creation transaction)

```sql
UPDATE "products"
SET "reserved" = "reserved" + ${quantity}, "updated_at" = now()
WHERE "id" = ${productId}::uuid AND "stock" - "reserved" >= ${quantity}
```

The condition and the increment run in one statement, under the row lock PostgreSQL takes for the update, so two buyers can never take the same last unit: the second update sees the first one's committed `reserved` and matches zero rows. Zero rows makes the repository throw inside the transaction (rolling it back) and return `OUT_OF_STOCK` with the units still available. The `CHECK (reserved <= stock)` constraint backs it up. No `SELECT ... FOR UPDATE` and no application lock are needed.

### Finalization

```sql
-- 1. guarded transition: only a PENDING row changes
UPDATE "transactions" SET status = $final, status_reason = $reason, finalized_at = $at
WHERE id = $id AND status = 'PENDING';            -- Prisma updateMany, returns count

-- 2. only if count = 1, in the same database transaction:
-- APPROVED
UPDATE "products" SET "stock" = "stock" - $qty, "reserved" = "reserved" - $qty WHERE "id" = $productId;
-- any other final status
UPDATE "products" SET "reserved" = "reserved" - $qty WHERE "id" = $productId;
-- delivery ASSIGNED (approved) or CANCELLED, and the audit row PENDING -> final
```

The poll, the reconciler and the charge answer can all try to finalize the same transaction at the same time. Only the one whose guarded update matches (`count = 1`) applies the side effects; the others see `count = 0` and simply return the current row. That makes stock movement, delivery assignment and the audit entry exactly-once, whoever wins. `scheduleNextSync` is guarded the same way (`WHERE status = 'PENDING'`), so a late reschedule never touches a final transaction. The database `CHECK` `(status = 'PENDING') = (finalized_at IS NULL)` keeps the two fields consistent.

## Integrity signature

[`integrity-signature.ts`](../backend/src/contexts/transactions/infrastructure/integrity-signature.ts): the gateway requires every charge to carry

```text
signature = hex(SHA-256(reference + amountInCents + currency + integritySecret))
```

concatenated without separators. It binds the amount and currency to the reference, so a tampered amount is rejected by the gateway. It is computed only on the backend from the snapshot amounts of the stored transaction; the integrity secret and the private key never reach the browser (the browser only uses the public key, for tokenization).

## The charge: a single attempt

[`http-payment-gateway.adapter.ts`](../backend/src/contexts/transactions/infrastructure/http-payment-gateway.adapter.ts), `charge()`:

- `POST <gateway>/transactions` with the private key (`Authorization: Bearer`), body: `amount_in_cents`, `currency`, `reference`, `signature`, `customer_email`, `acceptance_token`, `accept_personal_auth`, `payment_method { type: CARD, token, installments }`, `customer_data { full_name, phone_number, legal_id, legal_id_type }` and `shipping_address { address_line_1, country: CO, region, city, name, phone_number, postal_code? }`.
- `CHARGE_SEND_OPTIONS = { retry: false, timeoutMs: 10_000 }`: exactly one HTTP attempt, with a longer timeout than reads (the sandbox sometimes takes more than 4 s to charge). It still goes through the circuit breaker.

### Why no retry

The first version retried the POST on timeouts and 5xx, on the assumption that a duplicate `reference` would make a retry harmless. Live QA against the sandbox showed otherwise: when the first attempt had in fact been processed, the retry was rejected because the **acceptance token is single-use**, not as a duplicate reference. That rejection was classified as a refused charge, so the transaction ended as `ERROR` and its reservation was released while the gateway kept the charge. The fix (commit `fix(backend): charge the gateway in a single attempt`) sends the charge once; an ambiguous outcome leaves the transaction `PENDING` and the sync logic finds the charge by reference.

### How the outcome is classified

| Gateway outcome                          | Adapter result                   | Use case action ([`onChargeFailure`](../backend/src/contexts/transactions/application/create-transaction.use-case.ts)) | Transaction                                                |
| ---------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 2xx with a valid body                    | `GatewayTransaction`             | link gateway id, `apply` (mismatch check, then finalize or reschedule)                                                 | usually `PENDING`, or final if the gateway already decided |
| 2xx with an unparseable body             | `PaymentGatewayUnavailableError` | none                                                                                                                   | stays `PENDING`, no gateway id                             |
| Timeout, network error, 5xx, 408, 429    | `PaymentGatewayUnavailableError` | none                                                                                                                   | stays `PENDING`, no gateway id                             |
| Circuit open                             | `PaymentGatewayUnavailableError` | none (no request sent)                                                                                                 | stays `PENDING`, no gateway id                             |
| 422 with an error on `reference`         | `DuplicateReferenceError`        | `adoptByReference`: look the charge up by reference and link it                                                        | linked and applied, or rescheduled                         |
| Any other 4xx                            | `PaymentRejectedError(reason)`   | finalize `ERROR` with the reason                                                                                       | `ERROR`, reservation released                              |
| Database error while linking or applying | `UnexpectedError`                | none                                                                                                                   | stays `PENDING`; the reconciler recovers it                |

A transaction left `PENDING` without a gateway id is recovered by the [sync logic](#sync-rules): after a 10 s grace period it is looked up by reference; if the charge exists it is linked and applied, and if nothing appears within 2 minutes it is finalized as `ERROR` (`GATEWAY_SUBMISSION_FAILED`). **The charge is never resubmitted**: the consent tokens are single-use and the card token is not stored, so the backend has nothing valid to resend; the customer starts a new attempt instead.

## Lazy sync on GET

[`GetTransactionUseCase`](../backend/src/contexts/transactions/application/get-transaction.use-case.ts) serves both `GET /transactions/:id` and `GET /transactions` (by `Idempotency-Key`). If the transaction is `PENDING` and `next_sync_at <= now`, it runs `SyncTransactionUseCase.execute(transaction, 'SYNC')` before answering; otherwise it returns the stored row. Polls therefore see the result as soon as the gateway has it, but the gateway is queried at most once per scheduled check, however often clients poll. A gateway failure during this sync never fails the GET: it reschedules and returns the transaction as it is.

### Sync rules

[`sync-transaction.use-case.ts`](../backend/src/contexts/transactions/application/sync-transaction.use-case.ts), `DEFAULT_SYNC_POLICY`:

| Parameter              | Value | Meaning                                                                     |
| ---------------------- | ----- | --------------------------------------------------------------------------- |
| `submissionGraceMs`    | 10 s  | A charge may still be in flight: do not look it up by reference before this |
| `submissionDeadlineMs` | 2 min | No charge found by reference after this: it never went through              |
| `expiryMs`             | 1 h   | Hard cap for a transaction to stay `PENDING`                                |
| `retryBaseMs`          | 2 s   | Backoff base                                                                |
| `retryMaxMs`           | 5 min | Backoff cap                                                                 |

```mermaid
flowchart TD
  start([sync transaction]) --> final{final status?}
  final -- yes --> ret([return as is])
  final -- no --> age{age >= 1 h?}
  age -- yes --> expired[finalize ERROR EXPIRED]
  age -- no --> gid{gateway id linked?}
  gid -- yes --> status[GET gateway transaction]
  status -- ok --> apply
  status -- failure --> resched[reschedule]
  gid -- no --> grace{age < 10 s?}
  grace -- yes --> resched
  grace -- no --> lookup[search by reference]
  lookup -- found --> link[link gateway id] --> apply
  lookup -- not found, age >= 2 min --> failed[finalize ERROR GATEWAY_SUBMISSION_FAILED]
  lookup -- not found, age < 2 min --> resched
  lookup -- failure --> resched
  apply{reference, amount and currency match?} -- no --> mismatch[finalize ERROR GATEWAY_MISMATCH]
  apply -- yes --> remote{gateway status final?}
  remote -- yes --> fin[finalize with gateway status]
  remote -- no --> resched
```

**Reschedule** sets `next_sync_at = now + delay` and increments `sync_attempts`, with exponential backoff and equal jitter: `ceiling = min(5 min, 2 s * 2^sync_attempts)`, `delay = ceiling / 2 + random * ceiling / 2`. The delay is never zero and never synchronized across transactions: 1 to 2 s after the first check, then 2 to 4 s, 4 to 8 s, and so on up to 150 to 300 s once the cap is reached.

## The reconciler

[`ReconcileTransactionsJob`](../backend/src/entry-points/jobs/reconcile-transactions.job.ts) and [`ReconcilePendingTransactionsUseCase`](../backend/src/contexts/transactions/application/reconcile-pending-transactions.use-case.ts) finish payments nobody is polling (tab closed, process crash between the charge and the response, gateway outage), so reservations never leak.

| Aspect        | Behavior                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schedule      | `setInterval` registered in `SchedulerRegistry` on application bootstrap, every `RECONCILER_INTERVAL_MS` (default 15,000 ms, minimum 1,000). Enabled by default except when `NODE_ENV=test` |
| Overlap       | A `running` flag skips a tick while the previous round is still running                                                                                                                     |
| Selection     | `status = 'PENDING' AND next_sync_at <= now`, ordered by `next_sync_at`, limit 20 (batch size), served by the `(status, next_sync_at)` index                                                |
| Locking       | None (no `FOR UPDATE SKIP LOCKED`): one instance runs the job, and the guarded finalization keeps concurrent syncs (job and polls) safe                                                     |
| Processing    | The 20 transactions are synced concurrently with the same `SyncTransactionUseCase` as polls (source `RECONCILER`); a failing one is counted and never blocks the rest                       |
| Backoff       | Per transaction, through `next_sync_at` (rules above)                                                                                                                                       |
| Lost charges  | Looked up by reference after 10 s, `ERROR` `GATEWAY_SUBMISSION_FAILED` after 2 min if not found; never resubmitted                                                                          |
| Expiry        | `ERROR` `EXPIRED` once a transaction is 1 h old, without a final gateway lookup; the reservation is released                                                                                |
| Observability | Logs `{ checked, finalized, failed }` when a round checked at least one transaction; logs the cause when the batch query fails                                                              |

## Resilient HTTP client and circuit breaker

Every gateway call goes through [`ResilientHttpClient`](../backend/src/shared/infrastructure/http/resilient-http-client.ts) wrapped in one shared [`CircuitBreaker`](../backend/src/shared/infrastructure/resilience/circuit-breaker.ts), both configured in [`transactions.module.ts`](../backend/src/contexts/transactions/transactions.module.ts).

### Retry policy (reads)

| Parameter                    | Value                                                       |
| ---------------------------- | ----------------------------------------------------------- |
| `maxAttempts`                | 3                                                           |
| `timeoutMs`                  | 4,000 per attempt (`AbortSignal.timeout`)                   |
| `budgetMs`                   | 9,000 for the whole call, including waits                   |
| `baseDelayMs` / `maxDelayMs` | 250 / 2,000                                                 |
| Backoff                      | full jitter: `random(0, min(2000, 250 * 2^retry))`          |
| Retryable                    | network errors, timeouts, HTTP 408, 429, 500, 502, 503, 504 |

A retry happens only if attempts remain and `now + delay + timeout` still fits in the budget, so a read never outlives CloudFront's 30 s origin timeout. Reads (`merchants/info` for consent tokens, tokenization key, transaction by id, search by reference) use this policy. The charge uses `retry: false` and a 10 s timeout.

### Circuit breaker

| Parameter          | Value                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------- |
| `failureThreshold` | 5 consecutive failures open the circuit                                                      |
| `openMs`           | 30,000: calls fail fast (`PAYMENT_GATEWAY_UNAVAILABLE`, "circuit open") without a request    |
| Half-open          | after 30 s, exactly one trial call; others still fail fast. Success closes, failure re-opens |
| Counts as failure  | network errors, timeouts, 5xx, 408, 429 (after the client's own retries)                     |
| Counts as success  | any 2xx and any other 4xx (a business rejection proves the gateway is up)                    |

While the circuit is open: the consent and tokenization-key endpoints answer 503, a payment is still created `PENDING` without sending the charge, and syncs (including the lookup by reference) fail fast and reschedule. Once the gateway answers again, the lookup finds no charge and the transaction is finalized as `GATEWAY_SUBMISSION_FAILED`; if the gateway stays unreachable, it ends as `EXPIRED` after 1 h.

## Card-testing guards

A stolen-card tester would try many cards quickly. Limits, all in memory (details in [backend.md](backend.md#rate-limiting)):

| Guard                        | Key                        | Default          | Deployed      | Counted when                                                                           |
| ---------------------------- | -------------------------- | ---------------- | ------------- | -------------------------------------------------------------------------------------- |
| `payment` throttler          | session (IP without one)   | 5 per 10 min     | 20 per 10 min | every `POST /transactions`, replays included, before any validation                    |
| Per-email limiter (use case) | HMAC of the customer email | 5 per 15 min     | 20 per 15 min | after the customer is loaded, before the quote and the charge; replays are not counted |
| `session-issue` throttler    | IP                         | 10 per 10 min    | 10 per 10 min | every `POST /sessions`, so rotating sessions does not reset the payment limit          |
| `ip` / `session` throttlers  | IP / session               | 300 / 60 per min | same          | every request                                                                          |

The email limit covers attempts spread across sessions and IPs. Both return 429 with `Retry-After` and `retryAfterSeconds`, and the UI tells the customer how long to wait. The deployed values are raised in [`deploy.sh.tftpl`](../infra/modules/compute/deploy.sh.tftpl) so evaluators can repeat the flow.

## Failure modes

| What fails                                           | When                                      | Outcome                                                                                                                                                                           |
| ---------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Double click / duplicate POST                        | while the first is running                | 409 `REQUEST_IN_PROGRESS`; the SPA recovers with `GET /transactions` by key                                                                                                       |
| Client retries after a lost response                 | after the first finished                  | 201 replay with `Idempotent-Replayed: true`; no new charge                                                                                                                        |
| Browser refresh                                      | before the POST reached the API           | recovery GET answers 404; the SPA retries with the same key                                                                                                                       |
| Browser refresh                                      | after the POST was registered             | recovery GET returns the transaction; polling resumes                                                                                                                             |
| Price or fee changed                                 | between summary and payment               | 409 `QUOTE_CHANGED` with both totals; nothing reserved or charged                                                                                                                 |
| Last unit taken by someone else                      | at quote or at reservation                | 409 `OUT_OF_STOCK` with `available`; the database transaction rolled back                                                                                                         |
| Database down                                        | before or during creation                 | 500 `UNEXPECTED_ERROR`; the claim is released; nothing charged                                                                                                                    |
| API process crashes                                  | after commit, before or during the charge | transaction `PENDING` without gateway id; the reconciler looks it up by reference after 10 s: linked if the charge exists, `ERROR` `GATEWAY_SUBMISSION_FAILED` after 2 min if not |
| Charge times out (10 s) or 5xx                       | charge                                    | 201 `PENDING`; same recovery by reference                                                                                                                                         |
| Gateway down (circuit open)                          | charge                                    | 201 `PENDING`, no request sent; lookups reschedule while the gateway is down, then `ERROR` `GATEWAY_SUBMISSION_FAILED` (or `EXPIRED` after 1 h); reservation released             |
| Gateway refuses the charge (4xx, e.g. expired token) | charge                                    | 201 with `ERROR` and the gateway's reason; reservation released, delivery `CANCELLED`                                                                                             |
| Gateway reports a duplicate reference                | charge                                    | adopt the existing charge by reference                                                                                                                                            |
| Gateway answer has another amount or reference       | any sync                                  | `ERROR` `GATEWAY_MISMATCH`                                                                                                                                                        |
| Database fails while linking the gateway id          | after the charge                          | 201 `PENDING`; the reconciler finds the charge by reference and links it                                                                                                          |
| Gateway status lookup fails                          | poll or reconciler                        | rescheduled with backoff; the poll still answers with the stored status                                                                                                           |
| Poll and reconciler finalize together                | finalization                              | the guarded update lets one apply stock, delivery and audit; the other returns the current row                                                                                    |
| Nobody polls (tab closed)                            | any time                                  | the reconciler finishes it within its schedule                                                                                                                                    |
| Gateway never resolves the payment                   | 1 h after creation                        | `ERROR` `EXPIRED`, reservation released                                                                                                                                           |
| Process restarts                                     | any time                                  | in-memory claims, caches and counters are lost; the database `UNIQUE` key keeps idempotency, and `next_sync_at` lets the reconciler resume                                        |
