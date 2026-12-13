# Plan de implementación — Bill Payment Checkout (demo)

> Este plan se versiona en `.claude/plans/implementation-plan.md`. Regla dura: el repo es público y **no puede contener el nombre de la marca del gateway** (ni en código, nombres, commits, README, IaC). Se usa siempre "payment gateway" (PG). URLs/llaves del sandbox viven solo en `.env` local, GitHub Secrets/Vars y `terraform.tfvars` (gitignored).

## Context

Prueba técnica fullstack: SPA mobile-first para comprar productos con tarjeta de crédito vía el sandbox de un payment gateway. Flujo de 5 pasos: Product page → Card/Delivery (modal) → Summary (backdrop) → Final status → Product page con stock actualizado. Debe recuperar el progreso tras refresh, tener >80% de cobertura con Jest en FE y BE, estar desplegada en AWS y documentada en el README. Rúbrica: README 5, imágenes/UI 5, flujo 20, API 20, cobertura 30, deploy 20 + bonus (OWASP/headers 5, responsive/cross-browser 5, CSS 10, clean code 10, hexagonal 10, ROP 10). Plazo: **3-4 días**. Infra mínima y dentro de créditos gratuitos.

## Ajustes durante la implementación

- **F1:** NestJS **11** (CommonJS, estándar de la industria; Nest 12 salió el 2026-08-27, menos de 6 meses, y es ESM puro) con Jest + `@swc/jest` sin flags experimentales. Prisma 7 con generador `prisma-client` en `cjs`. TypeScript 6.0 (typescript-eslint aún no soporta TS 7). `min-release-age=2` (npm) y `cooldown` 2 días (Dependabot). Postgres local en el puerto 5433 para no chocar con instalaciones nativas. Health checks sin versión (`/api/health`): contrato de infraestructura, no de negocio. Sanitizador transversal (`src/shared/security/sensitive-data.ts`) aplicado a todos los logs y a los detalles de error: redacta PII/secretos por clave, limpia texto libre (emails, PAN, tokens, connection strings) y elimina stack traces fuera de desarrollo. Formato solo en `prepush` (pre-push de Husky), no por commit; el CI no revisa formato. README documenta que el tramo CloudFront → EC2 va por HTTP (sin dominio propio no hay certificado).

- **F2:** mismo criterio de 6 meses para majors: React Router **7** (el 8 salió el 2026-06-17) y jest-dom **6** (7 y 8 son de jul/nov 2026); Vite 8, React 19 y RTK 2 cumplen. `eslint-plugin-jsx-a11y-x` (fork de eslint-community) porque `jsx-a11y` aún no soporta ESLint 10. Imágenes de producto como ilustraciones SVG propias (~1 KB) en lugar de fotos AVIF/WebP: sin licencias, nítidas en cualquier densidad y sin `srcset`. Tema con `light-dark()` + `color-scheme` sincronizado con `<meta name="color-scheme">` (script externo `theme-init.js` para no violar el CSP). Las tarjetas usan subgrid para alinear regiones; no llevan `container-type` porque el _layout containment_ anula el subgrid. Nombre de la tienda demo: **Kiosko**. Jest corre en un entorno jsdom con el `fetch` nativo de Node (sin MSW).

- **F3:** los tokens de aceptación del gateway son **de un solo uso** (cada consulta devuelve uno nuevo con `jit` y expira en 1 h): no se cachean ni se comparan en el backend; el gateway los valida y un rechazo deja la transacción en ERROR con el motivo. El sandbox **solo tokeniza 4242 (APPROVED) y 4111 (DECLINED)**; cualquier otro número da 422 en la tokenización (el FE debe mostrarlo). La caché es propia (`CachePort` + LRU con TTL) en lugar de `@nestjs/cache-manager`. Límite de pago por HMAC(email) y por sesión; se descarta el límite por token de tarjeta (cada intento genera un token nuevo, no frena el card testing). La llave de idempotencia se reclama de forma **síncrona** en la caché antes de cualquier `await` (el primer diseño dejaba pasar duplicados concurrentes; lo detectó un test). Contrato verificado contra el sandbox: `customer_data`, `shipping_address`, 422 por referencia duplicada y búsqueda por referencia.

## Decisiones cerradas

