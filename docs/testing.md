# Testing

The brief requires Jest unit tests above 80% coverage in both apps (30 of the 100 base points). The strategy goes further: the tests are designed to prove the behaviors that matter for a payment flow (no double charge, exact stock, refresh recovery, no card data on our side), not only to reach a number.

## Strategy

| Level       | Backend                                                                                                                                                                                                      | Frontend                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Unit        | Domain rules and every use case against in-memory fakes of each port                                                                                                                                         | Domain (Luhn, brands, expiry, money, validation), reducers, selectors, persistence, components                   |
| Adapter     | Prisma mappers and repositories' SQL intent, HTTP gateway adapter with gateway-shaped answers stubbed at `fetch` (modelled on real sandbox responses), resilient client and circuit breaker with fake timers | Card tokenizer (JWE with a real RSA key, `@jest-environment node`), RTK Query endpoints at `fetch`, safe storage |
| Integration | HTTP e2e: the real `AppModule` with pipes, filters, middleware, guards, rate limits and headers, driven by Supertest; only the outbound ports are replaced                                                   | Testing Library over the real store and router: the five steps, refresh recovery at each step, error states      |
| End to end  |                                                                                                                                                                                                              | Playwright: production bundle, production CSP, five browser projects, stateful fake backend                      |
| Live        | Manual QA against AWS and the real sandbox ([qa-evidence.md](qa-evidence.md))                                                                                                                                | same                                                                                                             |

Why fakes and not mocks: the backend's ports are small interfaces, so each has an in-memory implementation in [`backend/test/fakes`](../backend/test/fakes) (repositories, payment gateway, fixed clock) and builders in [`backend/test/builders`](../backend/test/builders). Use cases run through their real pipelines and assertions are made on resulting state (stock, reserved units, status history), not on call sequences, so refactors inside a use case do not break tests.

## Tooling

- **Jest 30 with `@swc/jest`** in both apps (fast TypeScript transform; the backend enables legacy decorators and decorator metadata for Nest).
- **Backend**: Supertest for HTTP, fake timers for backoff and the circuit breaker; [`create-test-app.ts`](../backend/test/create-test-app.ts) boots the application exactly as `main.ts` configures it.
- **Frontend**: jsdom, Testing Library (`user-event`, `jest-dom`), `identity-obj-proxy` for CSS Modules, stubs for static assets and polyfills that jsdom lacks (`HTMLDialogElement.showModal`, `matchMedia`, `TextEncoder`, `fetch`).
- **Coverage thresholds** enforced by Jest in both [`backend/jest.config.js`](../backend/jest.config.js) and [`frontend/jest.config.js`](../frontend/jest.config.js): 85% lines, statements and functions, 80% branches. Exclusions are limited to wiring and generated code (bootstrap `main.ts`, module wiring, store/router setup, env readers, generated Prisma client, seed, migrations, type-only files).

## Coverage

| Suite                         | Tests | Statements | Branches | Functions | Lines  |
| ----------------------------- | ----- | ---------- | -------- | --------- | ------ |
| Backend (unit + HTTP e2e)     | 333   | 96.19%     | 99.01%   | 95.34%    | 96.19% |
| Frontend (unit + integration) | 208   | 99.49%     | 97.69%   | 96.22%    | 99.49% |

CI publishes this table for every run in the job summary and uploads `lcov.info` as an artifact ([cicd.md](cicd.md)).

## What the important tests prove

Backend:

- **Idempotency**: a replay with the same key returns the same transaction and `Idempotent-Replayed: true` without a second charge; the same key with another payload is 422; a concurrent duplicate is 409; a key stored by another request (unique violation) is adopted instead of failing.
- **Stock**: the last unit cannot be sold twice; finalization applies stock or releases the reservation exactly once regardless of who finalizes (poll, reconciler, retry).
- **Gateway failures**: 4xx finalizes ERROR and releases stock; timeout or 5xx leaves PENDING; a single charge attempt (regression test for defect D1, see [qa-evidence.md](qa-evidence.md)); the reconciler finds a lost charge by reference and expires after the deadline; amount or currency mismatches finalize ERROR.
- **HTTP contract**: problem+json shape and status per error kind, validation errors per field, rate-limit 429 with `Retry-After`, origin-verify 403, security headers on every response.

Frontend:

- **Refresh at every step** restores the right screen and data; a reload in the middle of the payment recovers the transaction by idempotency key or retries safely.
- **Card data**: PAN and CVC never reach the store, storage or our API; validation messages per field; brand logos.
- **Status**: polling until final, auto-return to the catalog with the stock refetched, `DEMO_OFFLINE` and rate-limit messages.

## End-to-end smoke (Playwright)

[`frontend/playwright.config.ts`](../frontend/playwright.config.ts) builds the production bundle and serves it with `vite preview` under the production CSP from [`security-headers.json`](../frontend/security-headers.json). [`e2e/fake-backend.ts`](../frontend/e2e/fake-backend.ts) is a stateful fake of our API and of the gateway behind `page.route`, so stock actually drops after a purchase. Projects: iPhone SE (WebKit), Pixel 7 (Chromium), desktop Chrome, Firefox and Safari. Locale `es-CO`, timezone `America/Bogota`.

Scenarios in [`e2e/checkout.e2e.ts`](../frontend/e2e/checkout.e2e.ts):

1. Buys two units and sees the stock drop when back in the store.
2. Keeps the summary after a reload and reports a declined payment.
3. Does not sell a sold-out product.

Every scenario fails on any console error or uncaught exception (a CSP violation surfaces as a console error), and the purchase scenario asserts that no request body sent to our API contains the card number or a CVC.

## Running the tests

```bash
cd backend && npm run test:cov     # unit + HTTP e2e with coverage
cd frontend && npm run test:cov    # unit + integration with coverage
cd frontend && npm run test:e2e    # Playwright (first time: npx playwright install)
npm run prepush                    # from the root: everything the pre-push hook runs
```
