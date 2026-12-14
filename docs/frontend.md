# Frontend

The SPA in [`frontend/`](../frontend) is a mobile-first checkout written with React 19, React Router 7 (library mode), Redux Toolkit 2 with RTK Query, CSS Modules and Vite 8. It is a static bundle served by CloudFront from a private S3 bucket. The API lives under the same origin (`/api/*`), so there is no CORS. The UI text is in Spanish (`<html lang="es-CO">`). Every number below comes from the code, and the links point to the files that hold it.

Related documents: [architecture](architecture.md), [payment flow](payment-flow.md), [backend](backend.md), [security](security.md), [testing](testing.md), [infrastructure](infrastructure.md), [CI/CD](cicd.md), [decisions](decisions.md).

## Stack

| Concern           | Choice                                                                    | Where                                                                                  |
| ----------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| UI                | React 19.3 + `react-dom` (`StrictMode`, `createRoot`)                     | [main.tsx](../frontend/src/app/main.tsx)                                               |
| Routing           | `react-router` 7 with `createBrowserRouter` (no framework mode)           | [router.tsx](../frontend/src/app/router.tsx)                                           |
| State             | Redux Toolkit 2.16: one slice, thunks, listener middleware                | [application/checkout](../frontend/src/application/checkout)                           |
| Server state      | RTK Query (`createApi` + `injectEndpoints`)                               | [infrastructure/api](../frontend/src/infrastructure/api)                               |
| Card encryption   | `jose` 6 (`CompactEncrypt`, `importSPKI`), dynamic import                 | [card-tokenizer.ts](../frontend/src/infrastructure/gateway/card-tokenizer.ts)          |
| Styles            | CSS Modules, design tokens, modern CSS (`light-dark()`, subgrid, nesting) | [styles/](../frontend/src/styles)                                                      |
| Font              | Figtree variable, self-hosted through `@fontsource-variable/figtree`      | [globals.css](../frontend/src/styles/globals.css)                                      |
| Build             | Vite 8 + `@vitejs/plugin-react`, `tsc -b` before `vite build`             | [vite.config.ts](../frontend/vite.config.ts), [package.json](../frontend/package.json) |
| Unit/integration  | Jest 30 + SWC + Testing Library (Jest is required by the brief)           | [jest.config.js](../frontend/jest.config.js)                                           |
| E2E               | Playwright 1.66, 5 device projects, stateful fake backend                 | [playwright.config.ts](../frontend/playwright.config.ts), [e2e/](../frontend/e2e)      |
| Runtime / tooling | Node 24 and npm 11 enforced with `devEngines` (`onFail: "error"`), Volta  | [package.json](../frontend/package.json)                                               |

## Folder structure and layering

```text
frontend/
├── index.html                 shell: color-scheme meta, theme-init.js, entry module
├── public/                    favicon, theme-init.js, product SVG illustrations
├── security-headers.json      single source of the SPA's CSP and Permissions-Policy
├── e2e/                       Playwright smoke tests and the fake API/gateway
├── test/                      Jest environment, setup, render helpers, fixtures
└── src/
    ├── app/                   composition root: store, router, App, main
    ├── domain/                pure TypeScript rules: card, catalog, checkout, money
    ├── application/           Redux slice, thunks, persistence, typed hooks, theme logic
    ├── infrastructure/        RTK Query API, card tokenizer (JWE), safe storage, env
    ├── presentation/          pages, business components (molecules, organisms, templates), copy
    ├── shared/ui/             generic design system (atoms, molecules, organisms)
    └── styles/                tokens, reset, globals
```

| Layer             | Contents                                                                                                                                                                        | May import                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `domain/`         | Luhn, brand detection, expiry, checkout validation, Colombian regions and document types, product stock rules, money formatting, transaction types. No React, no Redux, no I/O. | nothing outside `domain/`    |
| `shared/ui/`      | Business-agnostic components (Button, TextField, Dialog...).                                                                                                                    | nothing from the app layers  |
| `infrastructure/` | Adapters: RTK Query endpoints, card tokenizer, `safe-storage`, `env`.                                                                                                           | `domain/`                    |
| `application/`    | Checkout slice, thunks, persistence listener, typed hooks, color-scheme logic.                                                                                                  | `domain/`, `infrastructure/` |
| `presentation/`   | Pages and business components.                                                                                                                                                  | everything except `app/`     |
| `app/`            | Composition root: builds the store (with the real adapters) and the router.                                                                                                     | everything                   |

### How the direction is enforced

[eslint.config.js](../frontend/eslint.config.js) declares `layerZones` for `import-x/no-restricted-paths`. Every zone has a message that explains the rule:

| Target                                | Forbidden sources                                                | Message                                                                       |
| ------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `src/domain`                          | `app`, `application`, `infrastructure`, `presentation`, `shared` | The domain is pure TypeScript: no state, I/O or UI.                           |
| `src/shared/ui`                       | `app`, `application`, `infrastructure`, `presentation`, `domain` | The design system knows nothing about the business or the store.              |
| `src/infrastructure`                  | `app`, `application`, `presentation`, `shared/ui`                | Adapters only depend on the domain.                                           |
| `src/application`                     | `app`, `presentation`, `shared/ui`                               | State and use cases never depend on the UI or the composition root.           |
| `src/presentation`                    | `app`                                                            | The UI reaches the store through application hooks, not the composition root. |
| `src/application`, `src/presentation` | `infrastructure/gateway`                                         | Depend on the CardTokenizer port (domain); src/app wires the gateway adapter. |

The rule is switched off only for `*.spec.*`, `test/**` and `e2e/**`, because integration tests compose the whole app (store and router) the way the composition root does. Paths resolve through `eslint-import-resolver-typescript` against `tsconfig.app.json`, so the `@/` alias is checked too.

Pragmatic note: this is Clean Architecture adapted to a Redux app, not a strict ports-and-adapters setup. `application/` imports RTK Query endpoints from `infrastructure/api` directly, because RTK Query is itself Redux state (its reducer is combined into the root reducer in [root-reducer.ts](../frontend/src/application/root-reducer.ts)). The one adapter with real behavior to swap, the card tokenizer, is a proper port: `CardTokenizer`, `CardInput`, `CardField` and `TokenizationError` live in the domain ([domain/card/card-tokenizer.ts](../frontend/src/domain/card/card-tokenizer.ts)), `GatewayCardTokenizer` implements it in `infrastructure/gateway`, and only the composition root ([store.ts](../frontend/src/app/store.ts)) picks the adapter and injects it into the thunks through `extraArgument`. The last ESLint zone makes `application/` and `presentation/` unable to import the gateway adapter, and tests replace it with a fake ([test/render.tsx](../frontend/test/render.tsx)). The idempotency-key generator (`crypto.randomUUID()`) and the clock (`today`) are injected the same way. The `Problem` contract (RFC 9457 body) is also a domain type ([domain/problem/problem.ts](../frontend/src/domain/problem/problem.ts)), shared by the adapter that produces it and the use cases and screens that read it.

### Atomic Design: `shared/ui` versus `presentation/components`

- [`shared/ui/`](../frontend/src/shared/ui) is the generic design system. Atoms: `Badge`, `Button`, `Icon` (inline SVG paths), `Spinner`, `VisuallyHidden`. Molecules: `Alert`, `CheckboxField`, `QuantityStepper`, `SelectField`, `StatusMessage`, `TextField` (fields share [field.module.css](../frontend/src/shared/ui/molecules/field.module.css)). Organism: `Dialog`. None of them knows about products, cards or Redux, and ESLint guarantees it.
- [`presentation/components/`](../frontend/src/presentation/components) holds business components, also organised by Atomic Design. Molecules: `BrandMark`, `CardBrandLogo`, `ThemeToggle`. Organisms: `CheckoutDetailsForm`, `PaymentSummary`, `ProductCard`, `ProductGrid` (+ `ProductGridSkeleton`), `TransactionResult`. Template: `StoreLayout`.
- [`presentation/pages/`](../frontend/src/presentation/pages) are route components: they read the store, call thunks and queries, and pass plain props to organisms. Organisms stay presentational (props in, callbacks out), which keeps them testable without a store.
- Customer-facing copy for payment errors and final statuses lives in [presentation/checkout/messages.ts](../frontend/src/presentation/checkout/messages.ts).

Every component folder has `Component.tsx`, `Component.module.css`, an `index.ts` barrel and usually a `Component.spec.tsx`.

## State management

### Store

[store.ts](../frontend/src/app/store.ts) builds the store with `configureStore`:

