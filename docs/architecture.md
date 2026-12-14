# Architecture

The big picture: what runs where, how a request travels, and how the code is organized in both apps. Each part has its own deep-dive: [backend.md](backend.md), [payment-flow.md](payment-flow.md), [frontend.md](frontend.md), [infrastructure.md](infrastructure.md). The reasons behind each choice are collected in [decisions.md](decisions.md).

## System context

```mermaid
flowchart LR
  customer(("Customer<br/>mobile browser"))
  subgraph kiosko["Kiosko checkout"]
    spa["React SPA"]
    api["NestJS API"]
    db[("PostgreSQL")]
  end
  gw["Payment gateway<br/>(sandbox)"]

  customer --> spa
  spa -- "catalog, quote, customers, transactions" --> api
  spa -- "card tokenization (public key, JWE)" --> gw
  api -- "charges, status lookups (private key, signature)" --> gw
  api --> db
```

Two deployables in one repository:

- **SPA** ([`frontend/`](../frontend)): React 19, Vite, TypeScript, Redux Toolkit with RTK Query, React Router 7 and CSS Modules. It owns the five-screen checkout, client-side validation, card tokenization and refresh recovery.
- **API** ([`backend/`](../backend)): NestJS 11 with Prisma 7 on PostgreSQL 18. It owns stock, customers, transactions and deliveries, and every amount and every interaction with the gateway's private key.

The gateway is asynchronous: a charge is usually `PENDING` first and resolves later. The shared sandbox account cannot register a webhook, so the API confirms payments by polling (driven by the SPA's status page) plus a background reconciler. This is the main design constraint of the backend ([payment-flow.md](payment-flow.md)).

## Runtime view

```mermaid
flowchart LR
  browser["Browser"]
  subgraph aws["AWS us-east-1"]
    cf["CloudFront<br/>TLS, headers, SPA rewrite"]
    s3[("S3<br/>static bundle")]
    subgraph ec2["EC2 t3.micro"]
      apiC["api container<br/>NestJS :3000"]
    end
    rds[("RDS PostgreSQL")]
  end
  gw["Payment gateway"]

  browser -- "HTTPS" --> cf
  cf -- "/*" --> s3
  cf -- "/api/* + X-Origin-Verify" --> apiC
  apiC -- "TLS" --> rds
  apiC -- "HTTPS" --> gw
  browser -- "HTTPS (tokenize)" --> gw
```

- **One origin.** CloudFront serves the SPA from S3 and proxies `/api/*` to the instance, so the browser talks to a single HTTPS origin: no CORS, cookies are first-party (`SameSite=Strict` works), and the CSP's `connect-src` only needs `'self'` plus the gateway.
- **Stateless edge, single stateful process.** The API keeps short-lived state in memory (idempotency claims, cached gateway keys and consent tokens, rate-limit counters, circuit breaker); durable guarantees (idempotency, stock, status) are enforced by PostgreSQL. Scaling out would replace only the in-memory adapters (for example with Redis), because they sit behind ports.
- **Power switch.** EC2 and RDS can be destroyed and recreated without changing the URL; while they are off, a CloudFront Function answers `/api/*` with a `DEMO_OFFLINE` problem ([infrastructure.md](infrastructure.md#two-layers-and-the-power-switch)).

## A request end to end

`POST /api/v1/transactions` from the summary screen:

1. The SPA persists the idempotency key in `localStorage`, then sends the request with `Idempotency-Key`.
2. CloudFront terminates TLS, applies no caching on `/api/*`, forwards cookies and headers (not `Host`) and adds `X-Origin-Verify`.
3. The API's Express pipeline, in order ([`configure-app.ts`](../backend/src/configure-app.ts)): origin-verify first (403 without the secret, so nothing else runs for strangers), proxy trust for the viewer's IP, 10 kB JSON body limit, helmet security headers, `Cache-Control: no-store`; then Nest's global validation pipe and the route's rate limits and session checks.
4. The controller validates the DTO and calls `CreateTransactionUseCase`, a single `ResultAsync` pipeline: idempotency claim, validation (stock, quote, customer, consent), one short database transaction (reserve stock, create the `PENDING` transaction, delivery and history), then the charge outside the database transaction.
5. The result (success or domain error) is translated once, at the edge, into `201` or an RFC 9457 problem.
6. The SPA stores the transaction id and moves to the status page, which polls `GET /transactions/:id`; each poll may sync with the gateway and finalize (stock moved or released, delivery assigned or cancelled).

## Code organization

Both apps follow the same idea, the dependency rule of hexagonal (ports and adapters) architecture: business rules in the center, frameworks and I/O at the edge, dependencies pointing inwards. Lint rules enforce it in both apps.

```text
backend/src                               frontend/src
├── contexts/<context>/                   ├── domain/          pure rules (card, money, validation)
│   ├── domain/          entities, errors,├── application/     slices, thunks, ports, persistence
│   │                    ports            ├── infrastructure/  RTK Query API, tokenizer, storage, env
│   ├── application/     use cases (ROP)  ├── presentation/    pages and business components
│   └── infrastructure/  Prisma, HTTP     ├── shared/ui/       design system (atoms → organisms)
├── entry-points/        HTTP API, jobs   └── styles/          tokens, reset, globals
└── shared/              cross-cutting
```

- **Backend**: four bounded contexts (products, customers, deliveries, transactions). The domain and the use cases import neither Nest nor Prisma; Nest is the HTTP delivery mechanism and the DI container, wired with `Symbol` tokens per port. Use cases follow railway-oriented programming with `neverthrow`. Details in [backend.md](backend.md).
- **Frontend**: the same layering adapted to a SPA. The Redux store is the single source of truth (Flux), RTK Query keeps server state inside it, and ports such as the card tokenizer are injected into thunks, so tests replace them without mocking modules. Details in [frontend.md](frontend.md).

## Quality attributes and how they are met

| Attribute                      | Mechanism                                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Correctness of money and stock | Integer cents, server-side quotes, conditional SQL updates, `CHECK` constraints, single finalization point                                                |
| Resilience                     | Idempotency key, refresh recovery at every step, timeouts, retries for reads, circuit breaker, reconciler with backoff, health-gated deploy with rollback |
| Security                       | Card data never reaches our servers, layered rate limits, strict CSP, origin lock, least-privilege IAM ([security.md](security.md))                       |
| Performance                    | Static bundle on a CDN with immutable hashed assets, ~1 KB SVG illustrations with explicit sizes, no caching of API answers but cheap indexed queries     |
| Testability                    | Ports with in-memory fakes, ROP results instead of exceptions, coverage above 95% in both apps ([testing.md](testing.md))                                 |
| Operability                    | Infrastructure as code, one-click power switch, structured logs with request ids in CloudWatch, deploys by digest ([cicd.md](cicd.md))                    |
| Cost                           | Fits the free credits: no NAT, ALB, Redis or WAF; compute billed only while switched on                                                                   |