| Tema            | Decisión                                                                                                                                               | Motivo                                                                                                                                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Front framework | React + Vite (no Next.js)                                                                                                                              | El enunciado prohíbe otros frameworks ("SPA ReactJS o VueJS")                                                                                                                                                                                                                                                                   |
| Tests           | Jest en FE y BE (no Vitest)                                                                                                                            | El enunciado exige Jest                                                                                                                                                                                                                                                                                                         |
| Estado FE       | Redux Toolkit + RTK Query, React Router 7                                                                                                              | Redux es obligatorio: RTK Query deja el server-state dentro del mismo store Flux (una sola fuente para persistencia/recuperación y DevTools), invalidación por tags para refrescar stock. TanStack Query sería la elección sin Redux obligatorio (mejor polling dinámico/devtools), pero implicaría dos stores y sincronizarlos |
| Estilos         | CSS Modules nativos + custom properties, flex/grid, container queries                                                                                  | Bonus CSS, sin libs                                                                                                                                                                                                                                                                                                             |
| Backend         | NestJS 11 (CommonJS) monolito, DDD + Hexagonal (carpetas del arquetipo Pragma), DI nativo de Nest con tokens `Symbol`                                  | Bonus hexagonal                                                                                                                                                                                                                                                                                                                 |
| ROP             | `neverthrow` (`Result`/`ResultAsync`, `andThen`) en todos los use cases; errores de dominio sin HTTP, mapeados en entry-points a RFC 9457 problem+json | Bonus ROP                                                                                                                                                                                                                                                                                                                       |
| ORM / DB        | Prisma 7 (generador `prisma-client` CJS + `@prisma/adapter-pg`) + PostgreSQL 18                                                                        | DX, migraciones, seed                                                                                                                                                                                                                                                                                                           |
| API docs        | Swagger (`@nestjs/swagger`) público en `/api/docs` + `openapi.json` exportado                                                                          | Siempre sincronizado con el código                                                                                                                                                                                                                                                                                              |
| Monorepo        | Root solo tooling (husky, commitlint, prettier, lint-staged); `frontend/` y `backend/` independientes con su `package-lock.json`                       | Evita choques Jest/Vite/Nest                                                                                                                                                                                                                                                                                                    |
| Versiones       | Node 24 LTS y npm ≥11 declarados solo con `devEngines` + `volta` (sin `.nvmrc`), última estable de cada lib al hacer bootstrap, versiones exactas      | Pedido explícito                                                                                                                                                                                                                                                                                                                |
| AWS             | Cuenta **nueva en Free plan** (créditos, no factura), `us-east-1`, VPC default                                                                         | Cuenta actual sin free tier 12m                                                                                                                                                                                                                                                                                                 |
| Hosting         | CloudFront (S3 privado con OAC para SPA + `/api/*` → EC2 t3.micro Docker) + RDS Postgres db.t4g.micro privado                                          | HTTPS gratis, mismo origen (sin CORS), sin NAT/ALB                                                                                                                                                                                                                                                                              |
| IaC             | Terraform ≥1.10, aplicado local, state remoto S3 con `use_lockfile`                                                                                    | Plan legible, `destroy` limpio                                                                                                                                                                                                                                                                                                  |
| CI/CD           | GitHub Actions: CI en PR; CD en push a `main` con OIDC (sin llaves AWS)                                                                                |                                                                                                                                                                                                                                                                                                                                 |
| Catálogo        | 5-6 productos sembrados, selector de cantidad 1..min(disponible,5), uno agotado y uno con 1 unidad                                                     | Muestra validaciones de stock                                                                                                                                                                                                                                                                                                   |
| Tarifas         | Base fee COP 3.500 + envío plano COP 9.000, configurables por env, **calculadas solo en backend**                                                      | Determinista y testeable                                                                                                                                                                                                                                                                                                        |
| Cliente         | Nombre, email, teléfono, tipo doc (CC, CE, NIT, PP, TI) + número                                                                                       | Realista para CO                                                                                                                                                                                                                                                                                                                |
| UI / código     | UI en español (es-CO, COP); código, commits y README en inglés                                                                                         |                                                                                                                                                                                                                                                                                                                                 |
| Extras          | Circuit breaker propio + Playwright smoke E2E. Sin webhook (cuenta sandbox compartida, no se puede registrar URL) ni outbox                            | Elegido por el usuario                                                                                                                                                                                                                                                                                                          |
| Commits/PRs     | Conventional commits, rama + PR por feature, **sin crédito de IA** (ni Co-Authored-By ni footer)                                                       | Regla global del usuario                                                                                                                                                                                                                                                                                                        |

