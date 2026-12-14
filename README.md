# kiosko-checkout

[![CI](https://github.com/Saisho137/kiosko-checkout/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Saisho137/kiosko-checkout/actions/workflows/ci.yml)

Mobile-first checkout demo, **Kiosko**: a product catalog where customers pay with a credit card through a third-party payment gateway sandbox. A NestJS API handles stock, customers, transactions and deliveries.

- **Live demo:** <https://dwpvbhw71dsiy.cloudfront.net>. The servers are switched on for each review; while they are off the page loads and says so ([power switch](#power-switch)).
- **API docs (Swagger):** <https://dwpvbhw71dsiy.cloudfront.net/api/docs> (locally: <http://localhost:3000/api/docs>)
- **Test cards (sandbox):** `4242 4242 4242 4242` is approved and `4111 1111 1111 1111` is declined. Use any future expiry date and any 3-digit CVC; the sandbox refuses to tokenize any other number.

## Contents

- [Getting started](#getting-started)
- [Architecture](#architecture)
- [Payment flow](#payment-flow)
- [Backend](#backend)
- [Data model](#data-model)
- [Frontend](#frontend)
- [Security](#security)
- [Testing and coverage](#testing-and-coverage)
- [CI/CD and conventions](#cicd-and-conventions)
- [Deployment](#deployment)
- [Trade-offs and known limitations](#trade-offs-and-known-limitations)
- [AI usage](#ai-usage)
- [License](#license)

## Getting started

Requirements: Node 24 and npm 11 (pinned with `devEngines` and Volta) and Docker.

```bash
npm install                      # root tooling: Prettier, commitlint, husky hooks
docker compose up -d             # PostgreSQL 18 on localhost:5433

cd backend
cp .env.example .env             # fill in the sandbox keys from the brief
npm install
npm run db:migrate               # apply migrations
npm run build && npm run db:seed
npm run start:dev                # http://localhost:3000/api/v1/products · Swagger at /api/docs

cd ../frontend
cp .env.example .env.local       # sandbox gateway URL and public key
npm install
npm run dev                      # http://localhost:5173 (proxies /api to :3000)
```

Useful scripts (in each app): `npm run test:cov`, `npm run lint`, `npm run typecheck`, `npm run build`. The frontend also has `npm run test:e2e` (`npx playwright install` the first time). To run the production images locally (migrator, then the API on port 3001): `docker compose --profile app up --build`.

## Architecture

One NestJS monolith and one React SPA behind a single CloudFront distribution: same origin, no CORS, HTTPS everywhere the browser sees. There are no microservices and no message brokers. Asynchronous payment results are handled by polling plus an in-process reconciler.

```mermaid
flowchart LR
  browser["Browser (React SPA)"]
  subgraph aws["AWS (us-east-1)"]
    cf["CloudFront<br/>security headers, SPA rewrite"]
    s3[("S3 (private, OAC)<br/>static bundle")]
    ec2["EC2 t3.micro<br/>Docker: NestJS API"]
    rds[("RDS PostgreSQL<br/>private subnet")]
  end
  gw["Payment gateway (sandbox)"]

  browser -- HTTPS --> cf
  cf -- "default behavior" --> s3
  cf -- "/api/* + X-Origin-Verify" --> ec2
  ec2 --> rds
  ec2 -- "HTTPS: charges, status (private key)" --> gw
  browser -- "HTTPS: card tokenization (public key, JWE)" --> gw
```

| Layer          | Choice                                                                             | Why                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| SPA            | React 19, Vite, TypeScript, Redux Toolkit + RTK Query, React Router 7, CSS Modules | Flux store required. RTK Query keeps server state in the same store, so one snapshot restores the checkout after a refresh |
| API            | NestJS 11, hexagonal architecture, railway-oriented programming (`neverthrow`)     | Framework-free domain and use cases; Nest is only the delivery mechanism and the DI container                              |
| Database       | PostgreSQL 18 via Prisma 7 (driver adapter `pg`)                                   | Typed queries, migrations with raw SQL `CHECK` constraints, idempotent seed                                                |
| Infrastructure | CloudFront, S3, EC2, RDS, SSM Parameter Store, Terraform                           | Smallest setup that stays in the free credits: no NAT gateway, load balancer or Redis                                      |
| CI/CD          | GitHub Actions, Dependabot                                                         | CI on every PR, deploy on `main` with OIDC (no long-lived AWS keys)                                                        |

## Payment flow

The gateway confirms payments asynchronously and the sandbox cannot call a webhook. So the API creates the transaction as `PENDING` and charges the card outside the database transaction. Clients poll `GET /transactions/:id`, and a reconciler finishes any payment nobody polls.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as NestJS API
  participant DB as PostgreSQL
  participant GW as Payment gateway

  B->>API: POST /customers
  B->>API: GET /payment-gateway/tokenization-key
  B->>GW: POST /tokens/cards (JWE-encrypted card)
  GW-->>B: card token
  B->>API: GET /checkout/quote, GET /payment-gateway/acceptance-tokens
  B->>API: POST /transactions + Idempotency-Key
  API->>API: claim key (in-memory), validate, rate limit
  API->>DB: one DB transaction: reserve stock, transaction PENDING, delivery PENDING
  API->>GW: charge (reference + integrity signature)
  API-->>B: 201 PENDING
  loop until final (backoff)
    B->>API: GET /transactions/:id
    API->>GW: status (only when due)
    API->>DB: finalize: stock or release, delivery ASSIGNED or CANCELLED
    API-->>B: status
  end
  Note over API,GW: Reconciler every 15 s: polls due PENDING payments, finds lost charges by reference, expires after 1 h
```

```mermaid
stateDiagram-v2
  [*] --> PENDING: stock reserved
  PENDING --> APPROVED: stock moved, delivery ASSIGNED
  PENDING --> DECLINED: reservation released, delivery CANCELLED
  PENDING --> VOIDED
  PENDING --> ERROR: gateway rejection or 1 h without an answer
  APPROVED --> [*]
  DECLINED --> [*]
  VOIDED --> [*]
  ERROR --> [*]
```

Resilience patterns:

- **Idempotency key** (`Idempotency-Key`, a UUID v4 per checkout attempt, persisted by the browser before sending):
  - The key is claimed synchronously in an in-memory cache, so a concurrent duplicate gets 409.
  - A replay returns the same transaction without charging again (`Idempotent-Replayed: true`).
  - The same key with a different payload gets 422.
  - A `UNIQUE` column in PostgreSQL keeps the guarantee across restarts.
- **Stock reservation:** a conditional `UPDATE … WHERE stock - reserved >= quantity`, so two buyers can never take the last unit. Finalization is a guarded `UPDATE … WHERE status = 'PENDING'`, so each payment is applied exactly once whoever finalizes it (poll, reconciler or retry).
- **No double charges at the gateway:** our transaction id is the gateway reference, and the gateway refuses duplicates. The charge itself is sent **once** (10 s timeout): its consent token is single-use, so a retry of a request the gateway already processed would be rejected for the token and hide a real charge (found in the live smoke test). A timeout or 5xx leaves the transaction `PENDING`, and the reconciler finds the charge by reference or resubmits it.
- **Outbound calls:** per-attempt timeout; reads retry on network errors, timeouts and 5xx with exponential backoff and full jitter inside a time budget that stays below CloudFront's origin timeout. A circuit breaker fails fast while the gateway is down.
- **Reconciler:** runs every 15 s with per-transaction backoff and jitter. It recovers charges whose response was lost (lookup by reference) and expires payments after 1 h.
- **Card-testing guard:** default limits are 5 payment attempts per session every 10 minutes and 5 per customer email every 15 minutes (keyed by an HMAC of the email). A 429 carries `Retry-After` and `retryAfterSeconds`, and the UI says how long to wait. The demo deployment raises these limits so evaluators can repeat the flow.

## Backend

```text
backend/src
├── contexts/<context>/          products · customers · deliveries · transactions
│   ├── domain/                  entities, value objects, errors, ports (pure TypeScript)
│   ├── application/             use cases returning ResultAsync<T, DomainError>
│   └── infrastructure/          Prisma repositories, HTTP gateway adapter, mappers
├── entry-points/
│   ├── api/                     controllers, DTOs, RFC 9457 problem+json, rate limiting, Swagger
│   └── jobs/                    reconciler (@nestjs/schedule)
└── shared/                      Result helpers, ports (clock, cache, ids…), resilience, security, logger
```

- **Hexagonal:** the domain and the use cases import neither Nest nor Prisma. Ports are interfaces bound to adapters with `Symbol` tokens and factories in each context module. `eslint-plugin-import-x` (`no-restricted-paths`) fails the build if a dependency points outwards.
- **Railway-oriented programming:** every use case is one `ResultAsync` pipeline: success flows through `andThen`/`map`, and the first failure short-circuits. Domain errors carry a kind (`VALIDATION`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `UNAVAILABLE`, `UNEXPECTED`) and a stable `code`. Only the entry point translates them to HTTP (problem+json). Exceptions are reserved for bugs.

```ts
// CreateTransactionUseCase (simplified): the happy path reads top to bottom, failures skip ahead
return this.validate(input) // stock, quote, customer, card, consent
  .andThen((validated) => this.createPending(input, hash, validated)) // one DB transaction
  .andThen((transaction) => this.submit(transaction, input)) // charge, outside the DB transaction
  .orElse((error) =>
    error instanceof DuplicateIdempotencyKeyError // another request stored the key first
      ? this.replayFromDatabase(input.idempotencyKey, hash)
      : errAsync(error)
  );
```

API (`/api/v1`; the full contract with examples is in Swagger):

| Method | Path                                                | Purpose                                                       |
| ------ | --------------------------------------------------- | ------------------------------------------------------------- |
| GET    | `/products`, `/products/:id`, `/products/:id/stock` | Catalog and units available (`stock - reserved`)              |
| POST   | `/sessions`                                         | Anonymous signed session cookie (rate limiting)               |
| GET    | `/checkout/quote?productId&quantity`                | Server-side amounts: product + base fee + delivery fee        |
| GET    | `/payment-gateway/acceptance-tokens`                | Consent documents (single-use tokens)                         |
| GET    | `/payment-gateway/tokenization-key`                 | Gateway RSA key relayed for browser-side JWE (cached 1 h)     |
| POST   | `/customers`                                        | Find-or-create by email; always `201 { id }` (no enumeration) |
| POST   | `/transactions` + `Idempotency-Key`                 | Pay: PENDING transaction, stock reserved, card token charged  |
| GET    | `/transactions/:id`                                 | Status, refreshed from the gateway while PENDING              |
| GET    | `/transactions` + `Idempotency-Key`                 | Recovery after a refresh in the middle of the payment         |
| GET    | `/deliveries/:id`                                   | Delivery status: PENDING → ASSIGNED or CANCELLED              |
| GET    | `/health`, `/health/ready`                          | Liveness, and readiness (database)                            |

Docker: one multi-stage `Dockerfile` builds two images:

- **`api` (default target):** production dependencies only. The Prisma CLI, TypeScript, npm/yarn/corepack and the other databases' query compilers are dropped: 378 MB on disk and 83 MB compressed, down from 807 MB and 173 MB.
- **`migrator`:** a one-shot job that applies migrations and the idempotent seed before the new API starts. It is the `api` image plus a single layer with the Prisma CLI (284 MB, about 70 MB compressed). A host that pulls both stores the shared layers once: about 660 MB in total instead of 1.2 GB with two independent images.

The images stay on Alpine rather than distroless. A distroless Node image is about the same size, has no shell for the health check or for debugging over SSM, and only tracks Node majors, not the exact version pinned here. Removing the package managers from the API image already covers most of the attack-surface benefit.

Both images run as a non-root user. The base image is pinned by digest. `docker compose --profile app up --build` runs both locally, with a read-only root filesystem, no Linux capabilities and `no-new-privileges`.

## Data model

Money is stored in integer cents. Amounts on a transaction are a snapshot taken when it was created. `CHECK` constraints (`stock >= 0`, `0 <= reserved <= stock`, positive amounts) live in the migration SQL.

```mermaid
erDiagram
  PRODUCT ||--o{ TRANSACTION : "sold in"
  CUSTOMER ||--o{ TRANSACTION : pays
  CUSTOMER ||--o{ DELIVERY : receives
  TRANSACTION ||--|| DELIVERY : ships
  TRANSACTION ||--o{ TRANSACTION_STATUS_CHANGE : "audited by"

  PRODUCT {
    uuid id PK
    string sku UK
    string name
    int price_in_cents
    char currency
    int stock
    int reserved
  }
  CUSTOMER {
    uuid id PK
    string email UK "normalized"
    string full_name
    string phone
    enum legal_id_type "CC CE NIT PP TI"
    string legal_id
  }
  TRANSACTION {
    uuid id PK
    int number UK "shown to the customer"
    string reference UK "sent to the gateway"
    uuid idempotency_key UK
    char request_hash "SHA-256 of the payload"
    uuid customer_id FK
    uuid product_id FK
    int quantity
    int total_in_cents "plus unit, product, base and delivery amounts"
    enum status "PENDING APPROVED DECLINED VOIDED ERROR"
    string gateway_transaction_id UK
    enum card_brand
    char card_last_four
    int installments
    timestamptz next_sync_at "reconciler schedule"
  }
  DELIVERY {
    uuid id PK
    uuid transaction_id FK, UK
    uuid customer_id FK
    string address_line
    string city
    string region
    enum status "PENDING ASSIGNED CANCELLED"
  }
  TRANSACTION_STATUS_CHANGE {
    uuid id PK
    uuid transaction_id FK
    enum from_status
    enum to_status
    enum source "API SYNC RECONCILER"
  }
```

The seed has six products, including one sold out and one with a single unit, so the stock rules show up in the UI. It is idempotent (upsert by SKU) and never resets stock on redeploys.

## Frontend

```text
frontend/src
├── domain/          pure rules: money, card (Luhn, brand, expiry), checkout validation, Colombian data
├── application/     Redux slices, thunks, persistence listener, hooks
├── infrastructure/  RTK Query API, gateway card tokenizer (JWE), safe storage, env
├── presentation/    pages and business components (molecules, organisms, templates)
├── shared/ui/       generic design system (Atomic Design: atoms, molecules, organisms)
└── styles/          tokens (palette → semantic light/dark), reset, globals
```

Checkout flow:

1. **Product page** (`/`): price, units available and quantity (1 to min(stock, 5)).
2. **Card and delivery** (`/checkout/:productId/details`, a native `<dialog>` over the catalog):
   - Fields are validated in the browser: Luhn, Visa/Mastercard detection with logos, expiry, Colombian phone and ID documents.
   - The customer is registered and the card is tokenized **directly with the gateway**, encrypted with the gateway's RSA key (JWE, `RSA-OAEP-256` + `A256GCM`).
   - The card number and CVC never reach our API and are never stored.
3. **Summary** (`/checkout/:productId/summary`, a bottom-sheet backdrop): server-side quote, delivery and card recap, and the two mandatory consents.
4. **Status** (`/checkout/status/:id`): polling with backoff until the payment is final.
5. **Back to the product page**: automatic after an approval (with a "stay here" option). The catalog is refetched, so the new stock shows.

Refresh resilience:

- The checkout lives in Redux and is saved after every action.
- Progress and the idempotency key go to `localStorage`, which tabs share, so a second tab cannot pay twice.
- Personal data and the card token go to `sessionStorage` with a 15-minute expiry.
- A refresh restores any step. A refresh in the middle of the payment asks the API for the transaction registered under the idempotency key, and retries safely if it never arrived.

UI:

- **Mobile first:** the reference is the iPhone SE (375×667 CSS px), with breakpoints at 600 and 960 px. Layout uses `dvh` units and safe-area insets and honors `prefers-reduced-motion`. Focus is shown with `:focus-visible`.
- **Light and dark themes** come from the same semantic tokens with `light-dark()`. `color-scheme` follows the system, and a header toggle can pin a theme with no flash on load and no inline script.
- **Product cards** align their regions across a row with CSS subgrid.
- **Images:** SVG illustrations of about 1 KB each with explicit dimensions, `fetchpriority="high"` on the first and lazy loading for the rest.
- **Accessibility:** native controls, labelled fields with `aria-invalid`/`aria-describedby` errors, `autocomplete` tokens and the matching `inputmode`.

## Security

How the OWASP Top 10 and common web-security findings are addressed:

| Area                    | Controls                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Card data (PCI scope)   | Browser-side tokenization (JWE). The API only sees the gateway token, brand and last four. The integrity signature and the private key exist only in the backend. The E2E suite asserts that no request to our API contains the card number.                                                                                                                                                                                         |
| Broken access control   | No user accounts by design. Transactions and deliveries are reachable only through unguessable UUIDs. `POST /customers` answers the same way whether or not an email exists, and customers cannot be read by id.                                                                                                                                                                                                                     |
| Origin protection       | The first middleware requires the `X-Origin-Verify` secret that only CloudFront sends, compared in constant time. Docs, unknown routes and health checks are all behind it. The instance's security group only admits CloudFront's origin-facing ranges.                                                                                                                                                                             |
| Injection and input     | Prisma and tagged-template SQL only. DTO whitelist with `forbidNonWhitelisted` and maximum lengths. 10 kB body limit. UUID pipes. Express 5's simple query parser (no nested objects or prototype pollution). Gateway answers are parsed with zod, and consent links must be `https` URLs.                                                                                                                                           |
| Security headers (API)  | Helmet: CSP `default-src 'none'` (relaxed only for Swagger UI), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP/CORP, no `X-Powered-By`, and `Cache-Control: no-store` on every response.                                                                                                                                                                                                             |
| Security headers (SPA)  | One CSP (`frontend/security-headers.json`: `script-src 'self'`, no inline code, `connect-src` limited to the API and the gateway, `frame-ancestors 'none'`) plus `Permissions-Policy`. CloudFront serves it, and the E2E suite runs under it and fails on any violation.                                                                                                                                                             |
| Sessions and abuse      | An HMAC-signed anonymous session cookie (`__Host-` prefix, `HttpOnly`, `Secure`, `SameSite=Strict`). Layered in-memory rate limits per IP, per session, on session creation, on payments and per email, with bounded counter storage.                                                                                                                                                                                                |
| Denial of service       | Server timeouts (request 30 s, headers 15 s), a bounded database pool with statement timeouts, outbound time budgets and a circuit breaker.                                                                                                                                                                                                                                                                                          |
| Sensitive data exposure | One sanitizer for logs and error details redacts PII, secrets, card numbers and connection strings. RFC 9457 errors never include stack traces or internals. The idempotency key travels in a header, never in URLs.                                                                                                                                                                                                                 |
| Configuration           | Environment validated with zod at startup. Production requires both secrets and rejects CORS origins and non-https gateway URLs.                                                                                                                                                                                                                                                                                                     |
| Supply chain            | Exact versions, lockfiles with `npm ci`, `min-release-age=2` days, install scripts allow-listed (`strict-allow-scripts`), `npm audit --omit=dev` in CI. Actions and the Docker base image are pinned by SHA/digest. Dependabot runs with a cooldown, and secret scanning has push protection.                                                                                                                                        |
| Infrastructure          | Instance reachable only from CloudFront's origin-facing prefix list, egress limited to 443 and the database. No SSH (Session Manager), IMDSv2 with hop limit 1 (containers cannot reach the instance role). Encrypted EBS and RDS, RDS private with `rds.force_ssl` and certificate verification (`verify-full`). Private S3 bucket behind OAC with a TLS-only policy. GitHub Actions use OIDC roles scoped to one environment each. |
| Containers              | Non-root user, no package manager in the API image, read-only root filesystem, all capabilities dropped, `no-new-privileges`, and secrets from SSM Parameter Store at deploy time.                                                                                                                                                                                                                                                   |

## Testing and coverage

| Suite                         | Tool                      | Tests | Statements | Branches | Functions | Lines  |
| ----------------------------- | ------------------------- | ----- | ---------- | -------- | --------- | ------ |
| Backend (unit + HTTP e2e)     | Jest 30 + Supertest       | 328   | 96.14%     | 98.89%   | 95.33%    | 96.14% |
| Frontend (unit + integration) | Jest 30 + Testing Library | 185   | 99.86%     | 97.69%   | 98.02%    | 99.86% |

The coverage threshold is enforced at 85/85/85/80 in both apps. CI publishes the coverage summary of every run.

- **Backend:** use cases run against in-memory fakes of every port (repositories, gateway, clock). The HTTP e2e tests boot the real `AppModule` and pipeline (pipes, filters, guards, rate limits, headers) with the outbound ports replaced. Adapters are tested with gateway-shaped answers stubbed at `fetch`, modelled on the sandbox.
- **Frontend:** Testing Library drives the real store and router; the API and the gateway are mocked at `fetch`. The suite covers the five steps, refresh recovery at every step and error states.
- **E2E smoke** (Playwright):
  - Runs the production bundle under the production CSP in five projects: iPhone SE (WebKit), Pixel 7 (Chromium), and desktop Chrome, Firefox and Safari.
  - A stateful fake backend covers an approved purchase with the stock update, a declined payment after a reload, and a sold-out product.
  - Run it with `cd frontend && npm run test:e2e`.

## CI/CD and conventions

- **CI** (`.github/workflows/ci.yml`, on every PR and on `main`):
  - Conventional commit check and brand guard.
  - Per app: `npm audit`, lint, typecheck, tests with coverage and build.
  - Both Docker images are built.
  - The five-browser E2E smoke suite runs.
  - Terraform `fmt -check` and `validate`.
- **CD** (`.github/workflows/cd.yml`, on every push to `main`): builds both images and pushes them to GHCR, records their digests in SSM, runs the deploy on the instance through an SSM document and smoke-tests `/api/health/ready` through CloudFront, then uploads the SPA to S3 and invalidates CloudFront. See [Deployment](#deployment).
- **Branch protection on `main`:** pull requests only, required checks, linear history. Each feature or phase is one branch and one PR.
- **Hooks:** `pre-commit` runs only the brand guard, `commit-msg` runs commitlint, and `pre-push` runs `npm run prepush` (Prettier, brand guard, then per app lint with autofix, typecheck, tests with coverage and build). CI therefore does not re-check formatting.
- **Dependabot:** weekly updates with a 2-day cooldown, grouped per ecosystem. Majors younger than six months are adopted deliberately, not by the bot.

## Deployment

Terraform (`infra/`) describes two layers. The **fixed layer** costs nothing at rest and is never destroyed by the power switch: S3, CloudFront, the GitHub OIDC roles, SSM parameters and log groups. The **compute layer** (EC2, RDS and their security groups) is billed by the hour and exists only while `compute_enabled = true`.

```mermaid
flowchart LR
  subgraph fixed["Fixed layer (always on, ~USD 0)"]
    cf["CloudFront"]
    s3[("S3")]
    ssm["SSM Parameter Store<br/>secrets, image digests"]
    oidc["IAM OIDC roles"]
  end
  subgraph compute["Compute layer (compute_enabled)"]
    ec2["EC2 + Docker"]
    rds[("RDS PostgreSQL")]
  end
  cf -- "/api/* (on)" --> ec2
  cf -. "/api/* (off)" .-> fn["CloudFront Function<br/>503 DEMO_OFFLINE"]
  ec2 --> rds
  ec2 -- "reads at boot and deploy" --> ssm
```

### How a deploy works

1. The CD pushes `api` and `migrator` to GHCR and writes both references **by digest** to SSM.
2. It runs the `kiosko-checkout-deploy` SSM document, which only executes `/opt/kiosko/deploy.sh` on the instance. The CD role cannot run arbitrary commands.
3. `deploy.sh` reads the secrets from SSM on the host and writes env files to a private tmpfs that is deleted on exit. It runs the migrator (migrations and idempotent seed) to completion, then replaces the API container. If the new container fails `/api/health/ready`, it starts the previous image again. Both containers run read-only, without capabilities, with `no-new-privileges`, and with PID and memory limits. Logs go to CloudWatch (7 days).
4. The SPA is uploaded with immutable caching for hashed assets and `no-cache` for `index.html`.

On power-on, the instance's first boot runs the same script with the last recorded digests, so no CD run is needed.

### Power switch

The demo only costs money while the compute layer is on, about USD 0.9 per day of AWS credits (t3.micro, db.t4g.micro, public IPv4, storage). Data does not survive a power-off: there are no snapshots, and the seed restores the catalog on the next start.

- **GitHub button:** Actions → **Infra power** → _Run workflow_ → `on` or `off`. The `infra` environment requires the owner's approval, and the job uses its own OIDC role, limited to what the switch creates and destroys. Turning it on takes about 10–15 minutes (RDS creation, then the instance boots and deploys).
- **Locally:** `npm run infra:up`, `npm run infra:down` and `npm run infra:status`.

The CloudFront URL never changes. While the layer is off, a CloudFront Function answers `/api/*` with a `503` problem+json (`DEMO_OFFLINE`), and the catalog shows "La demo está apagada".

### From scratch

Requirements: Terraform ≥ 1.10, the AWS CLI with a profile (`kiosko-checkout` by default) and the GitHub CLI.

```bash
terraform -chdir=infra/bootstrap init && terraform -chdir=infra/bootstrap apply   # state bucket (local state)
cp infra/backend.hcl.example infra/backend.hcl             # bucket name from the bootstrap output
cp infra/terraform.tfvars.example infra/terraform.tfvars   # gateway origin for the CSP
npm run infra:secrets        # gateway keys from backend/.env -> SSM (never in the Terraform state)
npm run infra:init
npm run infra:down           # fixed layer only (or infra:up for everything)
sh scripts/infra/github-environments.sh   # GitHub environments, variables and secrets
```

Then push to `main` (or run the CD workflow) to publish the images and the SPA. The GHCR packages must be public so the instance can pull them without credentials.

## Trade-offs and known limitations

Deliberate choices to keep the demo small and inside the AWS free credits:

- **No TLS between CloudFront and the API instance.** Browsers use HTTPS to CloudFront, but CloudFront reaches EC2 over plain HTTP. TLS on that leg needs a certificate for a domain we own (none can be issued for the instance's `amazonaws.com` hostname), plus a load balancer or a certificate on the instance. Mitigations: card numbers never reach the backend, the instance only accepts CloudFront's origin-facing ranges, and every request must carry the `X-Origin-Verify` secret. A real deployment would add a custom domain with an ACM certificate.
- **In-memory state instead of Redis.** The idempotency cache, the cached gateway key and the rate-limit counters live in the API process. With a single instance the behaviour is consistent, and the database's unique key keeps idempotency safe across restarts. Scaling out would only swap the cache and rate-limit adapters for Redis/ElastiCache, which would exceed the budget here.
- **Default CloudFront certificate.** Without a custom domain, the `*.cloudfront.net` certificate's security policy allows TLS 1.0 as a minimum (modern browsers negotiate TLS 1.3). HSTS is sent without `preload`, since the domain is not ours to submit. A custom domain with an ACM certificate would allow `TLSv1.2_2021`.
- **Single instance, single AZ, no backups.** One EC2 instance and one RDS instance in the same AZ, with no automated backups, keep the cost down and the power switch fast. A deploy has a few seconds of downtime while the API container is replaced.
- **No WAF.** Rate limiting is done in the application. A WAF rate-based rule at the edge would survive deploys and scale-out, at extra cost.
- **Card token in `sessionStorage`.** It keeps a refresh on the summary step from asking for the card again. The token is single-use, expires in 15 minutes and is cleared when the checkout ends. Keeping it only in memory would force re-entering the card after every reload.
- **Browser autofill stays on** for personal and card fields (`autocomplete` tokens). Disabling it hurts accessibility and conversion, and browsers ignore `autocomplete="off"` on card fields anyway.
- **No webhook.** The sandbox account is shared and cannot register a callback URL, so payments are confirmed by polling plus the reconciler. A payment the gateway never resolves expires as `ERROR` after one hour and its reservation is released.

## AI usage

This project was built with [Claude Code](https://claude.com/claude-code) running Claude Opus 5.5 at high reasoning effort, as a pair programmer.

- **Planning:** the brief, the brand manuals and the gateway documentation were turned into a phased plan ([`.claude/plans/implementation-plan.md`](.claude/plans/implementation-plan.md)), with decisions and their reasons. Every phase is one branch and one reviewed pull request.
- **Implementation:** code, tests, infrastructure and documentation were written in the session and checked against the real gateway sandbox, real browsers (screenshots at iPhone SE size) and a local PostgreSQL before each pull request.
- **Human in the loop:** the author set the requirements and constraints (dependency age policy, rate-limit design, security rules, infrastructure budget), reviewed and merged each pull request, and corrected the course where needed. Deviations from the plan are recorded in its "Ajustes durante la implementación" section.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): anyone may use, study, modify and share this code for noncommercial purposes (personal study, research, education, hobby projects, nonprofit and public organizations). Commercial use requires the author's written permission. An additional permission lets the organization that requested this technical test clone, run, deploy and review it, solely to evaluate the author's application.

Third-party files keep their own license: the AWS agent skills in `.claude/skills/` come from [AWS Agent Toolkit](https://github.com/aws/agent-toolkit-for-aws) under Apache-2.0 (see `.claude/skills/LICENSE` and `NOTICE`).
