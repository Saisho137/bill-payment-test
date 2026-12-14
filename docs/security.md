# Security

How the solution protects card data, the API, the infrastructure and the supply chain, mapped to the OWASP Top 10 (2021). Implementation details live in [backend.md](backend.md), [frontend.md](frontend.md) and [infrastructure.md](infrastructure.md); this page is the consolidated view.

## Threat model in one table

| Asset                                    | Threat                                                       | Main control                                                                               |
| ---------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Card number and CVC                      | Leak from our servers, logs or storage                       | Never received: tokenized in the browser, encrypted with the gateway's key                 |
| Gateway private key and integrity secret | Leak that allows charging or forging signatures              | Only in SSM and in the API process; never in the repo, the bundle, Terraform state or logs |
| Stock and payments                       | Double charge, overselling, replays                          | Idempotency key, conditional SQL updates, single finalization point                        |
| Customers' personal data                 | Enumeration, exposure in logs or URLs                        | Uniform answers, no read endpoint, log redaction, data only in request bodies and headers  |
| API availability                         | Card testing, scraping, slow requests                        | Layered rate limits, timeouts, circuit breaker                                             |
| Origin                                   | Bypassing CloudFront (headers, limits)                       | Security group with CloudFront's prefix list plus a shared secret header                   |
| Cloud account                            | Stolen long-lived keys, over-privileged CI                   | OIDC per environment, least-privilege roles, no SSH, IMDSv2                                |
| Repository                               | Leaked secrets, malicious dependencies, forbidden brand name | Push protection, pinned versions, release-age gate, brand guard                            |

## Card data (PCI scope reduction)

1. The SPA asks our API for the gateway's tokenization public key (RSA, relayed and cached by the API).
2. The browser encrypts the card as a JWE (`RSA-OAEP-256` + `A256GCM`) and posts it **directly to the gateway** with the public key; the gateway returns a single-use card token. If the key cannot be obtained, the tokenizer falls back to the gateway's plain tokenization payload over HTTPS (the gateway's standard browser integration): availability wins, and the card still goes only to the gateway.
3. Our API only ever receives the token, the brand and the last four digits. The integrity signature (SHA-256 over reference, amount, currency and the integrity secret) is computed only in the backend.
4. The card number and CVC are never written to Redux persistence, `localStorage` or `sessionStorage`; the token is kept in `sessionStorage` for at most 15 minutes and cleared when the checkout ends.
5. The Playwright purchase scenario asserts that no request body sent to our API contains the card number or `"cvc"`.

Result: our servers are out of the path of cardholder data, which is the strongest possible PCI DSS scope reduction for a merchant integration.

## OWASP Top 10 mapping

| Category                                       | Controls in this project                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 Broken access control                      | No user accounts by design (guest checkout). Transactions and deliveries are only reachable through unguessable UUID v4 ids; recovery by idempotency key uses a UUID in a header, never a URL. `POST /customers` answers `201 { id }` whether or not the email exists, and there is no endpoint to read a customer. CORS is disabled in production (same origin).   |
| A02 Cryptographic failures                     | HTTPS everywhere the browser sees, HSTS one year; JWE for card data; RDS with `rds.force_ssl` and `verify-full` certificate checks; encrypted EBS, RDS and S3; secrets as SSM SecureString (KMS); session cookies HMAC-signed; rate-limit keys for emails are HMACs, not plain emails.                                                                              |
| A03 Injection                                  | Prisma and tagged-template SQL only (parameterized). DTO whitelist with `forbidNonWhitelisted`, explicit max lengths, UUID pipes, Express 5's simple query parser (no nested objects, no prototype pollution). Gateway answers are parsed with zod before use. No HTML rendering of user input (React escapes by default, no `dangerouslySetInnerHTML`).            |
| A04 Insecure design                            | Idempotency key per checkout attempt; stock reservation with conditional updates and `CHECK` constraints; finalization guarded by `WHERE status = 'PENDING'`; amounts always recalculated on the server and compared with the client's expected total (`QUOTE_CHANGED`); card-testing limits per session and per email; payments expire instead of hanging forever. |
| A05 Security misconfiguration                  | Environment validated with zod at startup: production refuses to start without the origin and session secrets, with CORS origins or with a non-https gateway URL. Helmet defaults hardened; `X-Powered-By` off; errors are RFC 9457 problem+json without stack traces; Swagger is only reachable through CloudFront like any route.                                 |
| A06 Vulnerable components                      | Exact versions and lockfiles, `npm ci`, `npm audit --omit=dev --audit-level=high` in CI, 2-day release-age gate, install scripts allow-listed, Dependabot with cooldown, actions pinned by SHA, base image pinned by digest, no package manager in the API image.                                                                                                   |
| A07 Identification and authentication failures | No credentials to steal. The anonymous session cookie is `__Host-` prefixed, `HttpOnly`, `Secure`, `SameSite=Strict` and HMAC-signed; session issuance is itself rate limited.                                                                                                                                                                                      |
| A08 Software and data integrity failures       | Images deployed by digest; CD can only run one SSM document; GitHub OIDC roles scoped to one environment each; the `infra` environment requires the owner's approval; branch protection with required checks applies to admins too.                                                                                                                                 |
| A09 Security logging and monitoring failures   | Structured JSON logs with request ids, one sanitizer that redacts PII, secrets, card-like numbers and connection strings before anything is logged or returned; transaction status history table (who changed what, from which source); CloudWatch logs for the API and slow queries (500 ms).                                                                      |
| A10 Server-side request forgery                | The API only calls one configured gateway base URL (https enforced in production); consent links returned by the gateway must be `https` URLs; no user-provided URL is ever fetched. IMDSv2 with hop limit 1 keeps containers away from instance credentials.                                                                                                       |