## Arquitectura E2E

```
Browser (SPA) ──HTTPS──► CloudFront ──┬─ default  → S3 privado (OAC) + CF Function (SPA rewrite) + security headers policy
   │                                  └─ /api/*   → EC2 t3.micro (EIP, Docker: Nest :80) ──► RDS Postgres (privado)
   │                                                     │  header secreto X-Origin-Verify          │
   └──HTTPS (public key, CORS *)──► PG sandbox           └──HTTPS (private key)──► PG sandbox
       GET /merchants/info, tokenización de tarjeta         POST /transactions, GET /transactions/:id, ?reference=
```

Verificado contra el sandbox UAT: `/merchants/info` devuelve `presigned_acceptance` y `presigned_personal_data_auth` (ambos obligatorios); existe `GET /tokens/keys/tokenization` (JWE RSA-OAEP-256/A256GCM); CORS `*` en `/tokens/cards`; `GET /transactions?reference=` con private key funciona (lista vacía si no existe).

### Flujo de pago (backend)

1. **FE paso 2** (Continuar): `POST /api/v1/customers` (find-or-create por email, no sobrescribe PII → 201/200) + tokeniza la tarjeta **en el navegador** con la public key (JWE vía `jose`; fallback sin cifrar). PAN/CVC nunca llegan a nuestro backend ni se persisten.
2. **FE paso 3**: `GET /api/v1/checkout/quote?productId&quantity` (montos), `GET /api/v1/payment-gateway/acceptance-tokens` (proxy con caché 5 min), checkboxes de aceptación con links a los permalinks.
3. **Pagar**: `POST /api/v1/transactions` con header `Idempotency-Key` (UUID v4) y body `{productId, quantity, customerId, delivery, payment:{cardToken, brand, lastFour, installments}, acceptanceToken, personalAuthToken, expectedTotalInCents}`.
4. `CreateTransactionUseCase` (pipeline ROP):
   - Idempotencia (estilo Stripe). La **llave es un UUID v4** generado por el FE por intento de checkout; el hash SHA-256 del payload **no es la llave**, se guarda junto a ella solo para detectar mal uso. Mismos datos de pago con otra llave = compra nueva legítima (no se bloquea). Misma llave + otro hash → 422 `IDEMPOTENCY_KEY_REUSED`; misma llave en vuelo → 409 + txId; misma llave completada → replay (201 con la transacción actual).
   - Dos niveles: (1) **caché en memoria** (`CachePort` → adaptador in-memory TTL 24h acotado, vía `@nestjs/cache-manager`) para replay rápido y para deduplicar peticiones concurrentes en el proceso (lock por llave); (2) **respaldo durable en DB**: `transactions.idempotency_key` UNIQUE + `request_hash`, así un reinicio/deploy que vacía la caché no rompe la garantía (la violación de unicidad se convierte en replay). Sin Redis: se documenta en el README (una sola instancia; escalar horizontalmente requeriría Redis/ElastiCache cambiando solo el adaptador).
   - Recalcula montos desde DB; si difiere de `expectedTotalInCents` → 409 `QUOTE_CHANGED`. Valida tokens de aceptación contra los cacheados.
   - **Tx DB corta**: reserva stock `UPDATE products SET reserved=reserved+q WHERE id=$1 AND stock-reserved>=q` (0 filas → 409 `OUT_OF_STOCK`), crea `transaction` PENDING (número consecutivo + `reference` única), `delivery` PENDING, historial. Commit.
   - **Fuera de la tx DB**: envía al PG (firma de integridad SHA-256 `reference+amount+currency+secret` solo en backend). Cliente HTTP resiliente: timeout 4s, retry solo en red/timeout/5xx con backoff exponencial + full jitter, presupuesto total ≤8s (CloudFront corta a 30s), circuit breaker. Guarda `gateway_transaction_id`. Si el PG responde 4xx (token inválido) → finaliza ERROR y libera reserva. Si no hubo respuesta → queda PENDING sin gateway id (el reconciliador lo resuelve).
   - Responde **201** con la transacción (status PENDING o final).
