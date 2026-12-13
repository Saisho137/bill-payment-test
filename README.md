# bill-payment-test

[![CI](https://github.com/Saisho137/bill-payment-test/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Saisho137/bill-payment-test/actions/workflows/ci.yml)

Mobile-first checkout demo: a product catalog where customers pay with a credit card through a third-party payment gateway sandbox, with stock, customers, transactions and deliveries handled by a NestJS API.

> Work in progress. The implementation plan lives in [`.claude/plans/implementation-plan.md`](.claude/plans/implementation-plan.md).

## Stack

- **Frontend:** React + Vite + TypeScript, Redux Toolkit (RTK Query), CSS Modules, Jest.
- **Backend:** NestJS (hexagonal architecture, railway-oriented programming), Prisma, PostgreSQL, Jest.
- **Infrastructure:** AWS (CloudFront, S3, EC2, RDS) with Terraform, GitHub Actions CI/CD.

## Getting started

Requirements: Node 24 and npm 11 (pinned in `package.json` via `devEngines` and Volta) and Docker.

```bash
npm install            # root tooling: Prettier, commitlint, husky hooks
docker compose up -d   # local PostgreSQL
```

### Backend (`backend/`)

```bash
cd backend
cp .env.example .env   # local settings (PostgreSQL from docker compose on port 5433)
npm install
npm run db:migrate     # apply migrations
npm run build && npm run db:seed
npm run start:dev      # http://localhost:3000/api/v1/products · Swagger: http://localhost:3000/api/docs
npm run test:cov       # unit + e2e (HTTP) tests with coverage
```

NestJS 11 (CommonJS) with Prisma 7. Hexagonal layout: `src/contexts/<context>/{domain,application,infrastructure}` (framework-free domain and use cases returning `Result`s), `src/entry-points/api` (controllers, RFC 9457 errors) and `src/shared`. ESLint enforces that dependencies only point inwards.

API (`/api/v1`, full contract in Swagger at `/api/docs`):

| Method     | Path                                                 | Purpose                                                                        |
| ---------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| GET        | `/products`, `/products/:id`, `/products/:id/stock`  | Catalog and units available                                                    |
| POST       | `/sessions`                                          | Anonymous session cookie (rate limiting)                                       |
| GET        | `/checkout/quote?productId&quantity`                 | Summary: product amount + base fee + delivery fee                              |
| GET        | `/payment-gateway/acceptance-tokens`                 | Consent documents to accept before paying                                      |
| POST / GET | `/customers`, `/customers/:id`                       | Find-or-create by email; personal data masked                                  |
| POST       | `/transactions` (header `Idempotency-Key`)           | Pay: PENDING transaction, stock reserved, card token charged                   |
| GET        | `/transactions/:id`, `/transactions?idempotencyKey=` | Status (refreshed from the gateway while PENDING) and recovery after a refresh |
| GET        | `/deliveries/:id`                                    | Delivery status: PENDING → ASSIGNED (paid) or CANCELLED                        |

Payment flow and resilience:

- **Stock reservation**: creating the transaction reserves the units with a conditional `UPDATE` (two buyers can never take the last unit); the approval moves them out of stock, any other outcome releases them. Delivery and status history change in the same database transaction.
- **Idempotency** (`Idempotency-Key`, UUID v4 per checkout attempt): the key is claimed synchronously in an in-memory cache (concurrent duplicates get 409), replays return the same transaction without charging again (`Idempotent-Replayed: true`), a different payload with the same key gets 422, and a unique column in PostgreSQL keeps the guarantee across restarts.
- **Double-charge protection at the gateway**: our transaction id is the gateway reference, which the gateway refuses to reuse; a retried charge that hits a duplicate adopts the existing one.
- **Outbound calls**: per-attempt timeouts, retries with exponential backoff and full jitter within a time budget (below CloudFront's origin timeout) and a circuit breaker that fails fast while the gateway is down.
- **Asynchronous result**: clients poll `GET /transactions/:id` (lazy sync); an in-process reconciler (every 15 s, exponential backoff with jitter per transaction) finishes payments nobody polls, recovers charges whose response was lost (lookup by reference) and expires them after one hour.
- **Card testing guard**: few payment attempts per session (default 5 every 10 minutes) and per customer email (default 5 every 15 minutes, keyed by an HMAC of the email). A 429 answer carries `Retry-After` and `retryAfterSeconds`, and the UI tells the customer how long to wait. The limits are environment variables (`RATE_LIMIT_PAYMENT_PER_10_MINUTES`, `RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES`): the demo deployment raises them so evaluators can repeat the flow; a real store would keep them low.
- Card data never reaches the backend (tokenized in the browser). Consent tokens are single-use and fetched per checkout.

Sandbox test cards: `4242 4242 4242 4242` → approved, `4111 1111 1111 1111` → declined (any future expiry date, any 3-digit CVC). The sandbox refuses to tokenize any other number.

Cross-cutting safeguards:

- **Sensitive data sanitizer** (`src/shared/security/sensitive-data.ts`): every log entry and error detail goes through it. It redacts PII and secrets by key, scrubs free text (emails, card numbers, bearer tokens, gateway keys, connection strings) and drops stack traces outside local development.
- **Layered rate limiting**, in memory: a generous per-IP flood guard, a per-session limit keyed by an anonymous signed session (`POST /api/v1/sessions` sets an `HttpOnly`, `SameSite=Strict` cookie) and a strict per-IP limit on minting sessions, so rotating tokens does not bypass it. Keys are HMAC fingerprints and the counter store has a hard size bound. 429 responses are problem+json with `Retry-After`.

### Frontend (`frontend/`)

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173 (proxies /api to the backend on :3000)
npm run test:cov       # Jest + Testing Library with coverage
```

React 19 + Vite SPA with Redux Toolkit (RTK Query for server state, slices for the checkout flow) and native CSS Modules. Clean Architecture folders: `domain` (pure rules: quantities, money), `application` (store slices, hooks, theme), `infrastructure` (API, storage), `presentation` (pages and business components: molecules, organisms, templates) and `shared/ui` (generic Atomic Design system: atoms, molecules). ESLint enforces the layer boundaries.

UI notes:

- Mobile first (reference: iPhone SE, 375×667 CSS px), fluid type, `dvh` and safe-area insets, `prefers-reduced-motion`.
- Light and dark themes from the same semantic tokens: each token resolves per scheme with `light-dark()`; `color-scheme` follows the system, and a header toggle can pin it (no flash on load, no inline scripts).
- Product images are small SVG illustrations (≈1 KB each, sharp at any density) with explicit dimensions, `fetchpriority="high"` on the first and lazy loading for the rest; cards align their regions across a row with CSS subgrid.

### Checkout flow (frontend)

1. **Product page** (`/`): stock, price and quantity; "Pagar con tarjeta de crédito" starts the checkout.
2. **Card and delivery** (`/checkout/:productId/details`, native `<dialog>` over the catalog): customer, delivery and card data validated in the browser (Luhn, Visa/Mastercard detection with logos, expiry, Colombian phone and documents). The customer is registered and the card is **tokenized directly with the gateway**: the card number and CVC never reach our backend, and the payload is encrypted with the gateway's RSA key (JWE, `RSA-OAEP-256` + `A256GCM`) relayed by our API, because the gateway does not let browsers read it.
3. **Summary** (`/checkout/:productId/summary`, bottom-sheet backdrop over the catalog): server-side quote (product amount, base fee, delivery fee), delivery and card recap, and the two mandatory consents (single-use tokens, fetched fresh every time).
4. **Status** (`/checkout/status/:id`): polling with backoff until the payment is final.
5. **Back to the product page**: automatic after an approval (with a "stay here" option), refetching the catalog so the new stock shows.

Resilience: the checkout lives in Redux and is persisted after every action. Progress and the idempotency key go to `localStorage`, shared by tabs so a second tab cannot pay twice. Personal data and the card token go to `sessionStorage`, with expiry; the card number and CVC are never stored. A refresh restores any step. A refresh in the middle of the payment asks the API for the transaction registered under the idempotency key, and retries safely if it never arrived.

Local configuration (`frontend/.env.local`, ignored by git): `VITE_PAYMENT_GATEWAY_URL` and `VITE_PAYMENT_GATEWAY_PUBLIC_KEY` (sandbox values from the brief).

### Repository conventions

- [Conventional Commits](https://www.conventionalcommits.org/), enforced by commitlint (`commit-msg` hook and CI).
- One branch and one pull request per feature; `main` only receives merged PRs.
- `pre-commit` only runs the brand guard. `pre-push` runs `npm run prepush` once per push: Prettier (`format:fix`), the brand guard and, per app, ESLint with autofix, typecheck, tests with coverage and build. If it changes any file the push stops so the fixes get committed. CI therefore checks lint, types, tests and build, not formatting.
- Brand guard: `scripts/brand-guard.sh` blocks a forbidden term in tracked files and commit messages. The term is read from the `BRAND_GUARD_PATTERN` secret in CI or from the gitignored `.brand-guard.local` file locally.

## Known limitations

These are deliberate trade-offs to keep the demo inside the AWS free credits with minimal infrastructure:

- **No end-to-end encryption between CloudFront and the API instance.** Browsers talk HTTPS to CloudFront, but CloudFront reaches the EC2 origin over plain HTTP. TLS on that leg needs a certificate for a domain we own (one cannot be issued for the instance's `amazonaws.com` hostname), plus a load balancer or a certificate on the instance. Mitigations: the card number never reaches our backend (it is tokenized in the browser), the instance only accepts traffic from CloudFront's origin-facing IP ranges, and every request must carry the shared `X-Origin-Verify` secret. A real deployment would add a custom domain with an ACM certificate (or an ALB/API Gateway with TLS to the origin).
- **In-memory state instead of Redis.** Caches and rate-limit counters live in the API process memory. ElastiCache/Redis would exceed the infrastructure budget; with a single instance the behaviour is consistent, and scaling out would only require swapping the storage adapter.