## HTTP security headers

SPA (CloudFront response headers policy, values from [`frontend/security-headers.json`](../frontend/security-headers.json)):

| Header                       | Value                                                                                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`    | `script-src 'self'` (no inline code, no `eval`), `connect-src` limited to our origin and the gateway, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` |
| `Strict-Transport-Security`  | `max-age=31536000; includeSubDomains` (no `preload`: the domain is not ours)                                                                                                                 |
| `X-Frame-Options`            | `DENY`                                                                                                                                                                                       |
| `X-Content-Type-Options`     | `nosniff`                                                                                                                                                                                    |
| `Referrer-Policy`            | `strict-origin-when-cross-origin`                                                                                                                                                            |
| `Permissions-Policy`         | camera, microphone, geolocation, payment and usb disabled                                                                                                                                    |
| `Cross-Origin-Opener-Policy` | `same-origin`                                                                                                                                                                                |
| `Server`                     | origin value removed                                                                                                                                                                         |

The bundle is built to be CSP-compatible: the theme is applied by an external script (no inline script), Vite's module-preload polyfill is disabled (it would inject inline code), and there are no inline styles. The E2E suite runs under this exact CSP and fails on any violation.

API (helmet, set by the API itself): CSP `default-src 'none'` (relaxed only for the Swagger UI route), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP and CORP, and `Cache-Control: no-store` on every response.

## Abuse and availability

- **Rate limits, layered and in memory**: per IP, per anonymous session, on session creation, on payment attempts per session and per customer email (HMAC key). Counters live in bounded storage so they cannot exhaust memory. A 429 carries `Retry-After` and `retryAfterSeconds`, and the UI tells the user how long to wait. Exact limits are in [backend.md](backend.md).
- **Timeouts everywhere**: server request and header timeouts, bounded database pool with statement timeouts, per-attempt outbound timeouts and time budgets that stay below CloudFront's 30 s origin timeout, and a circuit breaker that fails fast while the gateway is down.
- **Body size** capped at 10 kB.

## Origin protection

The API instance's security group only accepts CloudFront's origin-facing managed prefix list on port 80. CloudFront adds an `X-Origin-Verify` header with a 48-character random secret, and the API's first middleware rejects any request without it (constant-time comparison) with 403, including docs, unknown routes and health checks. Requests that skip CloudFront also skip its headers policy and TLS, so both layers are needed.

## Infrastructure and CI/CD

- No SSH and no key pairs (Session Manager); IMDSv2 required with hop limit 1.
- Containers: non-root user, read-only root filesystem, all capabilities dropped, `no-new-privileges`, PID and memory limits, secrets passed through env files on a tmpfs that is deleted after the deploy.
- No long-lived AWS keys: GitHub uses OIDC; the CD role can only sync one bucket, invalidate one distribution, write two parameters and run one document on tagged instances; the power role can only create and destroy the compute layer and cannot read the gateway keys.
- Gateway keys never enter the Terraform state; the state bucket is private, encrypted, versioned and TLS-only.
- Repository: secret scanning with push protection; nothing secret is committed (every value's source is listed in [cicd.md](cicd.md#where-every-value-comes-from)); the brand guard checks contents, file names and commit messages.

## Verification

- Header checks, IMDSv2 401, origin timeout and CSP without violations are recorded in [qa-evidence.md](qa-evidence.md).
- [Mozilla Observatory](https://developer.mozilla.org/en-US/observatory/analyze?host=dwpvbhw71dsiy.cloudfront.net) (the scanner the brief references) grades the deployed URL **A+ (125/100, 12 of 12 tests passed)**, scanned on 2026-12-14. The SPA headers come from CloudFront, so the grade does not depend on the compute layer being on.

## Known limitations

- **CloudFront to EC2 is plain HTTP** inside AWS (no custom domain for a certificate). Card data never travels on that leg, and the origin is locked to CloudFront plus the secret header.
- **Default CloudFront certificate** allows TLS 1.0 as a minimum; browsers negotiate TLS 1.3.
- **Anyone who knows a customer's email can pay as that customer** (guest checkout, no accounts): `POST /customers` returns the existing id and the payment uses the stored name and document. It also lets someone spend that email's payment-attempt budget. Closing it would need email verification or binding the customer id to the session.
- **In-memory rate limits** reset on restart and are per instance; a WAF rate-based rule or Redis would be the production answer.