5. `FinalizeTransactionUseCase` (único punto de cierre, idempotente): en tx DB, transición guardada `UPDATE transactions SET status=$s WHERE id=$id AND status='PENDING'`; solo si afectó 1 fila aplica efectos. Verifica monto/moneda/referencia del PG (mismatch → ERROR).
   - APPROVED → `stock-=q, reserved-=q` (actualización real de stock, literal al enunciado), delivery ASSIGNED.
   - DECLINED/ERROR/VOIDED → `reserved-=q`, delivery CANCELLED.
6. Sincronización de estado (el PG es asíncrono, no hay webhooks):
   - `GET /api/v1/transactions/:id` hace _lazy sync_ si está PENDING y `next_sync_at <= now`.
   - Reconciliador `@nestjs/schedule` cada 15s: `SELECT … WHERE status='PENDING' AND next_sync_at<=now FOR UPDATE SKIP LOCKED LIMIT 20`. Sin gateway id y >10s → busca por `reference`; si existe lo adjunta, si no reenvía (máx. 2 usos del token) o marca ERROR. Con gateway id → consulta estado; final → Finalize; si no, `next_sync_at` con backoff + jitter (tope 5 min). Hard cap 1h → ERROR `EXPIRED` + libera reserva (limitación documentada en README).
7. **Estados**: `PENDING → APPROVED | DECLINED | VOIDED | ERROR` (mapa de transiciones en dominio, `status_reason` para detalle).

### Endpoints (`/api/v1`, prefijo global `api`)

| Método     | Ruta                                             | Uso                                                                                                      |
| ---------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| GET        | `/products`, `/products/:id`                     | Catálogo con `available = stock - reserved`                                                              |
| GET        | `/products/:id/stock`                            | Stock liviano (refresco post-pago)                                                                       |
| GET        | `/checkout/quote`                                | Montos + fees calculados en servidor                                                                     |
| GET        | `/payment-gateway/acceptance-tokens`             | Tokens + permalinks (cache)                                                                              |
| POST / GET | `/customers`, `/customers/:id`                   | Find-or-create; GET devuelve PII enmascarada                                                             |
| POST / GET | `/transactions`, `/transactions/:id`             | Crear (idempotente) / consultar (+ lazy sync), incluye delivery                                          |
| GET        | `/transactions?idempotencyKey=<uuid>`            | Recuperación tras refresh: el UUID no adivinable actúa como capability; 404 si el POST nunca se registró |
| GET        | `/deliveries/:id`                                | Estado de la entrega                                                                                     |
| GET        | `/api/health`, `/api/health/ready` (sin versión) | Liveness / readiness (DB) con terminus                                                                   |

### Modelo de datos (Prisma, dinero en centavos `Int`/`BigInt`)

- `products`: id uuid, sku unique, name, description, image_path, price_in_cents, currency, stock `CHECK>=0`, reserved `CHECK>=0 AND reserved<=stock`, timestamps.
- `customers`: id, email unique (normalizado), full_name, phone, legal_id_type enum, legal_id, timestamps.
- `transactions`: id uuid, number bigserial (mostrado al usuario), reference unique, idempotency_key uuid unique, request_hash, customer_id, product_id, quantity, unit_price/product_amount/base_fee/delivery_fee/total_in_cents, currency, status enum, status_reason, gateway_transaction_id unique null, card_brand, card_last_four, installments, submit_attempts, sync_attempts, next_sync_at, finalized_at, timestamps. Índice `(status, next_sync_at)`.
- `deliveries`: id, transaction_id unique, customer_id, recipient_name, phone, address_line, city, region, postal_code?, status enum (PENDING, ASSIGNED, CANCELLED), timestamps.
- `transaction_status_history`: id, transaction_id, from_status, to_status, reason, source (API, SYNC, RECONCILER), created_at.
- Sin tabla de idempotencia: la unicidad durable vive en `transactions.idempotency_key`; el estado en vuelo y el replay rápido viven en la caché en memoria.

Caché en memoria (mismo `CachePort`) también para: tokens de aceptación del PG (5 min) y estado del circuit breaker. No se cachea stock (debe ser siempre fresco).

Seed idempotente (upsert por sku) ejecutado en cada deploy.

## Estructura de carpetas

