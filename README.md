# kiosko-checkout

[![CI](https://github.com/Saisho137/kiosko-checkout/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Saisho137/kiosko-checkout/actions/workflows/ci.yml)

Mobile-first checkout demo, **Kiosko**: a product catalog where customers pay with a credit card through a third-party payment gateway sandbox. A NestJS API handles stock, customers, transactions and deliveries.

- **Live demo:** <https://dwpvbhw71dsiy.cloudfront.net>. The servers are switched on for each review; while they are off the page loads and says so ([power switch](#deployment)).
- **API docs (Swagger):** <https://dwpvbhw71dsiy.cloudfront.net/api/docs> (locally: <http://localhost:3000/api/docs>)
- **Test cards (sandbox):** `4242 4242 4242 4242` is approved and `4111 1111 1111 1111` is declined. Use any future expiry date and any 3-digit CVC; the sandbox refuses to tokenize any other number.
- **Deep documentation:** [`docs/`](docs/README.md) explains every part and decision; this README is the summary. Live QA with screenshots: [docs/qa-evidence.md](docs/qa-evidence.md).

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

One NestJS monolith and one React SPA behind a single CloudFront distribution: same origin, no CORS, HTTPS everywhere the browser sees. Asynchronous payment results are handled by polling plus an in-process reconciler. More: [docs/architecture.md](docs/architecture.md) and the decision log [docs/decisions.md](docs/decisions.md).

```mermaid
flowchart LR
  browser["Browser (React SPA)"]
  subgraph aws["AWS (us-east-1)"]
    cf["CloudFront<br/>security headers, SPA rewrite"]
    s3[("S3 (private, OAC)<br/>static bundle")]
    ec2["EC2 t3.micro<br/>Docker: NestJS API"]
    rds[("RDS PostgreSQL<br/>not publicly accessible")]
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

The gateway confirms payments asynchronously and the sandbox cannot call a webhook. The API creates the transaction as `PENDING`, reserves the stock and charges the card outside the database transaction. Clients poll `GET /transactions/:id`, and a reconciler finishes any payment nobody polls. Step by step, with every failure mode: [docs/payment-flow.md](docs/payment-flow.md).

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

Resilience patterns:

- **Idempotency key** (UUID v4 per checkout attempt, persisted by the browser before sending): a concurrent duplicate gets 409, a replay returns the same transaction without charging again (`Idempotent-Replayed: true`), the same key with a different payload gets 422, and a `UNIQUE` column keeps the guarantee across restarts.
- **Stock reservation:** a conditional `UPDATE … WHERE stock - reserved >= quantity`, so two buyers can never take the last unit. Finalization is a guarded `UPDATE … WHERE status = 'PENDING'`, so each payment is applied exactly once, whoever finalizes it.
- **No double charges:** our transaction id is the gateway reference, and the charge is sent **once** (10 s timeout) because its consent token is single-use: a retry would be rejected for the token and hide a real charge (found in live QA). A timeout or 5xx leaves the payment `PENDING`; the reconciler finds the charge by reference, or marks it `ERROR` and releases the stock if the gateway never registered it.
- **Outbound calls:** per-attempt timeouts; reads retry with exponential backoff and full jitter inside a budget below CloudFront's origin timeout; a circuit breaker fails fast while the gateway is down.
- **Card-testing guard:** per-session and per-email payment limits with `Retry-After`; the UI says how long to wait.

## Backend

Hexagonal NestJS: four bounded contexts (products, customers, deliveries, transactions), each with `domain/`, `application/` (use cases) and `infrastructure/` (Prisma, HTTP), plus `entry-points/` (HTTP API, reconciler job) and `shared/`. The domain and use cases import neither Nest nor Prisma; a lint rule fails the build if a dependency points outwards. Every use case is one `neverthrow` `ResultAsync` pipeline; domain errors carry a kind and a stable code and are translated to RFC 9457 problem+json only at the HTTP edge. Full detail, the error catalog and the Docker images: [docs/backend.md](docs/backend.md).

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

Docker: one multi-stage `Dockerfile`, two images. `api` has production dependencies only (no Prisma CLI, TypeScript or package managers: 83 MB compressed instead of 173 MB); `migrator` adds the Prisma CLI, applies migrations and the idempotent seed, and exits. Both run as non-root on a base image pinned by digest.

## Data model

Money is stored in integer cents; amounts on a transaction are a snapshot taken when it was created; `CHECK` constraints (`stock >= 0`, `0 <= reserved <= stock`, positive amounts) live in the migration SQL. Columns, indexes and constraints: [docs/backend.md](docs/backend.md).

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
    int price_in_cents
    int stock
    int reserved
  }
  CUSTOMER {
    uuid id PK
    string email UK "normalized"
    string full_name
    enum legal_id_type "CC CE NIT PP TI"
  }
  TRANSACTION {
    uuid id PK
    int number UK "shown to the customer"
    string reference UK "sent to the gateway"
    uuid idempotency_key UK
    int total_in_cents
    enum status "PENDING APPROVED DECLINED VOIDED ERROR"
    timestamptz next_sync_at "reconciler schedule"
  }
  DELIVERY {
    uuid id PK
    uuid transaction_id FK, UK
    enum status "PENDING ASSIGNED CANCELLED"
  }
  TRANSACTION_STATUS_CHANGE {
    uuid id PK
    enum from_status
    enum to_status
    enum source "API SYNC RECONCILER"
  }
```

The seed has six products, including one sold out and one with a single unit, so the stock rules show up in the UI. It is idempotent (upsert by SKU) and never resets stock on redeploys.

## Frontend

Layers: `domain/` (pure rules: money, card, validation), `application/` (Redux slices, thunks, persistence), `infrastructure/` (RTK Query, card tokenizer, storage), `presentation/` (pages and business components), `shared/ui/` (Atomic Design system) and `styles/` (tokens). Full detail: [docs/frontend.md](docs/frontend.md).

1. **Product page** (`/`): price, units available and quantity (1 to min(stock, 5)).
2. **Card and delivery** (`/checkout/:productId/details`, a native `<dialog>`): Luhn, Visa/Mastercard detection with logos, expiry, Colombian phone and ID documents. The card is tokenized **directly with the gateway**, encrypted with its RSA key (JWE); the card number and CVC never reach our API and are never stored.
3. **Summary** (`/checkout/:productId/summary`, a bottom-sheet backdrop): server-side quote, recap and the two mandatory consents.
4. **Status** (`/checkout/status/:id`): polling with backoff until the payment is final.
5. **Back to the product page**: automatic after an approval, with the stock refetched.

**Refresh resilience:** the checkout lives in Redux and is saved after every action; progress and the idempotency key go to `localStorage` (30-minute expiry), personal data and the card token to `sessionStorage` (15 minutes). A refresh restores any step; a refresh in the middle of the payment asks the API for the transaction registered under the key and retries safely if it never arrived.

**UI:** mobile first (iPhone SE reference) with intrinsic grids instead of fixed breakpoints, light and dark themes from the same semantic tokens with `light-dark()` and a no-flash toggle, subgrid-aligned product cards, ~1 KB SVG illustrations with explicit dimensions, `dvh`, safe areas, `prefers-reduced-motion`, `:focus-visible`, labelled fields with accessible errors.

## Security

Card data never touches our servers (browser-side JWE tokenization); the private key and the integrity signature live only in the backend. [Mozilla Observatory](https://developer.mozilla.org/en-US/observatory/analyze?host=dwpvbhw71dsiy.cloudfront.net) grades the live URL **A+** (125/100, 12 of 12 tests). Highlights, mapped to the OWASP Top 10 in [docs/security.md](docs/security.md):

- **Edge:** strict CSP from one source file (`script-src 'self'`, no inline code, `frame-ancestors 'none'`), HSTS, `nosniff`, `X-Frame-Options`, `Permissions-Policy`; the E2E suite runs under the production CSP.
- **API:** origin locked to CloudFront (prefix list plus a secret header compared in constant time), DTO whitelists and size limits, helmet, `Cache-Control: no-store`, RFC 9457 errors without internals, one sanitizer that redacts PII and secrets from logs and errors, zod-validated configuration.
- **Abuse:** signed `__Host-` session cookie, layered in-memory rate limits (IP, session, session creation, payments, email), timeouts and a circuit breaker.
- **Infrastructure:** no SSH, IMDSv2 with hop limit 1, encrypted storage, RDS with forced and verified TLS, read-only containers without capabilities, OIDC roles per GitHub environment, gateway keys never in Terraform state.
- **Supply chain:** exact versions, 2-day release-age gate, allow-listed install scripts, `npm audit` in CI, actions and base image pinned by SHA/digest, secret scanning with push protection.

## Testing and coverage

| Suite                         | Tool                      | Tests | Statements | Branches | Functions | Lines  |
| ----------------------------- | ------------------------- | ----- | ---------- | -------- | --------- | ------ |
| Backend (unit + HTTP e2e)     | Jest 30 + Supertest       | 333   | 96.19%     | 99.01%   | 95.34%    | 96.19% |
| Frontend (unit + integration) | Jest 30 + Testing Library | 208   | 99.49%     | 97.69%   | 96.22%    | 99.49% |

Thresholds are enforced at 85/85/85/80 in both apps. Use cases run against in-memory fakes of every port; HTTP e2e tests boot the real `AppModule`; frontend tests drive the real store and router. A Playwright smoke suite runs the production bundle under the production CSP in five browser projects (iPhone SE, Pixel 7, desktop Chrome, Firefox, Safari). Strategy and what each suite proves: [docs/testing.md](docs/testing.md).

## CI/CD and conventions

- **CI** on every PR and on `main`: conventional commits and brand guard; per app `npm audit`, lint, typecheck, tests with coverage and build; both Docker images; five-browser E2E; Terraform `fmt` and `validate`. All five are required checks.
- **CD** on pushes to `main` that change the apps: images to GHCR, digests to SSM, deploy on the instance through an SSM document with health-gated rollback, smoke test, then the SPA to S3 and a CloudFront invalidation. While the demo is off it records the images and publishes the SPA; the next power-on deploys them.
- **Branch protection:** PRs only, five strict required checks, linear history, applies to admins. One branch and one PR per phase.
- **Hooks:** brand guard on commit, commitlint on the message, and the full `prepush` (format, lint, typecheck, tests, build) before every push.
- **Dependabot** with a 2-day cooldown, grouped per ecosystem.

Every workflow, job, environment, variable and secret is described in [docs/cicd.md](docs/cicd.md).

## Deployment

Terraform (`infra/`) describes two layers. The **fixed layer** (S3, CloudFront, IAM OIDC roles, SSM parameters, log groups) costs about nothing at rest. The **compute layer** (EC2, RDS and their security groups) exists only while `compute_enabled = true`, about USD 0.9 per day of credits.

- **Power switch:** Actions → **Infra power** → `on` or `off` (owner approval), or `npm run infra:up`, `infra:down`, `infra:status` locally. Turning it on takes 10–15 minutes and deploys the last recorded images. The URL never changes: while off, a CloudFront Function answers `/api/*` with a `503` problem (`DEMO_OFFLINE`) and the catalog says "La demo está apagada". Data does not survive a power-off; the seed restores the catalog.
- **Deploys** run `/opt/kiosko/deploy.sh` through a single SSM document (the CD role cannot run arbitrary commands): secrets from SSM into a tmpfs, migrator to completion, API replaced and health-checked with rollback to the previous image.

Resources, IAM, secrets, cost and how to build it from an empty account: [docs/infrastructure.md](docs/infrastructure.md).

## Trade-offs and known limitations

Deliberate choices to keep the demo small and inside the AWS free credits (each one is explained in the docs):

- **No TLS between CloudFront and the instance** (no custom domain for a certificate). Card data never travels there, and the origin only accepts CloudFront plus a secret header.
- **In-memory cache and rate limits instead of Redis.** Consistent with one instance; the database keeps idempotency safe across restarts; scaling out only swaps adapters.
- **Default CloudFront certificate** (TLS 1.0 minimum, browsers negotiate 1.3) and HSTS without `preload`.
- **Single instance, single AZ, no backups**, a few seconds of downtime per deploy.
- **No WAF**: rate limiting is done in the application.
- **Card token in `sessionStorage`** (single-use, 15 minutes) so a reload on the summary does not ask for the card again.
- **Guest checkout**: anyone who knows a customer's email can pay as that customer; closing it needs email verification or binding the customer to the session.
- **No webhook** (shared sandbox account): polling plus the reconciler; a payment the gateway never resolves expires as `ERROR` after one hour and releases its stock.

## AI usage

This project was built with [Claude Code](https://claude.com/claude-code) running Claude Opus 5.5 at high reasoning effort, as a pair programmer.

- **Planning:** the brief, the brand manuals and the gateway documentation were turned into a phased plan ([`.claude/plans/implementation-plan.md`](.claude/plans/implementation-plan.md)), with decisions and their reasons. Every phase is one branch and one reviewed pull request.
- **Implementation:** code, tests, infrastructure and documentation were written in the session and checked against the real gateway sandbox, real browsers (screenshots at iPhone SE size) and a local PostgreSQL before each pull request.
- **Human in the loop:** the author set the requirements and constraints (dependency age policy, rate-limit design, security rules, infrastructure budget), reviewed and merged each pull request, and corrected the course where needed. Deviations from the plan are recorded in its "Ajustes durante la implementación" section.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): anyone may use, study, modify and share this code for noncommercial purposes (personal study, research, education, hobby projects, nonprofit and public organizations). Commercial use requires the author's written permission. An additional permission lets the organization that requested this technical test clone, run, deploy and review it, solely to evaluate the author's application.

Third-party files keep their own license: the AWS agent skills in `.claude/skills/` (only those relevant to this stack, marked as vendored code) come from [AWS Agent Toolkit](https://github.com/aws/agent-toolkit-for-aws) under Apache-2.0 (see `.claude/skills/LICENSE` and `NOTICE`).