- Reducer: `combineSlices(baseApi, checkoutSlice)` ([root-reducer.ts](../frontend/src/application/root-reducer.ts)), so the state is `{ api, checkout }`.
- `preloadedState.checkout` comes from `loadCheckout()`: a refresh resumes the checkout from storage (see [refresh resilience](#refresh-resilience)).
- Thunk `extraArgument`: `{ cardTokenizer, newIdempotencyKey, today }`, overridable per store (`StoreOptions.extra`).
- Middleware: `checkoutPersistence.middleware` is **prepended** (it runs before the thunk middleware and before RTK Query's), and `baseApi.middleware` is appended. `setupListeners(store.dispatch)` is wired, but no endpoint opts into `refetchOnFocus` or `refetchOnReconnect`.
- [App.tsx](../frontend/src/app/App.tsx) creates the store and the router once (`useState` initialisers) and mounts `SessionBootstrap`, which calls `POST /sessions` on start to get the anonymous rate-limit cookie. A failure is ignored on purpose: the API falls back to the IP.
- The UI only uses the typed hooks `useAppDispatch` / `useAppSelector` from [application/hooks.ts](../frontend/src/application/hooks.ts).

### The checkout slice

[checkout.slice.ts](../frontend/src/application/checkout/checkout.slice.ts) models the flow as actions (Flux). State:

| Field            | Meaning                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `productId`      | Product being bought (`null` = no checkout)                                                      |
| `quantity`       | Units chosen on the product page                                                                 |
| `customer`       | Email, full name, phone, document type and number (normalised)                                   |
| `customerId`     | Id returned by `POST /customers`                                                                 |
| `delivery`       | Address line, city, region, postal code                                                          |
| `card`           | `SavedCard`: gateway token, brand, last four, holder, expiry, installments. Never number or CVC. |
| `idempotencyKey` | Key of the current payment attempt                                                               |
| `transactionId`  | Id of the registered transaction                                                                 |
| `submission`     | `'idle' \| 'submitting' \| 'submitted'`                                                          |

| Action                    | Effect                                                                                                                           |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `checkoutStarted`         | Sets product and quantity. Keeps customer and delivery for convenience, clears the attempt (card, key, transaction, submission). |
| `detailsSaved`            | Stores customer, `customerId`, delivery and card, and clears any previous attempt.                                               |
| `paymentRequested`        | Stores the idempotency key and sets `submission: 'submitting'`.                                                                  |
| `paymentRegistered`       | Stores `transactionId` and sets `submission: 'submitted'`.                                                                       |
| `paymentInterrupted`      | `submission: 'idle'`, **keeps the key** (the request did not get through: retrying is safe).                                     |
| `paymentAttemptDiscarded` | Drops the key, `submission: 'idle'` (the API refused this attempt: the next one is new).                                         |
| `cardDiscarded`           | Drops card, key, transaction and submission (after a decline the token cannot be reused).                                        |
| `checkoutReset`           | Back to the initial state.                                                                                                       |

Selectors are declared on the slice (`selectCheckout`, `selectCheckoutProductId`, `selectCheckoutQuantity`, `selectIsReadyForSummary`). `selectIsReadyForSummary` is true when `productId`, `customerId`, `delivery` and `card` are all set.

### Thunks

[checkout.thunks.ts](../frontend/src/application/checkout/checkout.thunks.ts) holds the three use cases:

- **`submitCheckoutDetails`** (step 2 to 3): runs `validateCheckoutDetails` with the injected `today()`, and rejects with `fieldErrors` before any request if something is invalid. If the state still holds an idempotency key (a previous attempt that may have reached the API, for example a tab closed mid-payment), it runs `recoverPayment` first and only continues on a confirmed 404: a found transaction rejects with its `transactionId` (the page then goes to that transaction's status instead of paying again), and an unknown answer rejects with "No pudimos confirmar si tu pago anterior se registró". It then normalises the customer (email trimmed and lowercased, phone without spaces, dashes, parentheses or a `+57` prefix, document number without dots, spaces or dashes and uppercased), and calls `POST /customers` and the card tokenizer **in parallel** (`Promise.all`). On success it dispatches `detailsSaved` with the token only: the card number and CVC do not leave the thunk. A `TokenizationError` with a `field` becomes a field error on that card field; without one it becomes a form-level message. `INVALID_CUSTOMER` and any other API error become a form-level message. The RTK Query mutation is `reset()` in `finally`, so customer data does not linger in the `api` slice.
- **`payCheckout`** (step 3 to 4): see [the idempotency-key lifecycle](#idempotency-key-lifecycle).
- **`recoverPayment`**: looks the attempt up with `GET /transactions` and the `Idempotency-Key` header (`forceRefetch: true`, then `unsubscribe()`). Found: `paymentRegistered`. Any failure: `paymentInterrupted` (the key is kept and the Pay button is usable again); a 404 resolves with `null`, any other error rejects so the caller can say the outcome is unknown.

Thunks call RTK Query through `dispatch(endpoint.initiate(...))` and `unwrap()`, so the server state and the flow state go through one store.

### RTK Query API

[base-api.ts](../frontend/src/infrastructure/api/base-api.ts) creates one API slice (`reducerPath: 'api'`, `fetchBaseQuery` with `baseUrl: env.apiBaseUrl`, `credentials: 'same-origin'` for the session cookie, `tagTypes: ['Product']`). Features inject their endpoints from their own files:

| Endpoint               | Request                                         | Notes                                                                                                       | File                                                                  |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `startSession`         | `POST /sessions`                                | Anonymous session cookie for rate limiting                                                                  | [session.api.ts](../frontend/src/infrastructure/api/session.api.ts)   |
| `getProducts`          | `GET /products`                                 | `providesTags`: `{Product, 'LIST'}` plus one `{Product, id}` per item                                       | [catalog.api.ts](../frontend/src/infrastructure/api/catalog.api.ts)   |
| `getQuote`             | `GET /checkout/quote?productId&quantity`        | Server-side amounts for the summary                                                                         | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |
| `getAcceptanceTokens`  | `GET /payment-gateway/acceptance-tokens`        | `keepUnusedDataFor: 0`; the summary page also sets `refetchOnMountOrArgChange: true`: tokens are single-use | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |
| `registerCustomer`     | `POST /customers`                               | Mutation                                                                                                    | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |
| `createTransaction`    | `POST /transactions` + `Idempotency-Key` header | Mutation                                                                                                    | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |
| `getTransaction`       | `GET /transactions/:id`                         | Polled by the status page                                                                                   | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |
| `findTransactionByKey` | `GET /transactions` + `Idempotency-Key` header  | The key goes in a header, never the query string, so it does not end up in access logs                      | [checkout.api.ts](../frontend/src/infrastructure/api/checkout.api.ts) |

The tokenization key (`GET /payment-gateway/tokenization-key`) is not an RTK Query endpoint: the tokenizer fetches it itself (see [card handling](#card-handling)).

**Stock invalidation.** The catalog is cached by RTK Query and shared by every page (the checkout routes render the catalog underneath). A purchase changes stock on the server, so the status page dispatches `baseApi.util.invalidateTags([{ type: 'Product', id: 'LIST' }])` when the user goes back to the store or retries with another card ([TransactionStatusPage.tsx](../frontend/src/presentation/pages/TransactionStatusPage/TransactionStatusPage.tsx)). The catalog refetches and the new stock shows. The E2E test checks it (25 units, buy 2, see 23). Invalidation is manual rather than an `invalidatesTags` on `createTransaction`, because stock only changes once the payment is final, not when the transaction is created. `ProductCard` also re-clamps the chosen quantity on every render (`clampQuantity`), so a refetch that lowers stock never leaves an impossible quantity selected.

### Why RTK Query rather than TanStack Query

Redux is mandatory in the brief. With Redux already in the bundle, RTK Query adds caching, request deduplication, polling and tag invalidation without a second state library. Server state lives in the same store as the flow state (one source of truth, one DevTools timeline), and thunks can call endpoints through `dispatch(initiate())` and read their results from `getState()`. TanStack Query would bring a second cache with its own provider and devtools, and the thunks would need a bridge to it. The trade-off is that RTK Query is more verbose for mutations, which is acceptable for eight endpoints.

## The five steps

```mermaid
flowchart LR
  A["1 Catalog<br/>/"] -->|checkoutStarted| B["2 Details<br/>/checkout/:productId/details<br/>(modal dialog)"]
  B -->|submitCheckoutDetails| C["3 Summary<br/>/checkout/:productId/summary<br/>(bottom sheet)"]
  C -->|payCheckout| D["4 Status<br/>/checkout/status/:transactionId"]
  D -->|"approved: 10 s countdown<br/>or 'Volver a la tienda'"| A
  D -->|"declined/error: 'Intentar con otra tarjeta'"| B
```

Routes are declared in [router.tsx](../frontend/src/app/router.tsx) under the `StoreLayout` template (sticky header with the brand mark and the theme toggle, `<main>`, footer). Only the catalog is part of the entry chunk: the details, summary, status and not-found routes use the router's `lazy` (one chunk each, fetched when the customer starts paying or opens that URL). `hydrateFallbackElement: <StoreLayout />` shows the page frame instead of a blank screen while a directly opened checkout URL loads its chunk. A `*` route renders `NotFoundPage`.

| Step | Route                             | Page / main components                                                                                                                                             | Calls                                                                                                                                  | Guard / redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | `/`                               | [CatalogPage](../frontend/src/presentation/pages/CatalogPage/CatalogPage.tsx) → `ProductGrid` → `ProductCard`                                                      | `GET /products`                                                                                                                        | None. "Pagar con tarjeta de crédito" dispatches `checkoutStarted({productId, quantity})` and navigates to step 2.                                                                                                                                                                                                                                                                                                                                                  |
| 2    | `/checkout/:productId/details`    | [CheckoutDetailsPage](../frontend/src/presentation/pages/CheckoutDetailsPage/CheckoutDetailsPage.tsx): `CatalogPage` + `Dialog` (modal) + `CheckoutDetailsForm`    | `POST /customers`, `GET /payment-gateway/tokenization-key`, card tokenization at the gateway, `GET /transactions` (leftover key check) | Once the catalog has loaded, an id that is not in it renders `NotFoundPage`. If the product is known (or the catalog failed, so the API judges the id later) and the stored checkout is for another product (deep link, or a refresh after switching), it dispatches `checkoutStarted({productId, quantity: 1})`. If a leftover attempt turns out to be registered, it navigates to that transaction's status (`replace`). Closing (button or Escape) goes to `/`. |
| 3    | `/checkout/:productId/summary`    | [CheckoutSummaryPage](../frontend/src/presentation/pages/CheckoutSummaryPage/CheckoutSummaryPage.tsx): `CatalogPage` + `Dialog variant="sheet"` + `PaymentSummary` | `GET /checkout/quote`, `GET /payment-gateway/acceptance-tokens`, `POST /transactions`, `GET /transactions` (recovery)                  | `transactionId` set → `<Navigate replace>` to step 4. An interrupted payment (`submission === 'submitting'` with a key) without session data → sheet with a "Verificando tu pago" spinner while recovery runs. Otherwise not ready (`selectIsReadyForSummary` false, or another product) → step 2 of the stored product, or `/` if there is none.                                                                                                                  |
| 4    | `/checkout/status/:transactionId` | [TransactionStatusPage](../frontend/src/presentation/pages/TransactionStatusPage/TransactionStatusPage.tsx) → `TransactionResult`                                  | `GET /transactions/:id` (polling), `GET /products`                                                                                     | None: the transaction id in the URL is enough, so the page also works after a refresh or from a bookmark.                                                                                                                                                                                                                                                                                                                                                          |
| 5    | back to `/`                       | `CatalogPage`                                                                                                                                                      | `GET /products` (invalidated)                                                                                                          | `checkoutReset` clears the checkout and both storages first.                                                                                                                                                                                                                                                                                                                                                                                                       |

Notes per step:

- **Step 1.** `QuantityStepper` limits quantity to `1..min(availableUnits, 5)` (`MAX_UNITS_PER_ORDER = 5` in [product.ts](../frontend/src/domain/catalog/product.ts)). Badges: "Agotado" (0 units), warning tone when `availableUnits <= 3`, success otherwise. A sold-out product shows a disabled "Sin unidades disponibles" button.
- **Step 2.** The form has three `<fieldset>`s (personal data, delivery, credit card) plus installments (`1, 2, 3, 4, 5, 6, 9, 12, 18, 24, 36`). It uses `noValidate`: validation is the domain's, not the browser's. After a failed submit, the first invalid field receives focus. Errors belong to the last submit: once the user edits a field, its stale message is hidden (`edited` state keyed by the `errors` object identity) until the next submit.
- **Step 3.** `PaymentSummary` shows the server quote (product × quantity, base fee, delivery fee, total), the delivery address, the card (brand logo, last four, installments) and two mandatory checkboxes (gateway terms, personal-data processing) with links to the gateway's documents. "Pagar" is enabled only when the acceptance tokens arrived and both boxes are checked. `expectedTotalInCents` from the quote is sent with the payment, so the API can refuse with `QUOTE_CHANGED` if the price moved. "Editar datos o tarjeta" goes back to step 2; it is disabled while paying, because leaving would drop the attempt the request is still using. While paying, the `Button` atom shows a spinner, sets `aria-busy` and is disabled (`disabled || loading`), so a second click cannot start a parallel request; the persisted key covers retries and refreshes.
- **Step 4.** See [status page](#status-page-polling-and-return-to-the-catalog).

## Refresh resilience

Goal: a reload on any step resumes it, a reload in the middle of a payment never charges twice, and personal data does not outlive the tab.

### What is stored where

[checkout.persistence.ts](../frontend/src/application/checkout/checkout.persistence.ts) splits the slice in two:

| Storage          | Key                    | Fields                                                                   | TTL                         | Why                                                                                                                                          |
| ---------------- | ---------------------- | ------------------------------------------------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `localStorage`   | `checkout:progress:v1` | `productId`, `quantity`, `idempotencyKey`, `transactionId`, `submission` | `PROGRESS_TTL_MS` = 30 min  | Survives closing the tab for a while and is shared by tabs, so a reopened or duplicated tab sees the same payment attempt. No personal data. |
| `sessionStorage` | `checkout:details:v1`  | `customer`, `customerId`, `delivery`, `card` (token + display data)      | `SENSITIVE_TTL_MS` = 15 min | Personal data and the card token stay in this tab and disappear with it.                                                                     |
| `localStorage`   | `color-scheme`         | `'light'` or `'dark'` (absent = follow the system)                       | none                        | Theme override (see [theming](#theming-light-dark-and-the-toggle)).                                                                          |

Card number, expiry digits typed by the user and CVC are never stored anywhere: they only exist in `CheckoutDetailsForm`'s local state and inside the `submitCheckoutDetails` call. The E2E suite reads both storages after a reload and asserts the card number is absent ([checkout.e2e.ts](../frontend/e2e/checkout.e2e.ts)).

Mechanics:

- **Writes.** [checkout.listener.ts](../frontend/src/application/checkout/checkout.listener.ts) uses `createListenerMiddleware` with `isAnyOf(...Object.values(checkoutSlice.actions))`: after **every** checkout action it saves the whole slice. The effect is synchronous and the middleware is prepended, so the state is on disk before the next line of the thunk runs (this is what makes "persist the key before the POST" hold).
- **Envelope.** Each entry is `{ savedAt, data }`. `savedAt` is rewritten on every save, so the TTL is measured from the last action, not from the start.
- **Reads** (`loadCheckout`, called once by `makeStore`). An entry is discarded and deleted when it is not valid JSON, `savedAt` is not a number, it is older than its TTL, or `data` is empty. Progress without a string `productId` means no checkout. The result is `{ ...initialCheckoutState, ...progress, ...sensitive }`, so a missing or expired sensitive entry simply leaves those fields `null`.
- **Versioning.** The schema version is in the key (`:v1`). A shape change bumps the key and old entries are ignored. There is no field-by-field schema validation of the payload: the stored data is only ever written by the same bundle.
- **Clearing.** When `productId` is `null` (after `checkoutReset`) both keys are removed.
- **Failure-tolerant storage.** All access goes through [safe-storage.ts](../frontend/src/infrastructure/storage/safe-storage.ts): `readItem` / `writeItem` catch exceptions (private mode, blocked site data, quota), so a storage failure only loses the convenience; the in-memory state still works for the visit.

### Idempotency-key lifecycle

```mermaid
sequenceDiagram
  participant UI as Summary page
  participant T as payCheckout thunk
  participant S as Store + listener
  participant LS as localStorage
  participant API as Our API
  UI->>T: Pay (consents, expectedTotalInCents)
  T->>T: key = state key ?? key persisted by another tab ?? crypto.randomUUID()
  T->>S: paymentRequested({ key }) (submission = submitting)
  S->>LS: save progress (key on disk)
  T->>API: POST /transactions, Idempotency-Key: key
  alt 201
    T->>S: paymentRegistered({ transactionId })
  else REQUEST_IN_PROGRESS or IDEMPOTENCY_KEY_REUSED
    T->>API: GET /transactions, Idempotency-Key: key
    API-->>T: transaction found, continue with it
  else network or other error
    T->>S: paymentInterrupted (key kept)
  else QUOTE_CHANGED, OUT_OF_STOCK, PRODUCT_NOT_FOUND
    T->>S: paymentAttemptDiscarded (key dropped)
  end
```

| Moment                                          | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Created                                         | In `payCheckout`, only if the state has none. First it looks at the persisted progress (`keyFromAnotherTab`): if `localStorage` holds an unfinished attempt (`transactionId` null) for the same product and quantity, this tab joins it and reuses that key. Otherwise `extra.newIdempotencyKey()`, which is `crypto.randomUUID()` in production ([store.ts](../frontend/src/app/store.ts)). One key per payment attempt, not per click.                                                                                                                                                                                                             |
| Persisted                                       | `paymentRequested` is dispatched **before** `createTransaction.initiate`. The listener writes it to `localStorage` synchronously. A double click, a retry or a refresh after this point reuses the same key.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sent                                            | As the `Idempotency-Key` header of `POST /transactions`. The API returns the same transaction for the same key (see [payment-flow.md](payment-flow.md) and [backend.md](backend.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Success                                         | `paymentRegistered` stores `transactionId`; the page navigates to step 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `REQUEST_IN_PROGRESS`, `IDEMPOTENCY_KEY_REUSED` | In progress: the first request with that key is still running. Reused: the key was already used with another body (for example a fresh consent token after a retry, or a key joined from another tab), so a payment may exist under it. Either way the thunk runs `recoverPayment` and, if the lookup finds the transaction, continues with it instead of failing or paying again.                                                                                                                                                                                                                                                                   |
| Kept (retry is safe)                            | Network failures and any error not listed below: `paymentInterrupted` keeps the key, so the next click repeats the same request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Discarded                                       | `QUOTE_CHANGED`, `OUT_OF_STOCK`, `PRODUCT_NOT_FOUND` (`DISCARDING_CODES`): repeating the very same request makes no sense, so `paymentAttemptDiscarded` drops the key and the next click is a new attempt. Also dropped by `checkoutStarted`, `cardDiscarded` and `checkoutReset`, and by `detailsSaved`, which `submitCheckoutDetails` only reaches after a leftover key was confirmed unregistered (404).                                                                                                                                                                                                                                          |
| Recovery after refresh                          | Whenever the restored state has `submission === 'submitting'` and a key, the summary page dispatches `recoverPayment` once on arrival, even when the tab's session data is gone (the key lives in `localStorage`; meanwhile a "Verificando tu pago" spinner is shown): found → `paymentRegistered` and redirect to step 4; `404` → `paymentInterrupted` (the POST never arrived, so paying again with the same key is safe); any other error → `paymentInterrupted` too, with the message "No pudimos confirmar si tu pago se registró. Puedes intentarlo de nuevo: no se te cobrará dos veces." A retry reuses the key, so the API deduplicates it. |

### Per-step recovery

| Step refreshed | Restored from                                                                                 | Result                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Catalog      | Nothing needed                                                                                | Products are fetched again. A stored checkout does not change the page.                                                                                                                                                                                                                                                                                                                                                                        |
| 2 Details      | Progress (`localStorage`), and customer/delivery if they were saved before (`sessionStorage`) | Same product and quantity. Personal and delivery fields are prefilled only if details had already been submitted once (for example when coming back with "Editar"), and holder and installments come from the saved card. Values typed but not submitted are lost, and card number, expiry and CVC are always typed again. A leftover key is checked before new details are saved.                                                             |
| 3 Summary      | Progress + sensitive data                                                                     | If a payment was in flight: recovery runs first, with or without session data, and a registered transaction redirects to step 4. If a transaction exists: redirect to step 4. Otherwise, within 15 minutes of the last action, the summary is shown again with a fresh quote and fresh acceptance tokens, and the consent boxes must be checked again (local state); if the sensitive entry expired or the tab was closed, redirect to step 2. |
| 4 Status       | The transaction id in the URL                                                                 | Polling restarts (backoff and countdown start over). The stored checkout still holds the `transactionId`, so opening the summary URL redirects here.                                                                                                                                                                                                                                                                                           |
| 5 Back         | n/a                                                                                           | `checkoutReset` already removed both storage keys.                                                                                                                                                                                                                                                                                                                                                                                             |

The flow is covered by [checkout.persistence.spec.ts](../frontend/src/application/checkout/checkout.persistence.spec.ts), [checkout.thunks.spec.ts](../frontend/src/application/checkout/checkout.thunks.spec.ts) ("persists a new idempotency key before paying", "keeps the key after a network failure", "follows the first request when the API says it is still in progress", "allows a safe retry when the payment never reached the API"), [checkout-flow.spec.tsx](../frontend/src/presentation/pages/checkout-flow.spec.tsx) ("recovers a payment interrupted by a refresh") and the E2E test "keeps the summary after a reload and reports a declined payment".

## Card handling

### Validation rules

All rules are pure functions in `domain/`, run by `validateCheckoutDetails` ([checkout-details.ts](../frontend/src/domain/checkout/checkout-details.ts)) before anything is sent. Its doc comment states they mirror the API's rules. Messages are written for the customer in Spanish.

| Field            | Rule                                                                                                                                                                           | Source                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Card number      | Brand must be detected, length valid for the brand (Visa 13, 16 or 19; Mastercard 16), and Luhn checksum must pass                                                             | [card-number.ts](../frontend/src/domain/card/card-number.ts)               |
| Brand detection  | Visa: starts with `4`. Mastercard: first two digits `51`..`55`, or first four `2221`..`2720` (checked once 4 digits exist). Anything else: unsupported                         | [card-number.ts](../frontend/src/domain/card/card-number.ts)               |
| Input formatting | Digits only, grouped in fours, capped at the brand's maximum (16 for Mastercard, 19 otherwise); `maxLength` = max digits + 4 for the spaces                                    | [card-number.ts](../frontend/src/domain/card/card-number.ts)               |
| Expiry           | Mask `MMYY` → `MM/YY`; month `01`..`12`; valid through the last day of the month (`today < first day of the next month`); at most 15 years ahead (rejects typos like `12/99`)  | [card-expiry.ts](../frontend/src/domain/card/card-expiry.ts)               |
| CVC              | Exactly 3 digits (non-digits are stripped while typing)                                                                                                                        | [card-expiry.ts](../frontend/src/domain/card/card-expiry.ts)               |
| Card holder      | At least 3 characters after trim                                                                                                                                               | [checkout-details.ts](../frontend/src/domain/checkout/checkout-details.ts) |
| Email            | `^[^\s@]+@[^\s@]+\.[^\s@]{2,}$`                                                                                                                                                | same                                                                       |
| Full name        | At least two words of Unicode letters (`\p{L}`), allowing `'`, `.` and `-` inside words                                                                                        | same                                                                       |
| Phone            | Colombian mobile: after removing spaces, `()`, `-` and a leading `+57`/`57`, must match `^3\d{9}$`                                                                             | same                                                                       |
| Document         | `CC` 6 to 10 digits; `CE` 6 to 12 alphanumeric; `NIT` 9 to 10 digits; `PP` 6 to 12 alphanumeric; `TI` 10 to 11 digits (after removing dots, spaces and dashes and uppercasing) | same, types in [colombia.ts](../frontend/src/domain/checkout/colombia.ts)  |
| Address / city   | At least 5 / 2 characters                                                                                                                                                      | same                                                                       |
| Region           | One of the 32 departments plus Bogotá D.C. (`REGIONS`)                                                                                                                         | [colombia.ts](../frontend/src/domain/checkout/colombia.ts)                 |
| Postal code      | Optional; if present, exactly 6 digits                                                                                                                                         | [checkout-details.ts](../frontend/src/domain/checkout/checkout-details.ts) |

As the user types, the detected brand shows its logo inside the card field (`CardBrandLogo`, inline SVG, no image request).

### Browser-side tokenization with JWE

[card-tokenizer.ts](../frontend/src/infrastructure/gateway/card-tokenizer.ts) implements the `CardTokenizer` port with `GatewayCardTokenizer`. It implements the domain port from [domain/card/card-tokenizer.ts](../frontend/src/domain/card/card-tokenizer.ts). `jose` is loaded with a dynamic `import()`, so the encryption library is a separate chunk (22.26 kB, 8.01 kB gzip) fetched only when a card is submitted.

1. Builds the gateway payload `{ number, cvc, exp_month, exp_year, card_holder }` (number as digits only).
2. Gets the gateway's RSA public key from **our API** (`GET {apiBaseUrl}/payment-gateway/tokenization-key`). The gateway does not let browsers read that key (no CORS), so the backend relays it. The tokenizer caches the key promise for the page's lifetime and forgets it on failure, so the next card retries.
3. `normalizePem` rebuilds the PEM (the gateway sends it on one line with spaces) and `importSPKI(pem, 'RSA-OAEP-256')` imports it.
4. Encrypts the payload with `jose`'s `CompactEncrypt`, protected header `{ alg: 'RSA-OAEP-256', enc: 'A256GCM' }`, and sends `{ payload: <compact JWE> }`.
5. `POST {gatewayUrl}/tokens/cards` **directly to the payment gateway**, with `Authorization: Bearer <public key>`. The public key comes from `VITE_PAYMENT_GATEWAY_PUBLIC_KEY` ([env.ts](../frontend/src/infrastructure/config/env.ts)); it can only create tokens, so it is safe in the bundle.
6. Validates the answer: a token id must exist and the brand the gateway reports must match the brand detected locally, otherwise a generic `TokenizationError` on `cardNumber`. Returns `{ token, brand, lastFour }`.

Fallback: if the key cannot be obtained or the encryption fails, the tokenizer sends the plain payload over HTTPS to the gateway (`this.encrypt(plain).catch(() => plain)`). The card still goes only to the gateway in that case, never to our API. This is a deliberate availability choice, documented in the class comment and tested ("falls back to the plain body when the key is unavailable, and retries the key next time" in [card-tokenizer.spec.ts](../frontend/src/infrastructure/gateway/card-tokenizer.spec.ts)).

Errors: the gateway's validation messages are **not** shown, since they are not written for our customers. `errorFrom` maps known keys to our own Spanish messages and the form field they belong to (`number` → `cardNumber`, `cvc` → `cardCvc`, `exp_month`/`exp_year` → `cardExpiry`, `card_holder` → `cardHolder`). A brand mismatch is a generic error on `cardNumber`; unknown errors are a generic form-level message, and a network failure is a form-level "revisa tu conexión" message. All of them are `TokenizationError` with an optional `field` ([domain/card/card-tokenizer.ts](../frontend/src/domain/card/card-tokenizer.ts)).

### Guarantee: PAN and CVC never reach our API

- `submitCheckoutDetails` passes number and CVC only to `cardTokenizer.tokenize` and keeps only `{ token, brand, lastFour }` plus holder, expiry and installments (`SavedCard`).
- `POST /transactions` carries `payment: { cardToken, brand, lastFour, installments }` ([checkout.thunks.ts](../frontend/src/application/checkout/checkout.thunks.ts)).
- Nothing card-sensitive is persisted ([refresh resilience](#what-is-stored-where)).
- The E2E fake backend records every request body sent to `/api/v1/**` (`apiBodies`) and decrypts what the fake gateway receives (`tokenizedCards`). The purchase test asserts `tokenizedCards` equals the test card, that no API body contains the card number and that none contains `"cvc"`. The fake gateway rejects plain (non-JWE) payloads with `422`, so the E2E also proves the bundle encrypts when the key is available ([fake-backend.ts](../frontend/e2e/fake-backend.ts), [checkout.e2e.ts](../frontend/e2e/checkout.e2e.ts)).

More on PCI scope and the backend side in [security.md](security.md) and [payment-flow.md](payment-flow.md).

## Status page, polling and return to the catalog

[TransactionStatusPage.tsx](../frontend/src/presentation/pages/TransactionStatusPage/TransactionStatusPage.tsx):

| Behavior          | Value from code                                                                                                                                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Polling interval  | Stepped backoff by elapsed time: under 6 s every 1.5 s, under 20 s every 3 s, then every 5 s (`pollInterval`)                                                                                                                                                                                     |
| Stop condition    | `getTransaction.useQueryState` reads the cached result without an extra request; polling (and the elapsed clock) stop once the status is final (anything but `PENDING`) or the lookup failed with no data to show (for example a 404)                                                             |
| Background tabs   | `skipPollingIfUnfocused: false`: the result keeps updating while the tab is in the background                                                                                                                                                                                                     |
| Elapsed clock     | 1 s interval from mount while polling                                                                                                                                                                                                                                                             |
| Slow notice       | After `SLOW_AFTER_MS` = 45 s still `PENDING`, the description changes to "Está tardando más de lo normal..."                                                                                                                                                                                      |
| Auto-return       | On `APPROVED`, a `REDIRECT_SECONDS` = 10 countdown with a "Quedarme aquí" button that cancels it. The ticking number is `aria-hidden`; screen readers get one fixed visually hidden sentence ("Te llevaremos a la tienda en 10 segundos.") instead of a live region that would speak every second |
| Back to the store | `checkoutReset` + `invalidateTags([{ type: 'Product', id: 'LIST' }])` + navigate to `/`                                                                                                                                                                                                           |
| Retry             | On `DECLINED`, `VOIDED` or `ERROR`: "Intentar con otra tarjeta" dispatches `cardDiscarded` (customer and delivery are kept, card and key dropped), invalidates the catalog and opens step 2 for the same product                                                                                  |
| Errors            | The error state "No encontramos esta transacción" (with a button back to the store) shows only when the query failed and there is no transaction; a failed poll after a first result keeps showing that result                                                                                    |

`TransactionResult` shows the status copy from `STATUS_COPY` ([messages.ts](../frontend/src/presentation/checkout/messages.ts)), the transaction number padded to 6 digits, product × quantity, total, card brand and last four, the delivery recipient and city when approved, and `statusReason` on failures. Polling is the only confirmation channel in the browser; the backend reconciles in the background (see [payment-flow.md](payment-flow.md)).

## Errors and edge states

### Problem details parsing

The API answers every error as RFC 9457 `problem+json` with a machine `code` ([backend.md](backend.md)). `toProblem` in [problem.ts](../frontend/src/infrastructure/api/problem.ts) normalises any RTK Query error into the domain type `Problem { status, code, detail, ...extensions }` ([domain/problem/problem.ts](../frontend/src/domain/problem/problem.ts)):

- a body with `code` and `status` is taken as is;
- `FETCH_ERROR` / `TIMEOUT_ERROR` become `{ status: 0, code: 'NETWORK_ERROR' }`;
- anything else becomes `UNEXPECTED_ERROR` with the HTTP status when there is one.

UI code branches only on `code`, never on message text.

### Payment error UX

[messages.ts](../frontend/src/presentation/checkout/messages.ts) maps codes to Spanish copy shown in an `Alert` on the summary:

| Code                                             | Message intent                                               | Extra behavior                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOO_MANY_PAYMENT_ATTEMPTS`, `TOO_MANY_REQUESTS` | Too many attempts, try again in N minutes                    | N = `ceil(retryAfterSeconds / 60)`, minimum 1. The API sends `retryAfterSeconds` in the 429 body next to the `Retry-After` header; the SPA reads the body field. Without it: "wait a few minutes". |
| `QUOTE_CHANGED`                                  | The total changed, review it before paying                   | Quote refetched; key discarded                                                                                                                                                                     |
| `OUT_OF_STOCK`                                   | Not enough units left                                        | Key discarded                                                                                                                                                                                      |
| `NETWORK_ERROR`                                  | Connection lost, you can retry and will not be charged twice | Key kept                                                                                                                                                                                           |
| `PAYMENT_GATEWAY_UNAVAILABLE`                    | Payments are unavailable, try in a few minutes               | Key kept                                                                                                                                                                                           |
| `REQUEST_IN_PROGRESS`                            | Your payment is being processed                              | Shown only if recovery did not find the transaction                                                                                                                                                |
| anything else                                    | Could not process the payment, try again                     |                                                                                                                                                                                                    |

After any failed payment, the acceptance tokens are refetched (they are single-use).

### Other states

- **Catalog loading:** `ProductGridSkeleton` (3 placeholders with the card layout, `aria-hidden` and `inert`) plus a `role="status"` "Cargando productos" inside `VisuallyHidden`; the region stays mounted and only its text changes, so screen readers keep tracking it.
- **Catalog error:** `StatusMessage` with "Intentar de nuevo" (`refetch`). **Empty catalog:** "Aún no hay productos".
- **`DEMO_OFFLINE`:** while the compute layer is switched off, a CloudFront function answers every `/api/*` request with a `503` `application/problem+json` body whose `code` is `DEMO_OFFLINE` (plus `Retry-After: 3600`, `Cache-Control: no-store`) ([infrastructure.md](infrastructure.md)). Because it has the same problem shape, `toProblem` recognises it, and the catalog shows "La demo está apagada" instead of a generic error.
- **Summary:** quote error → `Alert` "No pudimos calcular el total"; while loading → `Spinner` "Calculando el total".
- **Details:** `INVALID_CUSTOMER` → "Revisa tus datos personales"; other API failures → "No pudimos guardar tus datos"; field errors → "Revisa los campos marcados." plus per-field messages.

## UI and CSS

### Design tokens

[tokens.css](../frontend/src/styles/tokens.css) defines two layers on `:root`:

1. **Palette** (`--palette-*`): raw values (ink, stone, paper, mint, forest, red and amber scales, plus the Visa blue and a translucent black for the card chip border). The semantic layer takes every hex color from here (only the backdrop and shadow alphas are written as `rgb()` inline); components never use palette tokens directly.
2. **Semantic tokens** (`--color-bg`, `--color-surface`, `--color-text`, `--color-primary`, `--color-error`, `--color-focus-ring`, `--color-backdrop`, shadows...). Each one is `light-dark(<light value>, <dark value>)`, so changing `color-scheme` re-themes everything with no duplicated selectors. Brand rule from a comment: dark buttons on light backgrounds, mint buttons on dark ones. Card logos use `--color-brand-chip`, `--color-brand-chip-border` and `--color-brand-visa`, identical in both schemes.

Plus typography (`--font-size-*`, with `clamp()` for the two largest sizes), a 4 px spacing scale (`--space-*`, starting at 0.25rem), radii, layout (`--page-max-width: 72rem`, `--page-gutter` = `max(1rem, safe-area-inset-left/right)`, `--tap-target: 2.75rem`) and motion (`--duration-fast: 120ms`, `--duration-base: 200ms`, set to `0ms` under `prefers-reduced-motion: reduce`).

### Theming: light, dark and the toggle

- `index.html` declares `<meta name="color-scheme" content="light dark">`, and `:root` defaults to `color-scheme: light dark`, so the system preference decides.
- An override pins the scheme by changing that meta tag's `content` to `light` or `dark`. CSS reacts with `:root:has(> head > meta[name='color-scheme'][content='light'])` (and `dark`), which set `color-scheme` and thus resolve every `light-dark()` token.
- **No flash, no inline script:** [public/theme-init.js](../frontend/public/theme-init.js) is a classic, render-blocking external script loaded in `<head>` before the stylesheet. It reads `localStorage['color-scheme']` and rewrites the `color-scheme` and `theme-color` meta tags before first paint. It is a file rather than inline code because the CSP is `script-src 'self'` with no `'unsafe-inline'` or hashes.
- **Toggle logic** ([color-scheme.ts](../frontend/src/application/theme/color-scheme.ts)): two states, it switches to the opposite of what is rendered. If the target equals the system scheme, the override is **removed** (the site follows the OS again) instead of pinned.
- **Hook** ([use-color-scheme.ts](../frontend/src/application/theme/use-color-scheme.ts)): `useSyncExternalStore` subscribed to the `prefers-color-scheme` media query and to `storage` events, so a change in the OS or in another tab re-renders the toggle and re-applies the meta tag.
- `<meta name="theme-color">` tags (one per system scheme, `#fafafa` light and `#1b1a19` dark) color the browser UI. They carry a media query, so a manual override must rewrite both: `applyScheme` does it with `THEME_COLORS` in [color-scheme.ts](../frontend/src/application/theme/color-scheme.ts), and `theme-init.js` (placed after those tags in `index.html`) does it before first paint. The values are duplicated in both files because both run before or without the stylesheet.

### Layout, responsiveness and modern CSS

- **Mobile first, intrinsic layouts.** The reference device is the iPhone SE (375×667 CSS px, the first Playwright project). Most layouts adapt without media queries: the product grid is `repeat(auto-fill, minmax(min(100%, 17.5rem), 1fr))` ([ProductGrid.module.css](../frontend/src/presentation/components/organisms/ProductGrid/ProductGrid.module.css)), and two-column form rows are `repeat(auto-fit, minmax(min(100%, 9.5rem), 1fr))` ([CheckoutDetailsForm.module.css](../frontend/src/presentation/components/organisms/CheckoutDetailsForm/CheckoutDetailsForm.module.css)). The only width media query is `min-width: 40rem` (640 px) in the dialog, which turns the full-screen modal into a centered panel.
- **Subgrid.** Each grid item spans 4 rows with `grid-template-rows: subgrid`, and so does the card itself, so image, header, description and footer line up across a row even when titles wrap ([ProductCard.module.css](../frontend/src/presentation/components/organisms/ProductCard/ProductCard.module.css)). Container queries are deliberately **not** used there: the file comment explains that the layout containment of `container-type` turns subgrid into `none`, and aligned regions matter more.
- **Viewport units and safe areas.** `100dvh` for the body, layout and dialog (`92dvh` max for the sheet), `viewport-fit=cover` in the viewport meta, and `env(safe-area-inset-*)` in the page gutter, sticky header, footer, dialog header and dialog body.
- **Hover only where it exists:** hover styles sit inside `@media (hover: hover)`, so touch devices do not get sticky hover states. Buttons use `touch-action: manipulation`.
- **Reduced motion:** [reset.css](../frontend/src/styles/reset.css) shortens all animations and transitions to `0.01ms` under `prefers-reduced-motion: reduce`, and the duration tokens become `0ms`. The spinner switches to a slow pulse instead of disappearing, so activity is still visible ([Spinner.module.css](../frontend/src/shared/ui/atoms/Spinner/Spinner.module.css)).
- **Forced colors:** the skeleton uses `GrayText` under `forced-colors: active`.
- **Focus:** a global `:focus-visible` outline (`3px solid var(--color-focus-ring)`, offset 2 px) in [globals.css](../frontend/src/styles/globals.css); inputs use a border plus ring instead.
- **Other details:** `accent-color` and `scrollbar-color` from the tokens, `text-wrap: balance` for headings and `pretty` for paragraphs, `font-variant-numeric: tabular-nums` for prices, logical properties everywhere (`inline-size`, `margin-block`...), native CSS nesting inside modules, `color-mix(in oklab, ...)` for hover tints and the translucent header (`backdrop-filter: blur(12px)`), and inputs with a 16 px minimum font size so iOS Safari does not zoom in.

### Native `<dialog>`: modal and bottom-sheet backdrop

[Dialog.tsx](../frontend/src/shared/ui/organisms/Dialog/Dialog.tsx) wraps a native `<dialog>` opened with `showModal()`. The browser provides the focus trap, the top layer, `::backdrop` and an inert page behind it. Details:

- Opened in an effect (guarded with `!dialog.open`, safe under `StrictMode`'s double effects) and closed in the cleanup when the route changes.
- Focus moves to the panel (`tabIndex={-1}`), so reading starts at the content rather than on the close button.
- Escape triggers `cancel`; the component calls `preventDefault()` and delegates to `onClose`, so the **route** decides where to go (both steps navigate to `/`).
- `aria-labelledby` (title) and `aria-describedby` (description) are wired with `useId`.
- `variant="modal"` (step 2): full screen on phones, a 36rem centered panel from 40rem up, fade-in animation.
- `variant="sheet"` (step 3): a Material-style backdrop. The front layer rises from the bottom (`rise` animation), the catalog stays visible above it, and the top corners are rounded. On wider screens it stays attached to the bottom edge.
- The body scrolls inside the panel with `overscroll-behavior: contain`, with a sticky header.

Both checkout steps render `CatalogPage` underneath the dialog, so the URL fully describes the screen and a refresh restores the same picture.

### Fonts and images

- **Font:** Figtree variable (weights 300 to 900), imported from `@fontsource-variable/figtree` in `globals.css`. Vite emits hashed `woff2` files that are served from our origin (`font-src 'self'`). The `@font-face` rules use `font-display: swap` and `unicode-range`, so only the needed subset is downloaded. The stack falls back to `system-ui`.
- **Product images:** one SVG illustration per product in [public/images/products/](../frontend/public/images/products) (between 521 and 1,448 bytes each), drawn with the brand palette. The API returns an extension-less `imagePath` and the UI appends `.svg`. `<img>` has explicit `width={400} height={300}` and CSS `aspect-ratio: 4 / 3` (no layout shift), `decoding="async"`, `fetchPriority="high"` on the first card (the likely LCP element) and `loading="lazy"` on the rest ([ProductCard.tsx](../frontend/src/presentation/components/organisms/ProductCard/ProductCard.tsx)).
- **Icons and logos** are inline SVG (`Icon`, `CardBrandLogo`, `BrandMark`): no requests, and they inherit `currentColor`.

## Accessibility

- **Native elements first:** `<button>`, `<select>`, checkbox `<input>`, `<dialog>`, `<fieldset>`/`<legend>`, `<dl>` for amounts, `<output>` for the quantity, `<data value>` for prices, `<hgroup>`, `<article aria-labelledby>` per product.
- **Forms:** every field has a `<label htmlFor>` generated with `useId`. `aria-invalid` is set only when there is an error, and `aria-describedby` points to the hint and the error message ([TextField.tsx](../frontend/src/shared/ui/molecules/TextField/TextField.tsx), [SelectField.tsx](../frontend/src/shared/ui/molecules/SelectField/SelectField.tsx)). Fields declare the right `autocomplete` token (`email`, `name`, `tel-national`, `street-address`, `address-level1/2`, `postal-code`, `cc-number`, `cc-name`, `cc-exp`, `cc-csc`) and `inputMode` (`email`, `tel`, `numeric`). The form sets `aria-busy` while submitting.
- **Live regions:** `Alert` is `role="alert"` for errors and `role="status"` otherwise; `StatusMessage` uses `role="alert"` for its error tone; `Spinner` is `role="status"` with a visually hidden label; the catalog announces loading once; the quantity `<output>` is `aria-live="polite"`; the status description is `role="status"`. The redirect countdown is deliberately **not** a live region (see [status page](#status-page-polling-and-return-to-the-catalog)).
- **Names:** decorative icons are `aria-hidden` and `focusable="false"`; card logos are `role="img"` with the brand name; stepper buttons say "Agregar/Quitar una unidad de {product}"; the theme toggle says which theme it switches to; the brand link reads "Kiosko, ir al inicio".
- **Focus management:** the dialog moves focus into its panel on open; after a failed submit, focus moves to the first `[aria-invalid="true"]` field (the message may be far up the dialog); the result heading id comes from `useId`; `:focus-visible` everywhere.
- **Touch targets:** 2.75rem (44 px) minimum (`--tap-target`), 3.25rem for large buttons; checkbox labels are part of the tap area.
- **Linting:** `eslint-plugin-jsx-a11y-x` with the `strict` preset.

## Performance

- **Bundle:** Vite emits content-hashed chunks. The entry chunk holds the app shell and the catalog; the details, summary, status and not-found pages are lazy routes with their own JS and CSS chunks, and `jose` is a dynamic import. Measured with `vite build`: entry JS 427.52 kB (137.94 kB gzip), down from 470.24 kB when everything was in one chunk; `jose` 22.26 kB (8.01 kB gzip); each page chunk under 8 kB. Source maps are off in production (`build.sourcemap: false`).
- **Requests:** RTK Query deduplicates `getProducts` across the catalog and the checkout pages. `Intl.NumberFormat` instances are cached per `locale|currency` ([money.ts](../frontend/src/domain/money/money.ts)). The tokenization key is fetched once per page load.
- **Rendering:** the skeleton has the same grid as the real cards, so products arriving cause no layout shift; images reserve their box.
- **Caching of the deployed assets** ([cd.yml](../.github/workflows/cd.yml), [cdn.tf](../infra/cdn.tf)):

| Files                    | `Cache-Control`                       | Reason                                                                                                         |
| ------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `dist/assets/*` (hashed) | `public, max-age=31536000, immutable` | Content-addressed; uploaded without `--delete`, so tabs still open on the old version keep finding their files |
| `index.html`             | `no-cache`                            | Always revalidated, so a deploy is picked up on the next load                                                  |
| Other public files       | `public, max-age=3600`                | `theme-init.js`, favicon, product SVGs                                                                         |
| `/api/*`                 | CloudFront `CachingDisabled`          | Dynamic; the API also sends `no-store`                                                                         |

CloudFront serves the SPA with the managed `CachingOptimized` policy, compression on and HTTP/2 and HTTP/3. A CloudFront function rewrites extension-less paths to `/index.html` (client-side routes) only on the S3 behavior, so API errors are never turned into the SPA shell. Each deploy invalidates `/*`. Details in [infrastructure.md](infrastructure.md) and [cicd.md](cicd.md).

## Security on the client

### Content Security Policy

[security-headers.json](../frontend/security-headers.json) is the single source of the SPA's CSP and Permissions-Policy. Terraform builds CloudFront's response headers policy from it ([cdn.tf](../infra/cdn.tf)), and `vite preview` builds the same headers from it ([vite.config.ts](../frontend/vite.config.ts)), so the E2E suite runs the production bundle under the production CSP. The placeholder `PAYMENT_GATEWAY_ORIGIN` is replaced with the gateway origin the bundle tokenizes against.

| Directive         | Value                         |
| ----------------- | ----------------------------- |
| `default-src`     | `'self'`                      |
| `script-src`      | `'self'`                      |
| `style-src`       | `'self'`                      |
| `img-src`         | `'self' data:`                |
| `font-src`        | `'self'`                      |
| `connect-src`     | `'self'` + the gateway origin |
| `manifest-src`    | `'self'`                      |
| `object-src`      | `'none'`                      |
| `base-uri`        | `'self'`                      |
| `form-action`     | `'self'`                      |
| `frame-ancestors` | `'none'`                      |

`Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`. CloudFront adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS (1 year, `includeSubDomains`, no `preload`), `Cross-Origin-Opener-Policy: same-origin`, and removes `Server`. The preview server sends the CSP, Permissions-Policy, `nosniff` and the same referrer policy.

How the build stays compatible:

- **No inline scripts:** the only pre-paint logic lives in `public/theme-init.js`, and the entry is a `type="module"` file.
- **`build.modulePreload.polyfill: false`:** the config comment gives the reason: no inline polyfill script, since the CSP only allows same-origin script files.
- **No inline styles:** all styling is in CSS Modules and global CSS bundled into hashed stylesheets (one for the entry, one per lazy route). There is no `style=` prop, `dangerouslySetInnerHTML`, `eval` or `new Function` in `src/`.
- **Verified in E2E:** the Playwright fixture collects every console error and uncaught exception, and the test fails if there are any. A CSP violation is reported as a console error ([checkout.e2e.ts](../frontend/e2e/checkout.e2e.ts)).

### Data handling

- **Storage:** card number and CVC are never stored; PII and the card token live in `sessionStorage` (per tab, 15 min); `localStorage` only holds progress ids and the key (30 min) and the theme. See [what is stored where](#what-is-stored-where).
- **No PII in URLs:** routes only carry the product UUID and the transaction UUID. Customer data travels in POST bodies, and the idempotency key travels in a header even on the `GET` lookup.
- **Same origin:** the API is reached at `/api/v1` through CloudFront (and through the Vite dev proxy in development), with `credentials: 'same-origin'`. The session cookie is `HttpOnly`, so the SPA never touches it.
- **External links** (consent documents) open with `rel="noreferrer noopener"`.
- **Public configuration only:** the bundle holds the gateway URL and its public key (`VITE_*` build variables); everything secret stays in the backend.
- **Supply chain** ([.npmrc](../frontend/.npmrc)): `min-release-age=2`, `allow-git=none`, `allow-remote=none`, `strict-allow-scripts=true` with an explicit `allowScripts` list in `package.json`, `save-exact=true`.

More in [security.md](security.md).

## Tooling

### TypeScript

[tsconfig.app.json](../frontend/tsconfig.app.json): TypeScript 6, `target` ES2023, `moduleResolution: "bundler"`, `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `isolatedModules`, `verbatimModuleSyntax`, `@/*` path alias. A separate [tsconfig.node.json](../frontend/tsconfig.node.json) covers `vite.config.ts`, `playwright.config.ts` and `e2e/`. `npm run build` runs `tsc -b` first, so a type error fails the build. Domain types are `readonly` throughout.

### ESLint

[eslint.config.js](../frontend/eslint.config.js) (flat config, ESLint 10):

- `@eslint/js` recommended and `typescript-eslint` `recommendedTypeChecked` (type-aware, `projectService`).
- `eslint-plugin-import-x` (TypeScript flat config, `no-restricted-paths` layer zones, `no-duplicates` with inline type imports, `order` with alphabetised groups and CSS Modules last).
- `eslint-plugin-react-hooks` (`recommended-latest`), `eslint-plugin-react-refresh` (Vite preset), `eslint-plugin-jsx-a11y-x` (`strict`).
- Extra rules: `no-explicit-any`, `consistent-type-imports`, `no-import-type-side-effects`, `eqeqeq` (except `== null`), `curly: all`, `no-console` (only `warn`/`error` allowed), `reportUnusedDisableDirectives: error`.
- `eslint-config-prettier` last; Prettier itself runs from the repository root.

### Jest and Testing Library

[jest.config.js](../frontend/jest.config.js):

- `@swc/jest` compiles TS/TSX to CommonJS (automatic JSX runtime, ES2023 target). `jose` ships ESM only, so it is excluded from `transformIgnorePatterns` and compiled too.
- Custom environment [jsdom-with-fetch.environment.cjs](../frontend/test/jsdom-with-fetch.environment.cjs): jsdom plus Node's own `fetch`, `Request`, `Response`, `Headers`, `AbortController`, `AbortSignal`, `TextEncoder/Decoder`, `ReadableStream`, `structuredClone` and WebCrypto (`crypto`). RTK Query and the JWE encryption therefore run exactly as in a browser. The tokenizer spec runs in the plain Node environment (`@jest-environment node`).
- `moduleNameMapper`: `@/infrastructure/config/env` → [env.stub.ts](../frontend/test/env.stub.ts) (`import.meta.env` only exists in Vite), `*.module.css` → `identity-obj-proxy` (class names equal their keys), other CSS → an empty stub, and the `@/` alias.
- [setup.ts](../frontend/test/setup.ts): `jest-dom` matchers, a `matchMedia` mock (with [color-scheme.ts](../frontend/test/color-scheme.ts) to flip the OS scheme at runtime), `HTMLDialogElement.showModal`/`close` shims (jsdom has no dialog behavior), and `cleanup()` plus clearing both storages after each test.
- Helpers: [render.tsx](../frontend/test/render.tsx) renders routes with a **real store** and a memory router, injecting a fake tokenizer, a fixed idempotency key and a fixed date; [api-mock.ts](../frontend/test/api-mock.ts) replaces `fetch` with a tiny `"METHOD /path"` router that answers 404 to unknown routes so a missing stub fails loudly; [builders.ts](../frontend/test/builders.ts) and [checkout.fixtures.ts](../frontend/test/checkout.fixtures.ts) hold test data.
- Coverage: V8 provider, thresholds lines 85, statements 85, functions 85, branches 80. `main.tsx`, `env.ts`, barrels and `.d.ts` are excluded.
- Style: integration tests drive the UI with `@testing-library/user-event` and query by role and label, so they double as accessibility checks. The status-page test uses fake timers (`advanceTimers: true`) to run the countdown.

### Playwright E2E

[playwright.config.ts](../frontend/playwright.config.ts) builds the production bundle and serves it with `vite preview` on port 4173 (production CSP included). The build gets a fake gateway URL and the public key `pub_test_e2e` through environment variables. Settings: `locale: 'es-CO'`, `timezoneId: 'America/Bogota'`, `fullyParallel`, `forbidOnly` and 1 retry on CI, traces and screenshots kept on failure.

| Project           | Device                                  |
| ----------------- | --------------------------------------- |
| `iphone-se`       | iPhone SE (3rd gen), WebKit (reference) |
| `pixel-7`         | Pixel 7, Chromium                       |
| `desktop-chrome`  | Desktop Chrome                          |
| `desktop-firefox` | Desktop Firefox                         |
| `desktop-safari`  | Desktop Safari (WebKit)                 |

[fake-backend.ts](../frontend/e2e/fake-backend.ts) is a stateful stand-in for both our API and the gateway, wired with `page.route`: it keeps products with stock (25, 1 and 0 units), transactions keyed by idempotency key (a repeated key returns the existing transaction, and `GET /transactions` with the header finds it), and generates a fresh RSA key pair per run, so it can serve the tokenization key and decrypt the JWE. A transaction becomes final on its second poll (`4111...` declines, anything else approves), and an approval decrements stock.

The three tests ([checkout.e2e.ts](../frontend/e2e/checkout.e2e.ts)):

1. Buys two units, sees the approval, goes back and sees the stock drop from 25 to 23, and checks that the card went encrypted to the gateway and never to our API.
2. Reloads on the summary, checks that no storage contains the card number, pays with the declined card, sees the decline, checks that stock is unchanged and that exactly one transaction exists.
3. A sold-out product shows "Agotado" and a disabled button, and no transaction is created.

CI runs lint, typecheck, unit tests with coverage and the build in one job, and the E2E suite on Chromium, Firefox and WebKit in another ([cicd.md](cicd.md), [testing.md](testing.md)).

## Notable patterns

| Pattern                                                                           | Where                                                                                                                                                                          |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Layer boundaries enforced by the linter                                           | [eslint.config.js](../frontend/eslint.config.js)                                                                                                                               |
| Persist-before-request with a synchronous listener                                | [checkout.listener.ts](../frontend/src/application/checkout/checkout.listener.ts), [checkout.thunks.ts](../frontend/src/application/checkout/checkout.thunks.ts)               |
| Storage split by sensitivity, with TTL envelopes                                  | [checkout.persistence.ts](../frontend/src/application/checkout/checkout.persistence.ts)                                                                                        |
| Adapters injected through `thunk.extraArgument` (tokenizer, key generator, clock) | [store.ts](../frontend/src/app/store.ts)                                                                                                                                       |
| One RTK Query slice with injected endpoints                                       | [base-api.ts](../frontend/src/infrastructure/api/base-api.ts)                                                                                                                  |
| Reading a cached query without subscribing (`useQueryState`) to stop polling      | [TransactionStatusPage.tsx](../frontend/src/presentation/pages/TransactionStatusPage/TransactionStatusPage.tsx)                                                                |
| Route-driven dialogs over the catalog (URL = screen)                              | [CheckoutDetailsPage.tsx](../frontend/src/presentation/pages/CheckoutDetailsPage/CheckoutDetailsPage.tsx), [Dialog.tsx](../frontend/src/shared/ui/organisms/Dialog/Dialog.tsx) |
| Theme with `light-dark()` + `:has()` on a meta tag + external pre-paint script    | [tokens.css](../frontend/src/styles/tokens.css), [theme-init.js](../frontend/public/theme-init.js)                                                                             |
| `useSyncExternalStore` over `matchMedia` and `storage` events                     | [use-color-scheme.ts](../frontend/src/application/theme/use-color-scheme.ts)                                                                                                   |
| Subgrid-aligned product cards                                                     | [ProductCard.module.css](../frontend/src/presentation/components/organisms/ProductCard/ProductCard.module.css)                                                                 |
| One CSP file for CloudFront and the E2E server                                    | [security-headers.json](../frontend/security-headers.json)                                                                                                                     |
| Error-normalisation boundary (`toProblem`)                                        | [problem.ts](../frontend/src/infrastructure/api/problem.ts)                                                                                                                    |
| Storage that never throws                                                         | [safe-storage.ts](../frontend/src/infrastructure/storage/safe-storage.ts)                                                                                                      |

## Trade-offs and known limitations

- **Card token in `sessionStorage`.** It lets a reload on the summary keep working without asking for the card again. The token is single-use and expires within 15 minutes of the last action, and it is cleared when the checkout ends. Memory only would force re-entering the card after every reload.
- **Plain-body fallback for tokenization.** If our API cannot relay the gateway's key, the card goes to the gateway over HTTPS without the extra JWE layer rather than blocking the purchase. It still never reaches our API.
- **No deep schema validation of stored state.** Entries are versioned by key and checked for shape basics, TTL and JSON validity, not field by field.
- **Tabs do not sync the checkout live.** There is no `storage` listener for the checkout (only for the theme), so two tabs open at the same time keep their own in-memory state and the last action written wins on disk. Double payment is still prevented at the point that matters: `payCheckout` reads the persisted progress and joins another tab's unfinished attempt for the same product and quantity, and the API deduplicates by key.
- **Recovery only runs on the summary route.** If a tab reopened after closing mid-payment lands on `/` instead of the summary URL, recovery does not run automatically. The leftover key is still checked before new details are saved, so it cannot lead to a second charge.
- **Unsubmitted form input is not persisted.** A reload on step 2 keeps product and quantity, but fields typed and not yet submitted are lost (on purpose for card fields).
- **Polling instead of push.** The browser learns the outcome by polling with backoff; there is no WebSocket or SSE channel. See [payment-flow.md](payment-flow.md) for the backend side.
- **Autofill stays on** for personal and card fields: disabling it hurts accessibility and conversion, and browsers ignore `autocomplete="off"` on card fields.