```
/                      package.json (tooling), .husky/, commitlint, .prettierrc, .editorconfig, .npmrc, .gitattributes,
                       docker-compose.yml (postgres local), .github/, .claude/plans/, README.md
backend/
  prisma/              schema.prisma, migrations/, seed.ts
  src/
    main.ts, app.module.ts
    config/            env.schema.ts (validación fail-fast), config.module.ts
    contexts/<ctx>/    ctx ∈ {products, customers, deliveries, transactions}
      domain/          *.entity.ts, *.repository.ts (ports), *.errors.ts, payment-gateway.port.ts, transaction-status.ts, fees.policy.ts
      application/     <verb>-<noun>.use-case.ts (execute() → ResultAsync)
      infrastructure/  prisma-*.repository.ts, http-payment-gateway.adapter.ts, integrity-signature.ts
      <ctx>.module.ts  binding port → adapter
    entry-points/
      api/             controllers/, dto/, filters/ (Result→problem+json), guards/origin-verify.guard.ts, middleware/request-id
      jobs/            reconcile-transactions.job.ts
    shared/
      domain/          domain-error.ts, result helpers
      application/     clock.port.ts, id-generator.port.ts, unit-of-work.port.ts
      infrastructure/  prisma/, http/resilient-http-client.ts (timeout+retry+jitter), resilience/circuit-breaker.ts, logger/ (nestjs-pino con redaction)
  test/                helpers, fakes in-memory de ports
  Dockerfile           multi-stage node:24-alpine, non-root, entrypoint: prisma migrate deploy && seed && node dist/main
frontend/
  src/
    app/               main.tsx, App.tsx, store.ts, router.tsx, providers
    domain/            models/, card/ (luhn, brand-detection, expiry, masks), money/, validation/
    application/       checkout/ (slice, selectors, listener de persistencia, guards de paso), hooks/
    infrastructure/    api/ (RTK Query baseApi + endpoints), gateway/ (card-tokenizer JWE, acceptance), storage/ (schema + versión + TTL), config/env.ts (único lector de import.meta.env)
    presentation/
      pages/           CatalogPage, StatusPage
      components/      molecules/ organisms/ templates/  (específicos: ProductCard, CardDeliveryModal, SummaryBackdrop, StatusPanel)
    shared/ui/         atoms/ molecules/ organisms/ (design system genérico: Button, Input, Select, Checkbox, Badge, Spinner, Skeleton, Dialog, Backdrop, CardBrandIcon)
    styles/            tokens.css, reset.css, globals.css, fonts
  public/images/products/  AVIF/WebP 400/800w pre-optimizadas
  e2e/                 Playwright smoke
infra/
  bootstrap/           bucket S3 de state (state local, una vez)
  *.tf                 providers, backend, variables, network(SGs), ec2(+user_data), eip, rds, s3, cloudfront(+function), ssm, iam-github-oidc, logs, outputs
  terraform.tfvars     gitignored (gateway origin, secretos, email de alertas)
```

Convenciones: kebab-case en BE con sufijos `.entity/.repository/.use-case/.controller/.adapter`; en FE carpeta PascalCase por componente (`Button/Button.tsx`, `.module.css`, `.spec.tsx`, `index.ts`), alias `@/`, specs junto al código.

## Frontend: detalles clave

- **Rutas**: `/` catálogo (paso 1); `/checkout/:productId/details` modal `<dialog>` nativo sobre el catálogo (paso 2); `/checkout/:productId/summary` backdrop estilo Material (front layer bottom-sheet) sobre el catálogo (paso 3); `/checkout/status/:transactionId` (paso 4); "Volver a la tienda" + redirección con cuenta regresiva → `/` invalidando tag `Product` (paso 5). Guards redirigen al paso válido según el estado.
- **Persistencia (refresh)**: estado del store precargado al crear el store (sin flash). `localStorage`: productId, qty, paso, idempotencyKey, transactionId, fase de envío. `sessionStorage` con TTL 15 min: customer/delivery (PII) y `{cardToken, brand, lastFour, exp}` (nunca PAN/CVC). Esquema versionado + validación; se limpia al terminar.
  - Paso 2: datos de entrega restaurados; la tarjeta se reingresa.
  - Paso 3: restaurado completo; checkboxes de aceptación se re-marcan.
  - Paso 4 (ciclo de vida del `idempotencyKey`): se genera con `crypto.randomUUID()` al pulsar Pagar si no existe, y **se escribe en localStorage junto a `phase:'submitting'` antes de enviar el POST** (sobrevive refresh, cierre de pestaña y es compartido entre pestañas → evita doble cobro). Al recibir respuesta se guarda `transactionId` y `phase:'submitted'`. Al recargar: si hay `transactionId` → status page y polling; si solo hay llave en `submitting` → `GET /transactions?idempotencyKey=` → encontrada: status page; 404: el POST nunca se registró → se reintenta el mismo POST con la misma llave si el token de tarjeta sigue en sessionStorage, si no vuelve al resumen para reingresar tarjeta. La llave se descarta al llegar a estado final, al cambiar producto/cantidad/datos (nuevo intento = nueva llave) o tras un DECLINED (reintento = nueva tarjeta + nueva llave).
  - Paso 5: polling `GET /transactions/:id` con backoff (1→5s, ~60s) y luego "aún procesando" que sobrevive refresh.
