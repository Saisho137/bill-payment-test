# Technical decisions

A log of the decisions that shaped the project, in a lightweight ADR format: context, decision, alternatives considered, and consequences. Read it to justify any "why X and not Y" question. The original plan with its phases is [`.claude/plans/implementation-plan.md`](../.claude/plans/implementation-plan.md) (in Spanish); deviations found during implementation are recorded there too.

## Product and scope

### D-01 React SPA with Vite, not Next.js

- **Context:** the brief allows only "a SPA in ReactJS or VueJS, no other frameworks".
- **Decision:** React 19 + Vite + TypeScript, client-side routing with React Router 7.
- **Alternatives:** Next.js (a framework, and server rendering adds nothing to a checkout behind a CDN), Vue (equally valid; React chosen for ecosystem familiarity).
- **Consequences:** a static bundle served by S3/CloudFront, no Node server for the front end.

### D-02 Guest checkout, no user accounts

- **Context:** the brief describes an onboarding where customer data is captured during the purchase.
- **Decision:** customers are find-or-create by email; transactions and deliveries are addressed by UUID.
- **Consequences:** no authentication surface to protect; resources are protected by unguessable ids and uniform answers. Limitation: anyone who knows an email can pay as that customer ([security.md](security.md#known-limitations)).

### D-03 Fees computed only on the server

- **Decision:** base fee (COP 3,500) and flat delivery fee (COP 9,000), configurable by environment, calculated by the API; the client sends the total it saw and the API rejects the payment with `QUOTE_CHANGED` if it differs.
- **Why:** prices shown and prices charged can never diverge, and the client cannot tamper with amounts.

## Backend

### D-04 NestJS modular monolith with hexagonal architecture

- **Context:** NestJS, Grape or Sinatra are allowed; hexagonal architecture is a 10-point bonus.
- **Decision:** one NestJS app, four bounded contexts, each with `domain/`, `application/` and `infrastructure/`; HTTP and jobs as entry points. Ports are TypeScript interfaces bound with `Symbol` tokens; layering enforced with `import-x/no-restricted-paths`.
- **Alternatives:** microservices (operational cost with no benefit at this size), Nest's default controller/service/repository layout (business logic would depend on Nest and Prisma).
- **Consequences:** use cases are plain classes testable with in-memory fakes; Nest can be swapped at the edge.

### D-05 Railway-oriented programming with `neverthrow`

- **Context:** ROP is a 10-point bonus.
- **Decision:** every use case returns `ResultAsync<T, DomainError>`; steps chain with `andThen`/`map`, failures short-circuit; domain errors carry a `kind` and a stable `code`; only the HTTP edge maps them to status codes (RFC 9457). Exceptions are reserved for bugs.
- **Alternatives:** exceptions plus Nest exception filters (control flow is invisible in signatures), `fp-ts` (heavier, steeper learning curve).
- **Consequences:** failure paths are explicit in types and covered by tests; the controller stays a thin adapter.

### D-06 PostgreSQL with Prisma 7

- **Decision:** PostgreSQL 18 (recommended by the brief, same major locally and on RDS) with Prisma 7 and its `pg` driver adapter; raw SQL in migrations for `CHECK` constraints; idempotent seed by SKU.
- **Alternatives:** DynamoDB (conditional writes would work, but relational constraints and transactions fit stock and payments better), TypeORM (weaker typing).
- **Consequences:** a database that enforces invariants (`0 <= reserved <= stock`) even if application code has a bug.

### D-07 Stock reservation instead of decrement-on-approval only

- **Decision:** creating a payment reserves units (`reserved += q` with a conditional `UPDATE`); approval moves them out of stock, any other final state releases them.
- **Why:** between "pay" and the gateway's answer the units must not be sold to someone else, and two buyers must never get the last unit. The conditional update is atomic without explicit locks.

### D-08 Idempotency key from the client, two levels on the server

- **Decision:** the SPA generates a UUID v4 per checkout attempt and persists it before sending; the API claims it in memory (concurrent duplicates get 409), stores it in a `UNIQUE` column with a SHA-256 hash of the payload (same key, different payload: 422), and replays completed requests (`Idempotent-Replayed: true`).
- **Alternatives:** hashing the payload as the key (would block a legitimate second purchase of the same item), a separate idempotency table or Redis (more moving parts, Redis outside the budget).
- **Consequences:** refreshes, double clicks and network retries never create a second payment; the guarantee survives restarts because it lives in PostgreSQL.

### D-09 Charge outside the database transaction, sent once

- **Decision:** the short database transaction commits the `PENDING` payment first; the HTTP charge happens after commit and is sent exactly once with a 10 s timeout. A timeout or 5xx leaves the payment `PENDING` for the reconciler, which looks the charge up by reference.
- **Why:** holding a database transaction open across a network call blocks rows and connections. Retrying the charge is unsafe because the consent token is single-use: a retry of a request the gateway already processed fails on the token and hides a real charge (defect D1, found in live QA, [qa-evidence.md](qa-evidence.md)).

### D-10 Polling plus reconciler, no webhook

- **Context:** the sandbox account is shared; no callback URL can be registered.
- **Decision:** `GET /transactions/:id` syncs with the gateway when a sync is due (lazy sync), and a scheduled reconciler every 15 s processes due `PENDING` payments with per-transaction backoff and jitter, finds lost charges by reference, and expires payments after one hour.
- **Consequences:** every payment reaches a final state even if the customer closes the tab. With a webhook, the reconciler would remain as a safety net.

### D-11 Resilient HTTP client with circuit breaker, built in-house

- **Decision:** a small client with per-attempt timeouts, retries only for safe reads on network errors, timeouts and 5xx (exponential backoff with full jitter), a total time budget below CloudFront's 30 s, and a circuit breaker that only counts outages.
- **Alternatives:** `opossum`, `cockatiel` (fine libraries; the needed behavior is about 200 lines and fully tested).

### D-12 In-memory cache and rate limits behind ports

- **Decision:** idempotency claims, cached gateway key and consent tokens, rate-limit counters and breaker state live in process memory, behind `CachePort` and rate-limiter ports, with bounded sizes.
- **Why:** one instance, and Redis/ElastiCache would exceed the free credits. Durable guarantees do not depend on this memory.
- **Consequences:** horizontal scaling only needs new adapters, not new business logic.

### D-13 Two container images: `api` and `migrator`

- **Decision:** one multi-stage Dockerfile; the `api` target ships production dependencies only (no Prisma CLI, TypeScript or package managers: 378 MB instead of 807 MB); the `migrator` target adds the Prisma CLI on top, runs migrations and the seed, and exits.
- **Consequences:** smaller attack surface and faster pulls for the long-running container; migrations run once per deploy, before the new API starts.

## Frontend

### D-14 Redux Toolkit with RTK Query

- **Context:** Redux or Vuex is mandatory (Flux).
- **Decision:** Redux Toolkit for the checkout state and RTK Query for server state, both in the same store.
- **Alternatives:** TanStack Query (the natural choice without the Redux requirement, but it would mean two stores to keep in sync for persistence).
- **Consequences:** one store to persist and restore; tag invalidation refreshes stock after a purchase.

### D-15 Browser-side card tokenization with JWE

- **Decision:** the SPA encrypts the card with the gateway's RSA key (`RSA-OAEP-256` + `A256GCM`, `jose`) and sends it straight to the gateway; our API only receives the token.
- **Why:** keeps cardholder data off our servers (PCI scope), and encryption protects the card even from proxies that terminate TLS.

### D-16 Refresh recovery with two storages

- **Decision:** progress and the idempotency key in `localStorage` with a 30-minute TTL (survives closing the tab); personal data and the card token in `sessionStorage` with a 15-minute TTL (per tab, cleared on close); both TTLs restart on every action, keys are versioned (`:v1`) and corrupt or expired entries are discarded on load; PAN and CVC never stored.
- **Trade-off:** the card token in `sessionStorage` avoids asking for the card again after a reload on the summary; it is single-use and short-lived.

### D-17 Native platform first for UI

- **Decision:** native `<dialog>` for the card/delivery modal, a CSS bottom sheet for the backdrop, CSS Modules with design tokens, `light-dark()` themes, subgrid, container-friendly layouts, SVG illustrations instead of photos; no UI or CSS framework.
- **Why:** CSS is a 10-point bonus; native elements bring focus trapping, `Esc` and accessibility for free; no runtime CSS cost.

### D-18 Strict CSP from a single source

- **Decision:** one JSON file defines the SPA's CSP and Permissions-Policy; CloudFront and the Playwright preview server both build headers from it, and the bundle is built without inline scripts or styles.
- **Consequences:** E2E runs under the production CSP, so a violation fails CI rather than production.

## Infrastructure and delivery

### D-19 AWS with CloudFront + S3 + EC2 + RDS

- **Context:** AWS recommended; budget limited to the free credits.
- **Decision:** CloudFront in front of a private S3 bucket and one EC2 instance running Docker; RDS PostgreSQL; SSM Parameter Store for secrets.
- **Alternatives:** Lambda + API Gateway (cold starts, Nest adaptation, and the reconciler would need a separate scheduler), ECS Fargate with ALB (the ALB alone costs more than the whole demo), App Runner, Amplify.
- **Consequences:** cheapest setup with HTTPS and a single origin; documented trade-offs (HTTP from CloudFront to EC2, single AZ).

### D-20 Terraform instead of CDK

- **Decision:** Terraform with an S3 backend and native locking, exact provider versions.
- **Why:** readable plans, a clean `destroy`, and a simple `count`-based power switch; no CloudFormation stack to babysit.

### D-21 Power switch for the hourly-billed layer

- **Decision:** `compute_enabled` (no default) creates or destroys EC2, RDS and their security groups; CloudFront answers `DEMO_OFFLINE` while off; a GitHub workflow with owner approval flips it.
- **Consequences:** about USD 0 at rest, a stable URL, and the demo switched on only for evaluations.

### D-22 Deploy by digest through one SSM document

- **Decision:** CD records image digests in SSM and runs a fixed SSM document that executes a deploy script on the instance; no SSH, no arbitrary commands.
- **Alternatives:** SSH from Actions (long-lived keys, open port), CodeDeploy (more setup for one instance).
- **Consequences:** the deploy is auditable and least-privilege; power-on deploys the same images without CI.

### D-23 GitHub Actions with OIDC, environments and required checks

- **Decision:** CI on every PR (five required checks, strict), CD on `main`, OIDC roles per environment, the `infra` environment gated by owner approval, actions pinned by SHA.
- **Consequences:** no AWS keys exist; a feature branch cannot deploy; the main branch only receives green, rebased commits.

## Process

### D-24 One phase, one branch, one pull request

- **Decision:** seven phases (bootstrap, backend catalog, frontend catalog, backend checkout, frontend checkout, hardening and docs, infrastructure), each merged through a PR with conventional commits.
- **Why:** reviewable history that shows progress (the brief voids repositories without visible progress) and keeps `main` always deployable.

### D-25 Supply-chain hygiene

- **Decision:** exact versions, `npm ci`, a 2-day minimum release age, allow-listed install scripts, Dependabot with matching cooldown, majors younger than six months adopted deliberately.
- **Why:** most malicious npm releases are detected within hours; a short delay removes that risk at almost no cost.

### D-26 AI as a pair programmer

- **Decision:** Claude Code was used for planning, implementation, review and live QA, with the author setting requirements and constraints, reviewing each PR and correcting the course. The brief encourages AI assistance; the process is described in the README.
