# QA evidence

Manual QA of the deployed environment on AWS (branch `feat/infra-deploy`, PR #16), run on 2026-12-13 with Playwright (Chromium) against the real CloudFront URL and the payment gateway sandbox. Reference device: iPhone SE (375×667 CSS px, screenshots at 2x); desktop at 1440×900. The automated cross-browser coverage is described in [testing.md](testing.md).

- **App:** <https://dwpvbhw71dsiy.cloudfront.net>
- **Swagger:** <https://dwpvbhw71dsiy.cloudfront.net/api/docs>
- **Sandbox cards:** `4242 4242 4242 4242` (approved) and `4111 1111 1111 1111` (declined)

## Summary

| #   | Case                                                       | Result                      |
| --- | ---------------------------------------------------------- | --------------------------- |
| 1   | Mobile catalog, light and dark mode, sold-out product      | ✅                          |
| 2   | Form validation (step 2)                                   | ✅ after fixing defect D2   |
| 3   | Card and delivery data with live brand detection           | ✅                          |
| 4   | Summary with fees calculated by the backend (step 3)       | ✅                          |
| 5   | Progress restored after reloading the summary              | ✅ after fixing defect D1   |
| 6   | Approved payment (4242) and status restored after a reload | ✅                          |
| 7   | Stock updated when returning to the store                  | ✅ 10 → 9                   |
| 8   | Declined payment (4111) with stock untouched               | ✅                          |
| 9   | Desktop and Swagger through CloudFront                     | ✅                          |
| 10  | Security headers, direct origin access blocked             | ✅                          |
| 11  | No console errors or CSP violations along the whole flow   | ✅                          |
| 12  | Demo switched off from GitHub Actions                      | ✅                          |
| 13  | Mozilla Observatory on the live URL (2026-12-14)           | ✅ A+, 125/100, 12/12 tests |

## Step 1: catalog

<img src="qa-evidence/01-catalog-mobile.png" width="260" alt="Mobile catalog in light mode"> <img src="qa-evidence/02-catalog-dark-mode.png" width="260" alt="Mobile catalog in dark mode"> <img src="qa-evidence/03-sold-out-product.png" width="260" alt="Sold-out product with the pay button disabled">

The third screenshot shows a sold-out product with the pay button disabled.

## Step 2: card and delivery

<img src="qa-evidence/04-form-validation.png" width="260" alt="Field errors after submitting the empty form"> <img src="qa-evidence/05-card-and-delivery.png" width="260" alt="Completed form with the Visa logo detected">

Submitting the empty form shows an error per field. Once completed: card mask, Visa logo detected while typing, and errors of corrected fields no longer shown.

## Step 3: summary

<img src="qa-evidence/06-summary.png" width="260" alt="Payment summary in a bottom sheet">

Product amount, base fee and delivery fee come from the backend quote. After reloading the browser on this step, the screenshot was byte-for-byte identical (same file hash): the progress is restored without asking for the card again.

## Step 4: final status

<img src="qa-evidence/09-processing.png" width="260" alt="Payment processing"> <img src="qa-evidence/10-approved.png" width="260" alt="Approved payment"> <img src="qa-evidence/11-status-after-reload.png" width="260" alt="Status restored after reloading"> <img src="qa-evidence/12-declined.png" width="260" alt="Declined payment">

Processing, approved, the same status restored after reloading the status page, and a payment declined with the 4111 card.

## Step 5: stock updated

<img src="qa-evidence/07-stock-before.png" width="220" alt="10 units available before the purchase"> <img src="qa-evidence/08-stock-after.png" width="220" alt="9 units available after the purchase">

Before and after the approved purchase (10 → 9 available).

## Desktop and API

<img src="qa-evidence/13-catalog-desktop.png" alt="Desktop catalog at 1440x900">

<img src="qa-evidence/14-swagger.png" alt="Swagger UI served through CloudFront">

## Security and infrastructure

SPA headers served by CloudFront (plus the CSP with `script-src 'self'` and `frame-ancestors 'none'`):

```text
HTTP/2 200
x-frame-options: DENY
referrer-policy: strict-origin-when-cross-origin
x-content-type-options: nosniff
strict-transport-security: max-age=31536000; includeSubDomains
cross-origin-opener-policy: same-origin
permissions-policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
```

- `GET /api/health/ready` through CloudFront → `{"status":"ok","info":{"database":{"status":"up"}}}`.
- Direct access to the EC2 instance by its public DNS name → no answer (timeout): the security group only admits CloudFront's prefix list.
- Instance: IMDSv2 required (request without a token → 401), no SSH, managed through SSM.
- Database: migrations and seed over verified TLS against RDS (`rds.force_ssl=1`).

## Demo switched off (Infra power workflow)

Run from GitHub Actions with the `infra` environment approval. Terraform destroyed only the compute layer (9 resources: EC2, RDS, security groups and their rules, the host parameter) and updated CloudFront; the URL did not change. No leftover snapshots, volumes or IP addresses. `/api/*` answers `503 DEMO_OFFLINE` and the catalog explains it:

<img src="qa-evidence/15-demo-offline.png" width="260" alt="Catalog saying the demo is off">

## Defects found and fixed

### D1 (high): payment approved at the gateway but marked ERROR

- **Steps:** reach the summary, reload, pay with 4242.
- **Actual result:** "No pudimos completar tu pago. Motivo: acceptance_token: El token de aceptación ya fue usado". Querying the gateway by reference, that transaction was **APPROVED**: the customer was charged while the store marked it ERROR and released the stock.
- **Cause:** the gateway `POST` took more than 4 s; the HTTP client retried it with the same acceptance token, which is single-use, and the gateway rejected the retry because of the token (not as a duplicate reference, which was the anticipated case). The reload was unrelated.
- **Fix:** the charge is sent once with a 10 s timeout. A timeout or 5xx leaves the transaction PENDING and the reconciler looks it up by reference. Commit `98dc408`, with a unit test. Details in [payment-flow.md](payment-flow.md).
- **Verification:** the same flow passed live with the fixed image (screenshots 06 to 11).

### D2 (low, UX): stale errors in the form

- **Steps:** submit the empty form, then complete it.
- **Actual result:** messages stayed visible with already valid data (for example "solo aceptamos Visa y Mastercard" next to a Visa).
- **Fix:** each field's error is hidden once the field is edited and recomputed on the next submit. Commit `63b16c6`, with a test.

## Sandbox observation

One transaction with the 4111 card stayed PENDING at the gateway itself for several minutes before becoming DECLINED. The app behaved as designed: it kept polling with backoff, showed "processing" and reflected the decline once the gateway resolved it.