- **Validaciones**: Luhn, Visa (`^4`) / Mastercard (`51-55`, `2221-2720`) con logo en vivo, solo esas marcas; MM/YY futuro; CVC 3; titular; cuotas 1-36; email; celular CO; documento por tipo; departamento (select). `autocomplete` (`cc-number`, `cc-exp`, …), `inputmode`, errores accesibles (`aria-invalid`, `aria-describedby`).
- **UI/marca (sin nombre ni logo)**: paleta primitiva `--palette-ink #2C2A29`, `--palette-paper #FAFAFA`, `--palette-mint #B0F2AE`, `--palette-forest #00825A`, `--palette-sky #99D1FC`, `--palette-lime #DFFF61` (solo acentos/íconos), error `#D92D20`, warning `#B54708`.
- **Dark/light mode nativo CSS**: dos capas de tokens en `styles/tokens.css`. (1) Primitivos (paleta, nunca usados directo en componentes). (2) Semánticos que los componentes consumen (`--color-primary`, `--color-on-primary`, `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-link`, `--color-focus-ring`, `--color-success/-error/-warning` + `-bg`, `--color-backdrop`, `--shadow-*`). Se redefinen los mismos semánticos por modo desde el root: `:root` (light por defecto) → `@media (prefers-color-scheme: dark) { :root:not([data-theme='light']) {…} }` → `:root[data-theme='dark'] {…}`. `color-scheme` acorde en cada caso (controles nativos, scrollbars, autofill), `<meta name="color-scheme" content="light dark">` y `theme-color` por media. Toggle opcional en el header que escribe `data-theme` en `<html>` (preferencia en localStorage, aplicada en `main.tsx` antes de montar; sin script inline por CSP). Dark: fondo ink oscuro, primario mint con texto ink, links mint; light: links forest. Contraste AA verificado en ambos modos y tests del toggle. Fuente variable OFL self-hosted (Figtree vía `@fontsource-variable`), títulos light con tracking -0.025em. Formas cuadrado redondeado (radios 12-16px cards, 10px inputs). Mobile-first desde 320px (referencia iPhone SE 375×667 CSS px), breakpoints 600/960, `dvh`, safe-area insets, `prefers-reduced-motion`, `:focus-visible`.
- **Imágenes rápidas**: `<picture>` AVIF/WebP con `srcset/sizes`, `width/height` explícitos (CLS 0), `fetchpriority="high"` en la primera, `loading="lazy"` resto, cache inmutable en CloudFront.

## Seguridad (OWASP)

- PCI: tokenización en navegador (JWE), backend solo recibe token; firma de integridad y private key solo en backend.
- CloudFront Response Headers Policy (SPA): HSTS preload, CSP `default-src 'self'; connect-src 'self' <gateway_origin>; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP. Vite con `modulePreload.polyfill=false` (sin inline scripts). Objetivo Mozilla Observatory A/A+.
- API: helmet (CSP relajada solo en `/api/docs`), `trust proxy`, **rate limit en capas en memoria** (sin Redis por presupuesto): IP 300/min (holgado por NAT de operador), sesión anónima firmada (cookie `__Host-sid` HttpOnly/SameSite=Strict, `POST /api/v1/sessions`) 60/min, emisión de sesiones 10 por IP cada 10 min; claves HMAC, storage LRU acotado, 429 con `Retry-After`. En F4: `POST /transactions` 5 intentos/10 min por sesión y 5/15 min por HMAC(email) y HMAC(token de tarjeta) contra card testing. ValidationPipe whitelist + forbidNonWhitelisted, body limit 10kb, guard `X-Origin-Verify`, CORS solo en dev, errores problem+json sin stack, logs con redacción (token, email, teléfono, documento, Authorization).
- Infra: SG del EC2 solo desde prefix list de CloudFront (SG dedicado), sin SSH (SSM), IMDSv2, EBS/RDS cifrados, RDS privado, secretos en SSM Parameter Store SecureString (gratis), OIDC para GitHub.
- Guard de marca: step de CI que hace `git grep -i` y revisa mensajes de commit con el término en un secret; hook local equivalente leyendo variable de entorno no versionada.

## Infra y despliegue

- Recursos: S3 (SPA, privado), CloudFront (2 orígenes; `/api/*` con todos los métodos, CachingDisabled, AllViewerExceptHostHeader, header secreto; **sin custom error responses**, el rewrite SPA va en CloudFront Function solo del default behavior), EC2 t3.micro AL2023 + EIP + swap 1GB + Docker, RDS Postgres (subnet group 2 AZ, `publicly_accessible=false`, backups 1 día, `skip_final_snapshot`), SSM params, IAM role OIDC (restringido a `main`/environment `production`), log group 7 días. Budgets de USD 1 creados por CLI fuera de Terraform (no se destruyen con `terraform destroy`). Sin NAT, ALB, Secrets Manager, Route53 ni WAF.
- Costo estimado ~USD 27/mes, cubierto por créditos del Free plan. `terraform destroy` al terminar la evaluación.
- CD: FE `npm ci && build` → `s3 sync` (assets hasheados `immutable`, `index.html` `no-cache`) → invalidación. BE imagen → GHCR (paquete público) tag `sha` → `aws ssm send-command` (deploy.sh: pull, run, migrate+seed por entrypoint) → poll `get-command-invocation` → smoke `GET https://<cf>/api/health`.
- Acciones manuales del usuario (antes de F6): crear cuenta AWS Free plan (guía personal fuera del repo), verificar `accountPlanType=FREE` con `aws freetier get-account-plan-state`, MFA root + usuario admin y perfil CLI; luego crear con la CLI budgets de USD 1 (alertas por email) y revisar que la cuenta **no** se una a AWS Organizations (la convierte a Paid); instalar Terraform ≥1.10; crear environment `production` en GitHub con vars/secrets; marcar paquete GHCR como público tras el primer push.

## CI / calidad (inspirado en Portfolio)

- Root: Prettier (`singleQuote`, `jsxSingleQuote`, `trailingComma: none`, `printWidth 100`), `.editorconfig`, `.gitattributes` lf, `.npmrc` endurecido, husky `pre-commit` solo brand guard, `commit-msg` commitlint conventional, `pre-push` → `prepush` (format:fix, brand guard, lint:fix, typecheck, test:cov, build). El CI no revisa formato.
- ESLint flat por app: typescript-eslint type-checked, reglas de Portfolio (`consistent-type-imports`, `no-explicit-any`, `eqeqeq`, `import/order` con grupos y `*.module.css`), FE + react-hooks, jsx-a11y, import-x, react-refresh; BE + reglas de capas opcionales. tsconfig strict + `noUncheckedIndexedAccess`.
- Jest 30 + `@swc/jest` (BE con `legacyDecorator` y `decoratorMetadata`); FE jsdom + RTL + `identity-obj-proxy` para CSS modules, stubs de assets, polyfills (`HTMLDialogElement`, `matchMedia`, `TextEncoder`, `fetch`), env stub; tokenizer JWE testeado con `@jest-environment node`. `coverageThreshold` 85/85/85/80 en ambos. Exclusiones legítimas documentadas (main, wiring de módulos/store/router, env.ts, seed, migraciones, tipos).
- Workflows: `ci.yml` (PR + push main, filtros por path, jobs frontend/backend/infra (`terraform fmt -check`, `validate`)/brand-guard, coverage como artifact + job summary, acciones pineadas por SHA, concurrency), `cd.yml` (push main), `dependabot.yml` (npm ×3 dirs, github-actions, terraform; cooldown + grupos), `pull_request_template.md` (What/Why/How to test/Checklist). Protección de `main` (PR + checks) tras F0, con confirmación.

## Fases (1 fase = 1 rama = 1 PR)

Previo: commit inicial en `main` (`.gitignore` ignorando `docs/` completo, `CLAUDE.md` y `.claude/settings.local.json`; README stub; este plan) y push.

Orden ajustado tras F2: la IaC y el despliegue van **al final**, para desplegar una sola vez la versión técnica definitiva (riesgo asumido: el deploy vale 20 puntos y queda sin margen si el tiempo se acaba; mitigado con time-box y el plan B de despliegue manual documentado).

| #   | Rama                     | Estado | Alcance                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F0  | `chore/repo-bootstrap`   | Hecha  | Tooling root, husky/commitlint, docker-compose Postgres, `.github/` (CI + brand guard, dependabot, PR template), `.vscode`                                                                                                                                                                                                                                                                          |
| F1  | `feat/backend-catalog`   | Hecha  | Scaffold Nest hexagonal, config/env, Prisma (products) + seed, shared (Result, errores, problem+json, logger, sanitizador, request-id, helmet, rate limit por capas, validation), health, Swagger, contexto products, Dockerfile, tests                                                                                                                                                             |
| F2  | `feat/frontend-catalog`  | Hecha  | Scaffold Vite, ESLint/Jest, tokens y temas, `shared/ui`, store + RTK Query + router, CatalogPage, ilustraciones SVG, tests                                                                                                                                                                                                                                                                          |
| F3  | `feat/backend-checkout`  |        | Migraciones (customers, deliveries, transactions, history, `idempotency_key`), contextos customers/deliveries/transactions, adaptador PG + firma + cliente resiliente + circuit breaker, caché en memoria (`CachePort`), límites de pago (sesión, HMAC email/tarjeta), quote, acceptance cache, create/get/finalize/reconcile, Swagger completo, tests                                              |
| F4  | `feat/frontend-checkout` |        | Slice checkout + persistencia + guards, dominio de tarjeta, CardDeliveryModal, tokenizer JWE, SummaryBackdrop, pago con Idempotency-Key, StatusPage con polling, retorno y refresco de stock, recuperación por paso, tests                                                                                                                                                                          |
| F5  | `chore/hardening-docs`   |        | Playwright smoke (iPhone SE + desktop Chromium + WebKit, API mockeada con `page.route`), pruebas cross-browser, Lighthouse local, imagen de migración separada (quitar el CLI de Prisma de la imagen de la API, ~800 MB), README (diagramas mermaid arquitectura/ER/secuencia, ROP, patrones, seguridad, tablas de cobertura, setup local, tarjetas de prueba, trade-offs, limitaciones, uso de IA) |
| F6  | `feat/infra-deploy`      |        | Terraform completo, `cd.yml`, deploy.sh, despliegue, Mozilla Observatory sobre CloudFront, smoke del flujo en vivo, README con URLs en vivo (app y Swagger). Time-box 1 día                                                                                                                                                                                                                         |

**Cut-line si hay retraso (en orden):** Playwright → imagen de migración separada → circuit breaker (queda timeout+retry) → historial de estados (queda `updated_at`) → backoff del reconciliador (loop plano) → JWE (fallback sin cifrar) → state remoto S3 (local). **Nunca se recorta:** deploy, cobertura >80% en ambos, 5 pasos con recuperación tras refresh, idempotencia + reconciliador, README.

## Verificación

- Local: `docker compose up -d` (Postgres) → BE `npm run start:dev` (migrate + seed) → FE `npm run dev` con proxy Vite `/api` → `localhost:3000`.
- `npm run test:cov` en `frontend/` y `backend/` ≥85% (tabla al README); `lint`, `typecheck`, `build` verdes; CI verde en cada PR.
- Flujo manual (local y en CloudFront) en viewport iPhone SE: tarjeta `4242 4242 4242 4242` → APPROVED (stock baja, delivery ASSIGNED); `4111 1111 1111 1111` → DECLINED (reserva liberada); otra válida por Luhn → ERROR.
- Resiliencia: refresh en cada paso (incluido justo después de pulsar Pagar); doble click en Pagar → 1 sola transacción; replay `curl` con mismo `Idempotency-Key` → misma respuesta, payload distinto → 422, y el replay sigue funcionando tras reiniciar el contenedor (caché vacía → respaldo DB); dos POST concurrentes por la última unidad → uno 409; matar el contenedor tras crear PENDING → el reconciliador la cierra al volver.
- Seguridad: Mozilla Observatory sobre la URL de CloudFront (A/A+), acceso directo al EC2 bloqueado, `/api` sin `X-Origin-Verify` → 403, brand guard verde.
- Cross-browser: Chrome, Firefox, Safari (desktop + iOS) y Chrome Android; Lighthouse mobile ≥90 en performance/accesibilidad.
- Infra: `terraform plan` sin cambios tras apply; CD verde con smoke health; Budget configurado.
